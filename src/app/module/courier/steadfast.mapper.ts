import {
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";
import { BD_PHONE_REGEX } from "../../utils/helpers";
import { formatDeliveryWindowBn } from "../product/product.availability";
import type {
	IMappedCourierOutcome,
	ISteadfastBookingPayload,
	ISteadfastOrderInput,
	ITrackingStepNormalized,
} from "./courier.interface";
import {
	normalizeSteadfastPhone,
	sanitizeSteadfastText,
} from "./courier.sanitizers";

const ORDER_ACTIVE_RANK: Partial<Record<OrderStatus, number>> = {
	[OrderStatus.PENDING]: 0,
	[OrderStatus.CONFIRMED]: 1,
	[OrderStatus.PROCESSING]: 2,
	[OrderStatus.SHIPPED]: 3,
};

const TERMINAL_ORDER_STATUSES = new Set<OrderStatus>([
	OrderStatus.CANCELLED,
	OrderStatus.DELIVERED,
	OrderStatus.RETURNED,
]);

export function buildSteadfastOrderPayload(
	order: ISteadfastOrderInput,
	overrideNote?: string,
): { payload: ISteadfastBookingPayload; errors: string[] } {
	const errors: string[] = [];

	const invoice = sanitizeSteadfastText(order.orderNumber, 100);
	if (!invoice) {
		errors.push("Order number (invoice) is missing");
	}

	const effectiveName =
		order.isGift && order.giftRecipientName?.trim()
			? order.giftRecipientName
			: order.customerName;
	const recipientName = sanitizeSteadfastText(effectiveName, 100);
	if (!recipientName) {
		errors.push("Recipient name is missing");
	}

	const effectivePhone =
		order.isGift && order.giftRecipientPhone?.trim()
			? order.giftRecipientPhone
			: order.phone;
	const normalizedPhone = normalizeSteadfastPhone(effectivePhone);
	if (!normalizedPhone || !BD_PHONE_REGEX.test(normalizedPhone)) {
		errors.push("Recipient phone is not a valid 11-digit BD mobile number");
	}

	const composedAddress = (
		order.isGift && order.giftRecipientAddress?.trim()
			? [
					order.giftRecipientAddress,
					order.giftRecipientThanaName ?? order.thanaName,
					order.giftRecipientDistrictName ?? order.districtName,
				]
			: [order.address, order.thanaName, order.districtName]
	)
		.map((part) => String(part ?? "").trim())
		.filter(Boolean)
		.join(", ");
	const recipientAddress = sanitizeSteadfastText(composedAddress, 490);
	if (!recipientAddress || recipientAddress.length < 5) {
		errors.push("Recipient address is empty or too short");
	}

	const rawTotal = Number(order.grandTotal);
	if (!Number.isFinite(rawTotal) || rawTotal < 0) {
		errors.push("Order total amount is invalid");
	}

	// COD orders collect grandTotal (including delivery charge); already PAID orders (e.g. verified bKash) collect 0.
	const codAmount =
		order.paymentStatus === PaymentStatus.PAID
			? 0
			: Math.max(0, Math.round(rawTotal));

	const noteParts: string[] = [];
	if (order.isGift) {
		noteParts.push(
			order.giftWrapSelected ? "🎁 গিফট অর্ডার (গিফট র‍্যাপসহ)" : "🎁 গিফট অর্ডার",
		);
	}
	if (order.preferredDeliveryDate) {
		noteParts.push(
			`পছন্দের ডেলিভারি: ${order.preferredDeliveryDate}${order.deliverySlotLabel ? ` (${order.deliverySlotLabel})` : ""}`,
		);
	}
	if (order.isPreOrder) {
		const win = formatDeliveryWindowBn(
			order.expectedDeliveryFrom,
			order.expectedDeliveryTo,
		);
		noteParts.push(win ? `প্রি-অর্ডার (${win})` : "প্রি-অর্ডার");
	}
	if (order.deliveryNote?.trim()) {
		noteParts.push(order.deliveryNote.trim());
	}
	if (overrideNote?.trim()) {
		noteParts.push(overrideNote.trim());
	}

	const sanitizedNote = sanitizeSteadfastText(noteParts.join(" | "), 480);

	const payload: ISteadfastBookingPayload = {
		invoice,
		recipient_name: recipientName,
		recipient_phone: normalizedPhone || "",
		recipient_address: recipientAddress,
		cod_amount: codAmount,
		...(sanitizedNote ? { note: sanitizedNote } : {}),
	};

	return { payload, errors };
}

export function validateOrderForBooking(
	order: ISteadfastOrderInput,
	options: { confirmUnverifiedPayment?: boolean; note?: string } = {},
):
	| { ok: true; payload: ISteadfastBookingPayload }
	| { ok: false; errorCode: string; message: string } {
	if (order.consignmentId && String(order.consignmentId).trim() !== "") {
		return {
			ok: false,
			errorCode: "ALREADY_BOOKED",
			message: "এই অর্ডারটি ইতিমধ্যে কুরিয়ারে বুক করা হয়েছে।",
		};
	}

	if (TERMINAL_ORDER_STATUSES.has(order.orderStatus)) {
		return {
			ok: false,
			errorCode: "ORDER_NOT_BOOKABLE",
			message: `${order.orderStatus} অবস্থায় কুরিয়ারে বুকিং করা যায় না।`,
		};
	}

	if (
		order.paymentMethod === PaymentMethod.BKASH &&
		order.paymentStatus === PaymentStatus.PENDING_VERIFICATION &&
		!options.confirmUnverifiedPayment
	) {
		return {
			ok: false,
			errorCode: "BKASH_PENDING_VERIFICATION",
			message:
				"বিকাশ পেমেন্ট এখনও ভেরিফাই করা হয়নি। অনুগ্রহ করে আগে পেমেন্ট নিশ্চিত করুন অথবা ওভাররাইড টিক দিন।",
		};
	}

	if (
		(order.paymentStatus === PaymentStatus.FAILED ||
			order.paymentStatus === PaymentStatus.REFUNDED) &&
		!options.confirmUnverifiedPayment
	) {
		return {
			ok: false,
			errorCode: "PAYMENT_NOT_VALID",
			message: `পেমেন্ট স্ট্যাটাস (${order.paymentStatus}) বুকিংয়ের উপযোগী নয়।`,
		};
	}

	const built = buildSteadfastOrderPayload(order, options.note);
	if (built.errors.length > 0) {
		return {
			ok: false,
			errorCode: "INVALID_BOOKING_PAYLOAD",
			message: built.errors.join("; "),
		};
	}

	return { ok: true, payload: built.payload };
}

export function canAdvanceOrderStatus(
	current: OrderStatus,
	target: OrderStatus,
): boolean {
	if (current === target) return false;
	if (TERMINAL_ORDER_STATUSES.has(current)) {
		return false;
	}
	if (TERMINAL_ORDER_STATUSES.has(target)) {
		// CANCELLED is admin-only; courier transitions into DELIVERED or RETURNED are allowed from active states.
		return target !== OrderStatus.CANCELLED;
	}
	const currentRank = ORDER_ACTIVE_RANK[current];
	const targetRank = ORDER_ACTIVE_RANK[target];
	if (currentRank === undefined || targetRank === undefined) {
		return false;
	}
	return targetRank > currentRank;
}

export function normalizeSteadfastStatusKey(rawStatus?: string | null): string {
	return String(rawStatus ?? "")
		.trim()
		.toLowerCase()
		.replace(/[\s-]+/g, "_")
		.replace(/^_+|_+$/g, "");
}

function collectCandidateObjects(raw: unknown): Record<string, unknown>[] {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return [];
	}
	const root = raw as Record<string, unknown>;
	const candidates: Record<string, unknown>[] = [root];
	for (const key of ["data", "consignment", "result", "parcel"]) {
		const nested = root[key];
		if (nested && typeof nested === "object" && !Array.isArray(nested)) {
			candidates.push(nested as Record<string, unknown>);
		}
	}
	return candidates;
}

