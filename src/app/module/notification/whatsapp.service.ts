import config from "../../config";
import { formatDeliveryWindowBn } from "../product/product.availability";
import type {
	IWhatsAppAlertResult,
	IWhatsAppOrderInput,
	IWhatsAppRuntimeConfig,
	IWhatsAppSendOptions,
	IWhatsAppSingleResult,
	WhatsAppMode,
} from "./notification.interface";

const DEFAULT_TIMEOUT_MS = 8000;
const MAX_TEMPLATE_PARAM_LEN = 120;

/**
 * Masks an international phone number for safe logging & UI display.
 * Example: 8801772162533 -> 88017******33
 */
export function maskPhoneNumber(num: string): string {
	const clean = num.trim();
	if (clean.length <= 6) return "****";
	const head = clean.slice(0, 5);
	const tail = clean.slice(-2);
	return `${head}${"*".repeat(Math.max(3, clean.length - 7))}${tail}`;
}

/**
 * Meta rejects template parameters containing newlines, tabs, or >4 consecutive spaces.
 * Normalizes whitespace to single spaces, strips control characters, and caps length.
 */
export function sanitizeTemplateParam(
	value: string | number | null | undefined,
	maxLength = MAX_TEMPLATE_PARAM_LEN,
): string {
	if (value === null || value === undefined) return "-";
	const cleaned = String(value)
		.replace(/[\r\n\t]+/g, " ")
		.replace(/\s{2,}/g, " ")
		.trim();
	if (!cleaned) return "-";
	return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

export function getPaymentMethodLabelBn(method: "COD" | "BKASH"): string {
	return method === "BKASH" ? "বিকাশ" : "ক্যাশ অন ডেলিভারি";
}

/**
 * Fixed template body parameter order (must match Meta WhatsApp Manager template):
 * 1: Order number (e.g. MB-2026-000123)
 * 2: Customer name
 * 3: Customer phone
 * 4: District name
 * 5: Grand total (number only, e.g. "1250")
 * 6: Payment method label ("ক্যাশ অন ডেলিভারি" or "বিকাশ")
 */
export function buildTemplateParameters(order: IWhatsAppOrderInput) {
	const rawParams = [
		order.orderNumber,
		order.customerName,
		order.phone,
		order.districtName,
		String(order.grandTotal),
		getPaymentMethodLabelBn(order.paymentMethod),
	];

	return rawParams.map((val) => ({
		type: "text" as const,
		text: sanitizeTemplateParam(val),
	}));
}

/**
 * Builds a concise Bangla text summary for TEXT mode.
 * Note: Meta Cloud API only delivers free-form TEXT messages when the recipient
 * has messaged the business number within the last 24 hours (customer service window).
 * Use TEMPLATE mode in production for guaranteed delivery outside the 24h window.
 * Intentionally omits full street address and unnecessary personal data.
 */
const ORDER_SOURCE_LABELS_BN: Record<string, string> = {
	FACEBOOK: "Facebook Messenger",
	WHATSAPP: "WhatsApp",
	PHONE: "ফোন কল",
	OTHER: "অন্যান্য",
};

export function buildTextMessageBody(
	order: IWhatsAppOrderInput,
	isTest = false,
	shopName = "মিষ্টিবাগ",
): string {
	const safeShop = shopName.trim() || "মিষ্টিবাগ";
	const manualLabel =
		order.orderSource && order.orderSource !== "WEBSITE"
			? ORDER_SOURCE_LABELS_BN[order.orderSource] || order.orderSource
			: null;
	const header = isTest
		? `[TEST] ${safeShop} নতুন অর্ডার অ্যালার্ট`
		: manualLabel
			? `${safeShop} — ম্যানুয়াল অর্ডার (${manualLabel})`
			: `${safeShop} — নতুন অর্ডার এসেছে!`;

	const itemLines = order.items.map((item) => {
		const variantPart = item.variantName ? ` (${item.variantName})` : "";
		const freePart =
			item.freeQuantity && item.freeQuantity > 0
				? ` (+${item.freeQuantity} ফ্রি)`
				: "";
		return `• ${item.productNameBn}${variantPart} × ${item.quantity}${freePart}`;
	});

	const lines = [
		header,
		`অর্ডার: ${order.orderNumber}`,
		...(order.isPreOrder
			? [
					"ধরন: প্রি-অর্ডার",
					...(formatDeliveryWindowBn(
						order.expectedDeliveryFrom,
						order.expectedDeliveryTo,
					)
						? [
								`আনুমানিক ডেলিভারি: ${formatDeliveryWindowBn(order.expectedDeliveryFrom, order.expectedDeliveryTo)}`,
							]
						: []),
				]
			: []),
		`গ্রাহক: ${order.customerName} | ফোন: ${order.phone}`,
		`এলাকা: ${order.thanaName}, ${order.districtName}`,
		"",
		"পণ্য:",
		...itemLines,
		"",
		`সাবটোটাল: ৳${order.subtotal}`,
	];

	if (order.discount > 0) {
		lines.push(`ডিসকাউন্ট: -৳${order.discount}`);
	}
	if ((order.loyaltyDiscount ?? 0) > 0) {
		lines.push(
			`লয়্যালটি ছাড় (${order.loyaltyPointsRedeemed ?? 0} প.): -৳${order.loyaltyDiscount}`,
		);
	}
	if ((order.referralDiscount ?? 0) > 0) {
		lines.push(`রেফারেল ছাড়: -৳${order.referralDiscount}`);
	}
	if (order.giftWrapSelected && (order.giftWrapFee ?? 0) > 0) {
		lines.push(`গিফট র‍্যাপ: ৳${order.giftWrapFee}`);
	}
	lines.push(`ডেলিভারি চার্জ: ৳${order.deliveryCharge}`);
	if (order.isGift) {
		lines.push(
			`🎁 গিফট প্রাপক: ${order.giftRecipientName || order.customerName} (${order.giftRecipientThanaName || order.thanaName}, ${order.giftRecipientDistrictName || order.districtName})`,
		);
	}
	if (order.preferredDeliveryDate) {
		lines.push(
			`🕐 পছন্দের ডেলিভারি: ${order.preferredDeliveryDate}${order.deliverySlotLabel ? ` (${order.deliverySlotLabel})` : ""}`,
		);
	}
	lines.push(`সর্বমোট: ৳${order.grandTotal}`);
	lines.push(`পেমেন্ট: ${getPaymentMethodLabelBn(order.paymentMethod)}`);

	if (order.paymentMethod === "BKASH") {
		const trx = order.payment?.trxId?.trim();
		const last4 = trx ? trx.slice(-4) : "";
		lines.push(
			last4
				? `পেমেন্ট ভেরিফিকেশন বাকি (TrxID: ****${last4})`
				: "পেমেন্ট ভেরিফিকেশন বাকি",
		);
	}

	return lines.join("\n");
}

interface IMetaErrorPayload {
	error?: {
		message?: string;
		type?: string;
		code?: number;
		error_subcode?: number;
	};
}

export function mapMetaError(
	httpStatus: number,
	rawBody: unknown,
): { errorCode: string; errorMessage: string } {
	const payload = (rawBody ?? {}) as IMetaErrorPayload;
	const code = payload.error?.code;
	const subcode = payload.error?.error_subcode;
	const rawMsg = (payload.error?.message ?? "").toLowerCase();
	const errorCode = code ? String(code) : `HTTP_${httpStatus}`;

	if (httpStatus === 401 || code === 190) {
		return {
			errorCode,
			errorMessage: "WhatsApp access token is invalid or expired",
		};
	}

	if (
		code === 132000 ||
		code === 132001 ||
		code === 132005 ||
		code === 132012 ||
		code === 132015 ||
		rawMsg.includes("template")
	) {
		return {
			errorCode,
			errorMessage: "WhatsApp template is missing, paused, or not approved",
		};
	}

	if (code === 131030 || rawMsg.includes("allowed list")) {
		return {
			errorCode,
			errorMessage:
				"Recipient number is not in Meta WhatsApp allowed test list",
		};
	}

	if (code === 131047 || rawMsg.includes("24 hour")) {
		return {
			errorCode,
			errorMessage:
				"24-hour customer service window closed (use a template or message the business number first)",
		};
	}

	if (
		httpStatus === 429 ||
		code === 130429 ||
		code === 131056 ||
		code === 80007 ||
		code === 4
	) {
		return {
			errorCode,
			errorMessage: "WhatsApp API rate limit reached",
		};
	}

	const safeDetail = payload.error?.message
		? payload.error.message.slice(0, 160)
		: `WhatsApp API error (HTTP ${httpStatus})`;

	return {
		errorCode: subcode ? `${errorCode}:${subcode}` : errorCode,
		errorMessage: safeDetail,
	};
}

function resolveRuntimeConfig(
	override?: Partial<IWhatsAppRuntimeConfig>,
): IWhatsAppRuntimeConfig {
	return {
		accessToken: override?.accessToken ?? config.whatsapp.accessToken,
		phoneNumberId: override?.phoneNumberId ?? config.whatsapp.phoneNumberId,
		businessAccountId:
			override?.businessAccountId ?? config.whatsapp.businessAccountId,
		adminNumbers: override?.adminNumbers ?? config.whatsapp.adminNumbers,
		templateName: override?.templateName ?? config.whatsapp.templateName,
		templateLang: override?.templateLang ?? config.whatsapp.templateLang,
		apiVersion: override?.apiVersion ?? config.whatsapp.apiVersion,
	};
}

async function postToWhatsAppApi(
	runtime: IWhatsAppRuntimeConfig,
	body: Record<string, unknown>,
	recipient: string,
	fetchFn: typeof fetch,
	timeoutMs: number,
): Promise<IWhatsAppSingleResult> {
	const version = runtime.apiVersion || "v25.0";
	const url = `https://graph.facebook.com/${version}/${runtime.phoneNumberId}/messages`;

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);

	try {
		const res = await fetchFn(url, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${runtime.accessToken}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(body),
			signal: controller.signal,
		});

		let json: Record<string, unknown> | null = null;
		try {
			json = (await res.json()) as Record<string, unknown>;
		} catch {
			json = null;
		}

		if (!res.ok) {
			const mapped = mapMetaError(res.status, json);
			return {
				recipient: maskPhoneNumber(recipient),
				success: false,
				httpStatus: res.status,
				errorCode: mapped.errorCode,
				errorMessage: mapped.errorMessage,
			};
		}

		const messages = Array.isArray(json?.messages) ? json.messages : [];
		const messageId =
			typeof messages[0]?.id === "string" ? messages[0].id : undefined;

		return {
			recipient: maskPhoneNumber(recipient),
			success: true,
			httpStatus: res.status,
			messageId,
		};
	} catch (err) {
		const isAbort =
			err instanceof Error &&
			(err.name === "AbortError" || err.message.includes("abort"));
		return {
			recipient: maskPhoneNumber(recipient),
			success: false,
			errorCode: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
			errorMessage: isAbort
				? "WhatsApp API request timed out"
				: "Network error contacting WhatsApp API",
		};
	} finally {
		clearTimeout(timer);
	}
}