function readNonEmptyStringField(
	candidates: Record<string, unknown>[],
	field: string,
): string | null {
	for (const obj of candidates) {
		const val = obj[field];
		if (typeof val === "string" && val.trim().length > 0) {
			return val.trim();
		}
	}
	return null;
}

/**
 * Extracts raw delivery/return status from Steadfast's status endpoints
 * without misinterpreting HTTP status numbers (e.g. `{ status: 200, delivery_status: "unknown" }`).
 */
export function extractSteadfastStatusFromResponse(
	raw: unknown,
	fallbackStatus?: string | null,
): string {
	const candidates = collectCandidateObjects(raw);
	const status =
		readNonEmptyStringField(candidates, "return_status") ??
		readNonEmptyStringField(candidates, "delivery_status") ??
		readNonEmptyStringField(candidates, "status") ??
		readNonEmptyStringField(candidates, "state") ??
		(typeof fallbackStatus === "string" && fallbackStatus.trim().length > 0
			? fallbackStatus.trim()
			: null) ??
		"unknown";

	return status;
}

const STEADFAST_TRACKING_TYPE_STATUS: Record<number, string> = {
	1: "created",
	10: "removed",
};

/**
 * Extracts and normalizes tracking timeline steps from Steadfast `/trackings_by_invoice/{invoice}`.
 * Real Steadfast responses use `{ status: 200, tracking: [{ id, tracking_type, text, status: 1, created_at }] }`,
 * while older/mocked variants may use `trackings`, `data`, or `tracking_message`/`message`/`note`.
 */