export async function sendWhatsAppAlert(
	order: IWhatsAppOrderInput,
	options: IWhatsAppSendOptions = {},
): Promise<IWhatsAppAlertResult> {
	const runtime = resolveRuntimeConfig(options.configOverride);
	const mode: WhatsAppMode = runtime.templateName ? "template" : "text";
	const fetchFn = options.fetchFn ?? fetch;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	if (
		!runtime.accessToken ||
		!runtime.phoneNumberId ||
		runtime.adminNumbers.length === 0
	) {
		return {
			success: false,
			mode,
			errorCode: "NOT_CONFIGURED",
			errorMessage: "WhatsApp configuration is incomplete",
			results: [],
		};
	}

	const settled = await Promise.allSettled(
		runtime.adminNumbers.map((recipient) => {
			const payload: Record<string, unknown> =
				mode === "template"
					? {
							messaging_product: "whatsapp",
							recipient_type: "individual",
							to: recipient,
							type: "template",
							template: {
								name: runtime.templateName,
								language: { code: runtime.templateLang || "bn" },
								components: [
									{
										type: "body",
										parameters: buildTemplateParameters(order),
									},
								],
							},
						}
					: {
							messaging_product: "whatsapp",
							recipient_type: "individual",
							to: recipient,
							type: "text",
							text: {
								preview_url: false,
								body: buildTextMessageBody(
									order,
									options.isTest,
									options.shopName,
								),
							},
						};

			return postToWhatsAppApi(runtime, payload, recipient, fetchFn, timeoutMs);
		}),
	);

	const results: IWhatsAppSingleResult[] = settled.map((entry, idx) =>
		entry.status === "fulfilled"
			? entry.value
			: {
					recipient: maskPhoneNumber(runtime.adminNumbers[idx] ?? ""),
					success: false,
					errorCode: "UNEXPECTED_ERROR",
					errorMessage: "Unexpected failure sending WhatsApp alert",
				},
	);

	const firstSuccess = results.find((r) => r.success);
	const firstError = results.find((r) => !r.success);

	return {
		success: Boolean(firstSuccess),
		mode,
		messageId: firstSuccess?.messageId,
		errorCode: firstSuccess ? undefined : firstError?.errorCode,
		errorMessage: firstSuccess ? undefined : firstError?.errorMessage,
		results,
	};
}

/**
 * Sends a named template with no body parameters (e.g. Meta's built-in `hello_world` en_US).
 * Used to verify token, phoneNumberId, and recipient connectivity.
 */
export async function sendWhatsAppSimpleTemplate(
	templateName: string,
	languageCode: string,
	options: IWhatsAppSendOptions = {},
): Promise<IWhatsAppAlertResult> {
	const runtime = resolveRuntimeConfig(options.configOverride);
	const fetchFn = options.fetchFn ?? fetch;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	if (
		!runtime.accessToken ||
		!runtime.phoneNumberId ||
		runtime.adminNumbers.length === 0
	) {
		return {
			success: false,
			mode: "template",
			errorCode: "NOT_CONFIGURED",
			errorMessage: "WhatsApp configuration is incomplete",
			results: [],
		};
	}

	const settled = await Promise.allSettled(
		runtime.adminNumbers.map((recipient) =>
			postToWhatsAppApi(
				runtime,
				{
					messaging_product: "whatsapp",
					recipient_type: "individual",
					to: recipient,
					type: "template",
					template: {
						name: templateName,
						language: { code: languageCode },
					},
				},
				recipient,
				fetchFn,
				timeoutMs,
			),
		),
	);

	const results: IWhatsAppSingleResult[] = settled.map((entry, idx) =>
		entry.status === "fulfilled"
			? entry.value
			: {
					recipient: maskPhoneNumber(runtime.adminNumbers[idx] ?? ""),
					success: false,
					errorCode: "UNEXPECTED_ERROR",
					errorMessage: "Unexpected failure sending WhatsApp template",
				},
	);

	const firstSuccess = results.find((r) => r.success);
	const firstError = results.find((r) => !r.success);

	return {
		success: Boolean(firstSuccess),
		mode: "template",
		messageId: firstSuccess?.messageId,
		errorCode: firstSuccess ? undefined : firstError?.errorCode,
		errorMessage: firstSuccess ? undefined : firstError?.errorMessage,
		results,
	};
}