export function extractSteadfastTrackingSteps(
	raw: unknown,
): ITrackingStepNormalized[] {
	let arr: unknown[] = [];

	if (Array.isArray(raw)) {
		arr = raw;
	} else if (raw && typeof raw === "object") {
		const root = raw as Record<string, unknown>;
		const dataObj =
			root.data && typeof root.data === "object" && !Array.isArray(root.data)
				? (root.data as Record<string, unknown>)
				: null;
		const resultObj =
			root.result &&
			typeof root.result === "object" &&
			!Array.isArray(root.result)
				? (root.result as Record<string, unknown>)
				: null;

		const candidateArrays = [
			root.tracking,
			root.trackings,
			root.data,
			dataObj?.tracking,
			dataObj?.trackings,
			resultObj?.tracking,
			resultObj?.trackings,
		];
		const matched = candidateArrays.find((c): c is unknown[] =>
			Array.isArray(c),
		);
		if (matched) {
			arr = matched;
		}
	}

	return arr
		.filter((item): item is Record<string, unknown> =>
			Boolean(item && typeof item === "object" && !Array.isArray(item)),
		)
		.map((item) => {
			const trackingTypeNum =
				typeof item.tracking_type === "number" &&
				Number.isFinite(item.tracking_type)
					? item.tracking_type
					: null;

			const stringStatus =
				(typeof item.delivery_status === "string" && item.delivery_status.trim()
					? item.delivery_status
					: null) ??
				(typeof item.status === "string" && item.status.trim()
					? item.status
					: null) ??
				(typeof item.state === "string" && item.state.trim()
					? item.state
					: null);

			const rawStepStatus =
				stringStatus ??
				(trackingTypeNum !== null
					? (STEADFAST_TRACKING_TYPE_STATUS[trackingTypeNum] ?? "update")
					: "update");

			const normalizedStepStatus =
				normalizeSteadfastStatusKey(rawStepStatus) || "update";

			const message = sanitizeSteadfastText(
				item.text ??
					item.tracking_message ??
					item.message ??
					item.note ??
					item.description ??
					"",
				300,
			);

			const timestamp =
				typeof item.created_at === "string" && item.created_at.trim()
					? item.created_at.trim()
					: typeof item.updated_at === "string" && item.updated_at.trim()
						? item.updated_at.trim()
						: typeof item.timestamp === "string" && item.timestamp.trim()
							? item.timestamp.trim()
							: null;

			return {
				status: normalizedStepStatus,
				message,
				timestamp,
				...(trackingTypeNum !== null ? { trackingType: trackingTypeNum } : {}),
			};
		});
}

export function mapSteadfastStatus(
	rawStatus?: string | null,
): IMappedCourierOutcome {
	const normalized = normalizeSteadfastStatusKey(rawStatus);

	if (normalized === "pending") {
		return {
			normalizedStatus: normalized,
			targetOrderStatus: null,
			targetPaymentStatus: null,
			needsAttention: false,
			isPartialDelivery: false,
			isApprovalPending: false,
			isReturned: false,
			labelBn: "বুক করা হয়েছে — Steadfast অনুমোদন/পিকআপের অপেক্ষায়",
			labelEn: "Booked, waiting for Steadfast approval/pickup",
			publicStage: "BOOKED",
			publicLabelBn: "কুরিয়ারে বুক করা হয়েছে",
			publicLabelEn: "Booked with Steadfast",
			shouldNotifyAttentionTelegram: false,
		};
	}

	if (normalized === "in_review") {
		return {
			normalizedStatus: normalized,
			targetOrderStatus: null,
			targetPaymentStatus: null,
			needsAttention: false,
			isPartialDelivery: false,
			isApprovalPending: false,
			isReturned: false,
			labelBn: "বুক করা হয়েছে — Steadfast অনুমোদন/পিকআপের অপেক্ষায়",
			labelEn: "Booked, waiting for Steadfast approval/pickup",
			publicStage: "IN_TRANSIT",
			publicLabelBn: "পার্সেল পথে আছে",
			publicLabelEn: "On the way",
			shouldNotifyAttentionTelegram: false,
		};
	}

	if (normalized === "delivered") {
		return {
			normalizedStatus: normalized,
			targetOrderStatus: OrderStatus.DELIVERED,
			targetPaymentStatus: PaymentStatus.PAID,
			needsAttention: false,
			isPartialDelivery: false,
			isApprovalPending: false,
			isReturned: false,
			labelBn: "ডেলিভারি সম্পন্ন (Delivered)",
			labelEn: "Delivered",
			publicStage: "DELIVERED",
			publicLabelBn: "ডেলিভারি সম্পন্ন হয়েছে",
			publicLabelEn: "Delivered",
			shouldNotifyAttentionTelegram: false,
		};
	}

	if (
		normalized === "partial_delivered" ||
		normalized.startsWith("partial_delivered_return_")
	) {
		const isReturning = normalized !== "partial_delivered";
		return {
			normalizedStatus: normalized,
			targetOrderStatus: OrderStatus.DELIVERED,
			targetPaymentStatus: null, // Never auto-mark PAID on partial delivery
			needsAttention: true,
			isPartialDelivery: true,
			isApprovalPending: false,
			isReturned: false,
			labelBn: isReturning
				? "আংশিক ডেলিভারি ও বাকি অংশ রিটার্ন প্রক্রিয়াধীন"
				: "আংশিক ডেলিভারি (পর্যালোচনা প্রয়োজন)",
			labelEn: isReturning
				? "Partial delivery (remaining returning)"
				: "Partial delivery (needs review)",
			publicStage: "DELIVERED",
			publicLabelBn: "আংশিক ডেলিভারি সম্পন্ন হয়েছে",
			publicLabelEn: "Partially delivered",
			shouldNotifyAttentionTelegram: normalized === "partial_delivered",
		};
	}

	if (
		normalized === "cancelled" ||
		normalized.startsWith("cancelled_return_")
	) {
		const isReturnCompleted = normalized === "cancelled_return_received";
		const isReturning =
			normalized === "cancelled_return_proccessing" ||
			normalized === "cancelled_return_rider_assigned";
		return {
			normalizedStatus: normalized,
			targetOrderStatus: OrderStatus.RETURNED,
			targetPaymentStatus: null,
			needsAttention: false,
			isPartialDelivery: false,
			isApprovalPending: false,
			isReturned: true,
			labelBn: isReturnCompleted
				? "রিটার্ন রিসিভ হয়েছে"
				: isReturning
					? "রিটার্ন প্রক্রিয়াধীন"
					: "বাতিল / রিটার্ন (Cancelled)",
			labelEn: isReturnCompleted
				? "Return received"
				: isReturning
					? "Return in progress"
					: "Cancelled / Returning",
			publicStage: isReturnCompleted ? "RETURNED" : "RETURNING",
			publicLabelBn: isReturnCompleted
				? "পার্সেল দোকানে ফেরত এসেছে"
				: "পার্সেল ফেরত পাঠানো হচ্ছে",
			publicLabelEn: isReturnCompleted
				? "Returned to sender"
				: "Returning to sender",
			shouldNotifyAttentionTelegram: normalized === "cancelled",
		};
	}

	if (
		normalized === "delivered_approval_pending" ||
		normalized === "partial_delivered_approval_pending" ||
		normalized === "cancelled_approval_pending" ||
		normalized === "unknown_approval_pending"
	) {
		return {
			normalizedStatus: normalized,
			targetOrderStatus: null,
			targetPaymentStatus: null,
			needsAttention: false,
			isPartialDelivery: false,
			isApprovalPending: true,
			isReturned: false,
			labelBn: "অপেক্ষমাণ নিশ্চিতকরণ (Approval Pending)",
			labelEn: "Awaiting confirmation",
			publicStage: "OUT_FOR_UPDATE",
			publicLabelBn: "ডেলিভারি আপডেট প্রক্রিয়াধীন",
			publicLabelEn: "Delivery update in progress",
			shouldNotifyAttentionTelegram: false,
		};
	}

	if (normalized === "hold") {
		return {
			normalizedStatus: normalized,
			targetOrderStatus: null,
			targetPaymentStatus: null,
			needsAttention: true,
			isPartialDelivery: false,
			isApprovalPending: false,
			isReturned: false,
			labelBn: "হোল্ড / কুরিয়ার সাপোর্টে যোগাযোগ করুন",
			labelEn: "On hold — check address/payment",
			publicStage: "ON_HOLD",
			publicLabelBn: "ডেলিভারি হোল্ড অবস্থায় আছে",
			publicLabelEn: "Shipment on hold",
			shouldNotifyAttentionTelegram: true,
		};
	}

	if (normalized === "exceptional") {
		return {
			normalizedStatus: normalized,
			targetOrderStatus: null,
			targetPaymentStatus: null,
			needsAttention: true,
			isPartialDelivery: false,
			isApprovalPending: false,
			isReturned: false,
			labelBn: "ব্যতিক্রমী সমস্যা (হারিয়েছে/ক্ষতিগ্রস্ত)",
			labelEn: "Exceptional issue — contact support",
			publicStage: "ISSUE",
			publicLabelBn: "ডেলিভারি আপডেট পর্যালোচনাধীন",
			publicLabelEn: "Shipment under review",
			shouldNotifyAttentionTelegram: true,
		};
	}

	return {
		normalizedStatus: normalized || "unknown",
		targetOrderStatus: null,
		targetPaymentStatus: null,
		needsAttention: false,
		isPartialDelivery: false,
		isApprovalPending: false,
		isReturned: false,
		labelBn:
			normalized && normalized !== "unknown"
				? `অচেনা স্ট্যাটাস (${normalized})`
				: "স্ট্যাটাস চেনা যায়নি (Unknown)",
		labelEn:
			normalized && normalized !== "unknown"
				? `Unrecognized status (${normalized})`
				: "Unknown status",
		publicStage: "OUT_FOR_UPDATE",
		publicLabelBn: "পার্সেল পথে / আপডেট প্রক্রিয়াধীন",
		publicLabelEn: "Delivery update in progress",
		shouldNotifyAttentionTelegram: false,
	};
}