export async function sendWhatsAppStockNotify(params: {
	recipientPhone: string;
	messageText: string;
	productName: string;
	productUrl: string;
	language?: string;
	templateName?: string;
	fetchFn?: typeof fetch;
	timeoutMs?: number;
}): Promise<{
	success: boolean;
	skipped?: boolean;
	messageId?: string;
	errorCode?: string;
	errorMessage?: string;
}> {
	const runtime = resolveRuntimeConfig();
	if (!runtime.accessToken || !runtime.phoneNumberId) {
		return {
			success: false,
			skipped: true,
			errorCode: "NOT_CONFIGURED",
			errorMessage: "WhatsApp Cloud API credentials not configured",
		};
	}

	const digits = params.recipientPhone.replace(/[^\d]/g, "");
	const recipient = digits.startsWith("01") ? `88${digits}` : digits;
	const templateName = (
		params.templateName ??
		config.whatsapp.notifyTemplateName ??
		""
	).trim();
	const fetchFn = params.fetchFn ?? fetch;
	const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	const body: Record<string, unknown> = templateName
		? {
				messaging_product: "whatsapp",
				recipient_type: "individual",
				to: recipient,
				type: "template",
				template: {
					name: templateName,
					language: {
						code:
							params.language === "en" ? "en" : runtime.templateLang || "bn",
					},
					components: [
						{
							type: "body",
							parameters: [
								{
									type: "text",
									text: sanitizeTemplateParam(params.productName, 120),
								},
								{
									type: "text",
									text: sanitizeTemplateParam(params.productUrl, 240),
								},
							],
						},
					],
				},
			}
		: {
				messaging_product: "whatsapp",
				recipient_type: "individual",
				to: recipient,
				type: "text",
				text: {
					preview_url: true,
					body: params.messageText.slice(0, 1000),
				},
			};

	const result = await postToWhatsAppApi(
		runtime,
		body,
		recipient,
		fetchFn,
		timeoutMs,
	);
	return {
		success: result.success,
		messageId: result.messageId,
		errorCode: result.errorCode,
		errorMessage: result.errorMessage,
	};
}
