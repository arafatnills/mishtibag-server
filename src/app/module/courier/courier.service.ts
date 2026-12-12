import httpStatus from "http-status";
import {
	CourierEventSource,
	type Order,
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
	type Prisma,
} from "../../../generated/prisma/client";
import config from "../../config";
import { prisma } from "../../lib/prisma";
import type { RequestUser } from "../../middleware/checkAuth";
import { AppError } from "../../utils/AppError";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";
import { LoyaltyServices } from "../loyalty/loyalty.service";
import { NotificationServices } from "../notification/notification.service";
import { parseSteadfastFraudResponse } from "./courier.fraud";
import type {
	ICustomerRiskResult,
	ITrackingStepNormalized,
	RiskLevel,
} from "./courier.interface";
import {
	sanitizeSteadfastText,
	scrubSteadfastCredentials,
	truncateJsonSafe,
} from "./courier.sanitizers";
import {
	defaultSteadfastClient,
	type SteadfastClient,
} from "./steadfast.client";
import {
	canAdvanceOrderStatus,
	extractSteadfastStatusFromResponse,
	extractSteadfastTrackingSteps,
	mapSteadfastStatus,
	validateOrderForBooking,
} from "./steadfast.mapper";
import {
	constantTimeTokenEqual,
	parseSteadfastWebhookPayload,
} from "./steadfast.webhook.adapter";

const COURIER_CACHE_TTL_MS = 60_000;
const FRAUD_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const BOOKING_LOCK_MS = 45_000;

interface CacheEntry<T> {
	data: T;
	expiresAt: number;
	updatedAt: string;
}

let balanceCache: CacheEntry<{ balance: number | null; raw: unknown }> | null =
	null;
const paymentsCache = new Map<
	number,
	CacheEntry<{ items: unknown[]; raw: unknown }>
>();
const trackingsCache = new Map<
	string,
	CacheEntry<{ steps: ITrackingStepNormalized[]; raw: unknown }>
>();

export type { ITrackingStepNormalized };

export interface IPublicTrackingStep {
	stage: string;
	labelBn: string;
	labelEn: string;
	time: string | null;
}

function getMaskedBaseHost(baseUrl: string): string {
	try {
		return new URL(baseUrl).host;
	} catch {
		return "configured-host";
	}
}

async function getSiteCourierEnabled(): Promise<boolean> {
	try {
		const setting = await prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
			select: { courierEnabled: true },
		});
		return setting.courierEnabled;
	} catch {
		return true;
	}
}

export interface ServiceDeps {
	client?: SteadfastClient;
}

const getStatus = async (deps: ServiceDeps = {}) => {
	const client = deps.client ?? defaultSteadfastClient;
	const rt = client.getRuntimeConfig();
	const [enabled] = await Promise.all([getSiteCourierEnabled()]);
	const configured = client.isConfigured();
	const credentialsRejected = client.isCredentialsRejected();

	return {
		provider: "STEADFAST" as const,
		configured,
		enabled,
		credentialsRejected,
		credentialsRejectedUntil: client.getCredentialsRejectedUntil(),
		isReady: configured && enabled && !credentialsRejected,
		baseUrlHost: getMaskedBaseHost(rt.baseUrl),
		webhookConfigured: Boolean(rt.webhookToken),
		balanceSnapshot: balanceCache
			? {
					balance: balanceCache.data.balance,
					updatedAt: balanceCache.updatedAt,
				}
			: null,
	};
};

const updateSettings = async (
	payload: { courierEnabled: boolean },
	deps: ServiceDeps = {},
) => {
	await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: { courierEnabled: payload.courierEnabled },
		create: { id: 1, courierEnabled: payload.courierEnabled },
	});
	return getStatus(deps);
};

async function ensureCourierReady(client: SteadfastClient) {
	const enabled = await getSiteCourierEnabled();
	if (!enabled) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"অ্যাডমিন সেটিংস থেকে Steadfast কুরিয়ার সাময়িকভাবে বন্ধ রাখা হয়েছে।",
			"",
			"COURIER_DISABLED",
		);
	}
	if (!client.isConfigured()) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Steadfast API কী (STEADFAST_API_KEY / STEADFAST_SECRET_KEY) সেট করা নেই।",
			"",
			"NOT_CONFIGURED",
		);
	}
	if (client.isCredentialsRejected()) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"Steadfast API কী গ্রহণ করেনি (401)। লকআউট এড়াতে কিছুক্ষণ অপেক্ষা করে সঠিক কী যাচাই করুন।",
			"",
			"CREDENTIALS_REJECTED_CIRCUIT",
		);
	}
}

const bookOrder = async (
	orderId: string,
	payload: { confirmUnverifiedPayment?: boolean; note?: string },
	adminUser: Pick<RequestUser, "userId" | "name">,
	deps: ServiceDeps = {},
) => {
	const client = deps.client ?? defaultSteadfastClient;
	await ensureCourierReady(client);

	const order = await prisma.order.findUnique({
		where: { id: orderId },
	});

	if (!order) {
		throw new AppError(httpStatus.NOT_FOUND, "Order not found");
	}

	const check = validateOrderForBooking(order, payload);
	if (!check.ok) {
		throw new AppError(
			check.errorCode === "ALREADY_BOOKED"
				? httpStatus.CONFLICT
				: httpStatus.BAD_REQUEST,
			check.message,
			"",
			check.errorCode,
		);
	}

	const lockNow = new Date();
	const lockUntil = new Date(lockNow.getTime() + BOOKING_LOCK_MS);
	const claimed = await prisma.order.updateMany({
		where: {
			id: orderId,
			consignmentId: null,
			OR: [
				{ courierBookingLockUntil: null },
				{ courierBookingLockUntil: { lt: lockNow } },
			],
		},
		data: {
			courierBookingLockUntil: lockUntil,
		},
	});

	if (claimed.count === 0) {
		throw new AppError(
			httpStatus.CONFLICT,
			"এই অর্ডারটি ইতিমধ্যে বুকিং প্রক্রিয়াধীন বা কুরিয়ারে বুক করা হয়েছে।",
			"",
			"ALREADY_BOOKED_OR_IN_PROGRESS",
		);
	}

	const secrets = {
		apiKey: client.getRuntimeConfig().apiKey,
		secretKey: client.getRuntimeConfig().secretKey,
	};

	try {
		const res = await client.createOrder(check.payload);
		const consignment = res.data?.consignment;

		if (!res.ok || !consignment?.consignment_id) {
			const safeMsg = scrubSteadfastCredentials(
				res.errorMessage || "Steadfast বুকিং ব্যর্থ হয়েছে।",
				secrets,
			).slice(0, 300);

			await prisma.$transaction([
				prisma.order.update({
					where: { id: orderId },
					data: {
						courierBookingLockUntil: null,
						courierError: safeMsg,
						courierLastRaw: truncateJsonSafe(res.data) ?? undefined,
					},
				}),
				prisma.courierEvent.create({
					data: {
						orderId,
						source: CourierEventSource.BOOKING,
						status: "failed",
						processingStatus: "FAILED",
						note: safeMsg,
						payload: (truncateJsonSafe(res.data) ?? {
							errorCode: res.errorCode,
						}) as Prisma.InputJsonValue,
					},
				}),
			]);

			throw new AppError(
				res.httpStatus >= 400 && res.httpStatus < 500
					? res.httpStatus
					: httpStatus.BAD_GATEWAY,
				safeMsg,
				"",
				res.errorCode || "STEADFAST_BOOKING_FAILED",
			);
		}

		const now = new Date();
		const consignmentIdStr = String(consignment.consignment_id).trim();
		const trackingCodeStr = String(
			consignment.tracking_code || consignmentIdStr,
		).trim();
		const rawCourierStatus = String(
			consignment.status || consignment.delivery_status || "in_review",
		)
			.trim()
			.toLowerCase();
		const mapped = mapSteadfastStatus(rawCourierStatus);
		const shouldMarkShipped = canAdvanceOrderStatus(
			order.orderStatus,
			OrderStatus.SHIPPED,
		);

		const updatedOrder = await prisma.$transaction(async (tx) => {
			const nextOrder = await tx.order.update({
				where: { id: orderId },
				data: {
					courierProvider: "STEADFAST",
					consignmentId: consignmentIdStr,
					trackingCode: trackingCodeStr,
					courierStatus: rawCourierStatus,
					courierNeedsAttention: mapped.needsAttention,
					courierBookedAt: now,
					courierStatusUpdatedAt: now,
					courierCodAmount: check.payload.cod_amount,
					courierError: null,
					courierLastRaw: truncateJsonSafe(res.data) as Prisma.InputJsonValue,
					bookedByAdminId: adminUser.userId,
					courierBookingLockUntil: null,
					...(shouldMarkShipped && { orderStatus: OrderStatus.SHIPPED }),
				},
				include: {
					items: true,
					payment: true,
					district: true,
					thana: true,
					statusHistory: { orderBy: { createdAt: "asc" } },
					courierEvents: { orderBy: { createdAt: "desc" }, take: 20 },
				},
			});

			if (shouldMarkShipped) {
				await tx.orderStatusHistory.create({
					data: {
						orderId,
						orderStatus: OrderStatus.SHIPPED,
						note: `Steadfast কুরিয়ারে বুকিং সম্পন্ন (Tracking: ${trackingCodeStr})`,
						changedBy: adminUser.name || "Steadfast",
					},
				});
			}

			await tx.courierEvent.create({
				data: {
					orderId,
					source: CourierEventSource.BOOKING,
					status: rawCourierStatus,
					processingStatus: "PROCESSED",
					note: `Booked parcel CID ${consignmentIdStr}`,
					payload: truncateJsonSafe(res.data) as Prisma.InputJsonValue,
				},
			});

			return nextOrder;
		});

		return updatedOrder;
	} catch (err) {
		if (err instanceof AppError) {
			throw err;
		}
		const safeMsg = scrubSteadfastCredentials(err, secrets).slice(0, 300);
		await prisma.order
			.update({
				where: { id: orderId },
				data: { courierBookingLockUntil: null, courierError: safeMsg },
			})
			.catch(() => {});
		throw new AppError(
			httpStatus.BAD_GATEWAY,
			safeMsg || "Steadfast booking failed",
			"",
			"BOOKING_UNEXPECTED_ERROR",
		);
	}
};

export interface IBulkBookItemResult {
	orderId: string;
	orderNumber?: string;
	outcome: "booked" | "skipped" | "failed";
	consignmentId?: string;
	trackingCode?: string;
	errorCode?: string;
	reason: string;
}

const bulkBookOrders = async (
	payload: { orderIds: string[]; confirmUnverifiedPayment?: boolean },
	adminUser: Pick<RequestUser, "userId" | "name">,
	deps: ServiceDeps = {},
) => {
	const client = deps.client ?? defaultSteadfastClient;
	await ensureCourierReady(client);

	const uniqueIds = [...new Set(payload.orderIds)].slice(0, 100);
	const results: IBulkBookItemResult[] = new Array(uniqueIds.length);
	const CONCURRENCY = 3;
	let cursor = 0;

	async function worker() {
		while (true) {
			const idx = cursor++;
			if (idx >= uniqueIds.length) break;
			const id = uniqueIds[idx];

			try {
				const existing = await prisma.order.findUnique({
					where: { id },
					select: { id: true, orderNumber: true },
				});
				if (!existing) {
					results[idx] = {
						orderId: id,
						outcome: "skipped",
						errorCode: "NOT_FOUND",
						reason: "অর্ডারটি পাওয়া যায়নি",
					};
					continue;
				}

				const booked = await bookOrder(
					id,
					{ confirmUnverifiedPayment: payload.confirmUnverifiedPayment },
					adminUser,
					deps,
				);

				results[idx] = {
					orderId: id,
					orderNumber: existing.orderNumber,
					outcome: "booked",
					consignmentId: booked.consignmentId ?? undefined,
					trackingCode: booked.trackingCode ?? undefined,
					reason: "সফলভাবে বুক হয়েছে",
				};
			} catch (err) {
				if (err instanceof AppError) {
					const isSkipped =
						err.errorCode === "ALREADY_BOOKED" ||
						err.errorCode === "ALREADY_BOOKED_OR_IN_PROGRESS" ||
						err.errorCode === "ORDER_NOT_BOOKABLE" ||
						err.errorCode === "BKASH_PENDING_VERIFICATION" ||
						err.errorCode === "PAYMENT_NOT_VALID";

					results[idx] = {
						orderId: id,
						outcome: isSkipped ? "skipped" : "failed",
						errorCode: err.errorCode,
						reason: err.message,
					};
				} else {
					results[idx] = {
						orderId: id,
						outcome: "failed",
						errorCode: "UNEXPECTED_ERROR",
						reason: "বুকিংয়ে অপ্রত্যাশিত ত্রুটি হয়েছে",
					};
				}
			}
		}
	}

	await Promise.all(
		Array.from({ length: Math.min(CONCURRENCY, uniqueIds.length) }, () =>
			worker(),
		),
	);

	return {
		results,
		summary: {
			total: results.length,
			booked: results.filter((r) => r.outcome === "booked").length,
			skipped: results.filter((r) => r.outcome === "skipped").length,
			failed: results.filter((r) => r.outcome === "failed").length,
		},
	};
};

async function applyCourierStatusUpdate(params: {
	order: Order;
	source: CourierEventSource;
	rawStatus: string;
	rawPayload: unknown;
	eventTime?: Date;
	eventKey?: string;
	note?: string;
}): Promise<{
	order: Order;
	mapped: ReturnType<typeof mapSteadfastStatus>;
	changed: boolean;
}> {
	const mapped = mapSteadfastStatus(params.rawStatus);
	const eventTime = params.eventTime;

	// Check manual-change protection: do not let older courier events override newer manual admin status changes
	const latestManualChange = await prisma.orderStatusHistory.findFirst({
		where: {
			orderId: params.order.id,
			orderStatus: { not: null },
			NOT: { changedBy: "Steadfast" },
		},
		orderBy: [{ createdAt: "desc" }],
		select: { createdAt: true },
	});

	const isOlderThanManual =
		Boolean(eventTime && latestManualChange) &&
		(eventTime as Date).getTime() <
			(latestManualChange as { createdAt: Date }).createdAt.getTime();

	const isOlderThanCourierUpdate =
		Boolean(eventTime && params.order.courierStatusUpdatedAt) &&
		(eventTime as Date).getTime() <
			(params.order.courierStatusUpdatedAt as Date).getTime();

	const statusUnchanged =
		params.order.courierStatus === mapped.normalizedStatus;
	const attentionUnchanged =
		params.order.courierNeedsAttention === mapped.needsAttention;

	let shouldUpdateOrderStatus = false;
	let nextOrderStatus: OrderStatus | undefined;

	if (
		!isOlderThanManual &&
		!isOlderThanCourierUpdate &&
		mapped.targetOrderStatus &&
		canAdvanceOrderStatus(params.order.orderStatus, mapped.targetOrderStatus)
	) {
		shouldUpdateOrderStatus = true;
		nextOrderStatus = mapped.targetOrderStatus;
	}

	const shouldMarkCodPaid =
		!isOlderThanManual &&
		!isOlderThanCourierUpdate &&
		mapped.targetPaymentStatus === PaymentStatus.PAID &&
		params.order.paymentMethod === PaymentMethod.COD &&
		params.order.paymentStatus !== PaymentStatus.PAID;

	const now = new Date();
	const effectiveUpdatedAt =
		eventTime && !isOlderThanCourierUpdate
			? eventTime
			: isOlderThanCourierUpdate
				? (params.order.courierStatusUpdatedAt ?? now)
				: now;

	const updated = await prisma.$transaction(async (tx) => {
		const nextOrder = await tx.order.update({
			where: { id: params.order.id },
			data: {
				...(!isOlderThanCourierUpdate && {
					courierProvider: "STEADFAST",
					courierStatus: mapped.normalizedStatus,
					courierNeedsAttention: mapped.needsAttention,
					courierStatusUpdatedAt: effectiveUpdatedAt,
					courierError: null,
					courierLastRaw: truncateJsonSafe(
						params.rawPayload,
						4096,
					) as Prisma.InputJsonValue,
				}),
				...(shouldUpdateOrderStatus &&
					nextOrderStatus && {
						orderStatus: nextOrderStatus,
						...(nextOrderStatus === OrderStatus.DELIVERED && {
							deliveredAt: now,
						}),
					}),
				...(shouldMarkCodPaid && {
					paymentStatus: PaymentStatus.PAID,
				}),
			},
			include: {
				items: true,
				payment: true,
				district: true,
				thana: true,
				statusHistory: { orderBy: { createdAt: "asc" } },
				courierEvents: { orderBy: { createdAt: "desc" }, take: 20 },
			},
		});

		if (shouldMarkCodPaid) {
			await tx.payment.updateMany({
				where: { orderId: params.order.id },
				data: {
					status: PaymentStatus.PAID,
					verifiedAt: now,
					verifiedBy: "Steadfast",
					note: "Auto-marked PAID upon confirmed Steadfast COD delivery",
				},
			});
		}

		if (shouldUpdateOrderStatus && nextOrderStatus) {
			await tx.orderStatusHistory.create({
				data: {
					orderId: params.order.id,
					orderStatus: nextOrderStatus,
					...(shouldMarkCodPaid && { paymentStatus: PaymentStatus.PAID }),
					note: mapped.isPartialDelivery
						? `Steadfast: ${mapped.labelBn}`
						: `Steadfast: ${mapped.labelBn}`,
					changedBy: "Steadfast",
				},
			});
		}

		if (nextOrderStatus === OrderStatus.DELIVERED) {
			await LoyaltyServices.awardOrderLoyaltyInTx(tx, nextOrder);
		} else if (
			nextOrderStatus === OrderStatus.RETURNED ||
			nextOrderStatus === OrderStatus.CANCELLED
		) {
			await LoyaltyServices.reverseOrderLoyaltyInTx(tx, nextOrder);
		} else if (shouldMarkCodPaid) {
			await tx.orderStatusHistory.create({
				data: {
					orderId: params.order.id,
					paymentStatus: PaymentStatus.PAID,
					note: "Steadfast COD ডেলিভারি নিশ্চিত হওয়ায় পেমেন্ট স্ট্যাটাস PAID করা হয়েছে",
					changedBy: "Steadfast",
				},
			});
		}

		await tx.courierEvent.create({
			data: {
				orderId: params.order.id,
				source: params.source,
				status: mapped.normalizedStatus,
				eventKey: params.eventKey ?? null,
				processingStatus: isOlderThanManual ? "IGNORED" : "PROCESSED",
				note:
					params.note ||
					(isOlderThanManual
						? "Ignored order status change (manual status change is newer)"
						: mapped.labelEn),
				payload: truncateJsonSafe(params.rawPayload) as Prisma.InputJsonValue,
			},
		});

		return nextOrder;
	});

	const changed =
		!statusUnchanged ||
		!attentionUnchanged ||
		shouldUpdateOrderStatus ||
		shouldMarkCodPaid;

	return { order: updated, mapped, changed };
}

const refreshOrderStatus = async (orderId: string, deps: ServiceDeps = {}) => {
	const client = deps.client ?? defaultSteadfastClient;
	const order = await prisma.order.findUnique({
		where: { id: orderId },
		include: {
			items: true,
			payment: true,
			district: true,
			thana: true,
			statusHistory: { orderBy: { createdAt: "asc" } },
			courierEvents: { orderBy: { createdAt: "desc" }, take: 20 },
		},
	});

	if (!order) {
		throw new AppError(httpStatus.NOT_FOUND, "Order not found");
	}
	if (!order.consignmentId && !order.trackingCode) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"এই অর্ডারটি এখনও কুরিয়ারে বুক করা হয়নি।",
			"",
			"NOT_BOOKED",
		);
	}

	// Enforce 60s Steadfast response cache
	if (order.courierStatusUpdatedAt) {
		const elapsedMs = Date.now() - order.courierStatusUpdatedAt.getTime();
		if (elapsedMs >= 0 && elapsedMs < COURIER_CACHE_TTL_MS) {
			return {
				cached: true,
				refreshedSecondsAgo: Math.max(0, Math.floor(elapsedMs / 1000)),
				outcome: mapSteadfastStatus(order.courierStatus),
				order,
			};
		}
	}

	await ensureCourierReady(client);

	let res = order.consignmentId
		? await client.getStatusWithReturnByCid(order.consignmentId)
		: await client.getStatusByInvoice(order.orderNumber);

	if (!res.ok && order.consignmentId && res.httpStatus === 404) {
		res = await client.getStatusByInvoice(order.orderNumber);
	}

	if (!res.ok || !res.data) {
		const msg = res.errorMessage || "Steadfast থেকে স্ট্যাটাস আনা যায়নি।";
		await prisma.order
			.update({
				where: { id: orderId },
				data: { courierError: msg.slice(0, 300) },
			})
			.catch(() => {});
		throw new AppError(
			res.httpStatus >= 400 && res.httpStatus < 500
				? res.httpStatus
				: httpStatus.BAD_GATEWAY,
			msg,
			"",
			res.errorCode || "COURIER_REFRESH_FAILED",
		);
	}

	const rawData = res.data as Record<string, unknown>;
	const rawStatus = extractSteadfastStatusFromResponse(
		rawData,
		order.courierStatus,
	);

	const parsedEventTime =
		typeof rawData.updated_at === "string" &&
		!Number.isNaN(new Date(rawData.updated_at).getTime())
			? new Date(rawData.updated_at)
			: undefined;

	const applied = await applyCourierStatusUpdate({
		order,
		source: CourierEventSource.REFRESH,
		rawStatus,
		rawPayload: rawData,
		eventTime: parsedEventTime,
	});

	return {
		cached: false,
		refreshedSecondsAgo: 0,
		outcome: applied.mapped,
		order: applied.order,
	};
};

async function fetchTrackingsCached(
	invoice: string,
	deps: ServiceDeps = {},
): Promise<{
	cached: boolean;
	steps: ITrackingStepNormalized[];
	raw: unknown;
	errorMessage?: string;
}> {
	const client = deps.client ?? defaultSteadfastClient;
	const existing = trackingsCache.get(invoice);
	if (existing && Date.now() < existing.expiresAt) {
		return {
			cached: true,
			steps: existing.data.steps,
			raw: existing.data.raw,
		};
	}

	if (!client.isConfigured() || client.isCredentialsRejected()) {
		return {
			cached: false,
			steps: [],
			raw: null,
			errorMessage: "Steadfast not configured",
		};
	}

	const res = await client.getTrackingsByInvoice(invoice);
	if (!res.ok) {
		return {
			cached: false,
			steps: [],
			raw: null,
			errorMessage: res.errorMessage,
		};
	}

	const steps = extractSteadfastTrackingSteps(res.data);
	trackingsCache.set(invoice, {
		data: { steps, raw: res.data },
		expiresAt: Date.now() + COURIER_CACHE_TTL_MS,
		updatedAt: new Date().toISOString(),
	});

	return {
		cached: false,
		steps,
		raw: res.data,
	};
}

const getOrderTrackings = async (orderId: string, deps: ServiceDeps = {}) => {
	const order = await prisma.order.findUnique({
		where: { id: orderId },
		select: { id: true, orderNumber: true, consignmentId: true },
	});
	if (!order) {
		throw new AppError(httpStatus.NOT_FOUND, "Order not found");
	}
	if (!order.consignmentId) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"অর্ডারটি এখনও কুরিয়ারে বুক করা হয়নি।",
			"",
			"NOT_BOOKED",
		);
	}

	const result = await fetchTrackingsCached(order.orderNumber, deps);
	return {
		cached: result.cached,
		steps: result.steps,
		errorMessage: result.errorMessage,
	};
};

const getPublicTrackSteps = async (
	query: { orderNumber: string; phone?: string },
	deps: ServiceDeps = {},
): Promise<{
	available: boolean;
	steps: IPublicTrackingStep[];
}> => {
	const order = await prisma.order.findFirst({
		where: {
			orderNumber: query.orderNumber,
			...(query.phone ? { phone: query.phone } : {}),
		},
		select: {
			id: true,
			orderNumber: true,
			consignmentId: true,
			trackingCode: true,
		},
	});

	if (!order || (!order.consignmentId && !order.trackingCode)) {
		return { available: false, steps: [] };
	}

	const result = await fetchTrackingsCached(order.orderNumber, deps);
	if (result.errorMessage || result.steps.length === 0) {
		return { available: false, steps: [] };
	}

	// Map each step strictly through the public sanitizer (no rider info, phones, consignment IDs or internal notes)
	const safeSteps: IPublicTrackingStep[] = result.steps
		.slice(0, 20)
		.map((step) => {
			if (step.status === "created") {
				return {
					stage: "BOOKED",
					labelBn: "কুরিয়ারে বুক করা হয়েছে",
					labelEn: "Booked with Steadfast",
					time: step.timestamp,
				};
			}
			if (step.status === "removed") {
				return {
					stage: "ISSUE",
					labelBn: "কুরিয়ার বুকিং বাতিল/সরানো হয়েছে",
					labelEn: "Consignment removed by sender",
					time: step.timestamp,
				};
			}
			const mapped = mapSteadfastStatus(step.status);
			return {
				stage: mapped.publicStage,
				labelBn: mapped.publicLabelBn,
				labelEn: mapped.publicLabelEn,
				time: step.timestamp,
			};
		});

	return {
		available: true,
		steps: safeSteps,
	};
};

const getCustomerRisk = async (
	rawPhone: string,
	options: { refresh?: boolean } & ServiceDeps = {},
): Promise<ICustomerRiskResult> => {
	const normalized = normalizeBdPhone(rawPhone);
	if (!BD_PHONE_REGEX.test(normalized)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)",
		);
	}

	const cached = await prisma.courierFraudCache.findUnique({
		where: { phone: normalized },
	});

	const now = Date.now();
	if (
		cached &&
		!options.refresh &&
		now - cached.fetchedAt.getTime() < FRAUD_CACHE_TTL_MS
	) {
		const cachedParsed = parseSteadfastFraudResponse(cached.rawResponse);
		return {
			phone: normalized,
			riskLevel: (cached.riskLevel as RiskLevel) || "UNKNOWN",
			totalParcels: cached.totalParcels,
			deliveredCount: cached.deliveredCount,
			cancelledCount: cached.cancelledCount,
			successRate: cached.successRate,
			scoringDisabled: cachedParsed.scoringDisabled,
			rawResponse: cached.rawResponse,
			cached: true,
			fetchedAt: cached.fetchedAt.toISOString(),
		};
	}

	const client = options.client ?? defaultSteadfastClient;
	const enabled = await getSiteCourierEnabled();
	if (!enabled || !client.isConfigured() || client.isCredentialsRejected()) {
		if (cached) {
			const cachedParsed = parseSteadfastFraudResponse(cached.rawResponse);
			return {
				phone: normalized,
				riskLevel: (cached.riskLevel as RiskLevel) || "UNKNOWN",
				totalParcels: cached.totalParcels,
				deliveredCount: cached.deliveredCount,
				cancelledCount: cached.cancelledCount,
				successRate: cached.successRate,
				scoringDisabled: cachedParsed.scoringDisabled,
				rawResponse: cached.rawResponse,
				cached: true,
				fetchedAt: cached.fetchedAt.toISOString(),
			};
		}
		return {
			phone: normalized,
			riskLevel: "UNKNOWN",
			totalParcels: null,
			deliveredCount: null,
			cancelledCount: null,
			successRate: null,
			scoringDisabled: false,
			rawResponse: null,
			cached: false,
			fetchedAt: new Date().toISOString(),
			unavailableReason: client.isCredentialsRejected()
				? "Credentials rejected"
				: "Steadfast not configured",
		};
	}

	const res = await client.getFraudCheckScore(normalized);
	if (!res.ok) {
		if (cached) {
			const cachedParsed = parseSteadfastFraudResponse(cached.rawResponse);
			return {
				phone: normalized,
				riskLevel: (cached.riskLevel as RiskLevel) || "UNKNOWN",
				totalParcels: cached.totalParcels,
				deliveredCount: cached.deliveredCount,
				cancelledCount: cached.cancelledCount,
				successRate: cached.successRate,
				scoringDisabled: cachedParsed.scoringDisabled,
				rawResponse: cached.rawResponse,
				cached: true,
				fetchedAt: cached.fetchedAt.toISOString(),
				unavailableReason: res.errorMessage,
			};
		}
		return {
			phone: normalized,
			riskLevel: "UNKNOWN",
			totalParcels: null,
			deliveredCount: null,
			cancelledCount: null,
			successRate: null,
			scoringDisabled: false,
			rawResponse: null,
			cached: false,
			fetchedAt: new Date().toISOString(),
			unavailableReason: res.errorMessage || "Fraud check unavailable",
		};
	}

	const parsed = parseSteadfastFraudResponse(res.data);
	const safeRaw = truncateJsonSafe(res.data) ?? {};

	const stored = await prisma.courierFraudCache.upsert({
		where: { phone: normalized },
		update: {
			riskLevel: parsed.riskLevel,
			totalParcels: parsed.totalParcels,
			deliveredCount: parsed.deliveredCount,
			cancelledCount: parsed.cancelledCount,
			successRate: parsed.successRate,
			rawResponse: safeRaw as Prisma.InputJsonValue,
			fetchedAt: new Date(),
		},
		create: {
			phone: normalized,
			riskLevel: parsed.riskLevel,
			totalParcels: parsed.totalParcels,
			deliveredCount: parsed.deliveredCount,
			cancelledCount: parsed.cancelledCount,
			successRate: parsed.successRate,
			rawResponse: safeRaw as Prisma.InputJsonValue,
			fetchedAt: new Date(),
		},
	});

	return {
		phone: normalized,
		riskLevel: parsed.riskLevel,
		totalParcels: parsed.totalParcels,
		deliveredCount: parsed.deliveredCount,
		cancelledCount: parsed.cancelledCount,
		successRate: parsed.successRate,
		scoringDisabled: parsed.scoringDisabled,
		rawResponse: stored.rawResponse,
		cached: false,
		fetchedAt: stored.fetchedAt.toISOString(),
	};
};

const getBalance = async (deps: ServiceDeps & { force?: boolean } = {}) => {
	const client = deps.client ?? defaultSteadfastClient;
	if (!deps.force && balanceCache && Date.now() < balanceCache.expiresAt) {
		return {
			balance: balanceCache.data.balance,
			cached: true,
			updatedAt: balanceCache.updatedAt,
			configured: client.isConfigured(),
		};
	}

	if (!client.isConfigured()) {
		return {
			balance: null,
			cached: false,
			updatedAt: new Date().toISOString(),
			configured: false,
			errorMessage: "Steadfast credentials not configured",
		};
	}

	if (client.isCredentialsRejected()) {
		return {
			balance: null,
			cached: false,
			updatedAt: new Date().toISOString(),
			configured: true,
			errorMessage: "Steadfast credentials rejected (401)",
		};
	}

	const res = await client.getBalance();
	if (!res.ok || !res.data) {
		return {
			balance: balanceCache?.data.balance ?? null,
			cached: false,
			updatedAt: new Date().toISOString(),
			configured: true,
			errorMessage: res.errorMessage || "Failed to fetch balance",
		};
	}

	const rawBal = res.data.current_balance ?? res.data.balance ?? null;
	const balanceNum =
		rawBal !== null && rawBal !== undefined && !Number.isNaN(Number(rawBal))
			? Number(rawBal)
			: null;
	const nowIso = new Date().toISOString();

	balanceCache = {
		data: { balance: balanceNum, raw: res.data },
		expiresAt: Date.now() + COURIER_CACHE_TTL_MS,
		updatedAt: nowIso,
	};

	return {
		balance: balanceNum,
		cached: false,
		updatedAt: nowIso,
		configured: true,
	};
};

function normalizePaymentsList(raw: unknown): unknown[] {
	if (Array.isArray(raw)) return raw;
	if (raw && typeof raw === "object") {
		const obj = raw as Record<string, unknown>;
		if (Array.isArray(obj.data)) return obj.data;
		if (Array.isArray(obj.payments)) return obj.payments;
		if (obj.data && typeof obj.data === "object") {
			const nested = obj.data as Record<string, unknown>;
			if (Array.isArray(nested.data)) return nested.data;
		}
	}
	return [];
}

const getPayments = async (page = 1, deps: ServiceDeps = {}) => {
	const safePage = Math.max(1, Math.floor(page));
	const client = deps.client ?? defaultSteadfastClient;
	const cached = paymentsCache.get(safePage);
	if (cached && Date.now() < cached.expiresAt) {
		return {
			items: cached.data.items,
			cached: true,
			page: safePage,
			configured: client.isConfigured(),
		};
	}

	if (!client.isConfigured() || client.isCredentialsRejected()) {
		return {
			items: [],
			cached: false,
			page: safePage,
			configured: client.isConfigured(),
			errorMessage: client.isCredentialsRejected()
				? "Steadfast credentials rejected (401)"
				: "Steadfast credentials not configured",
		};
	}

	const res = await client.getPayments(safePage);
	if (!res.ok) {
		return {
			items: [],
			cached: false,
			page: safePage,
			configured: true,
			errorMessage: res.errorMessage || "Failed to fetch payouts",
		};
	}

	const items = normalizePaymentsList(res.data);
	paymentsCache.set(safePage, {
		data: { items, raw: res.data },
		expiresAt: Date.now() + COURIER_CACHE_TTL_MS,
		updatedAt: new Date().toISOString(),
	});

	return {
		items,
		cached: false,
		page: safePage,
		configured: true,
	};
};

const requestPickup = async (
	orderId: string,
	payload: { confirm: true; note?: string },
	deps: ServiceDeps = {},
) => {
	const client = deps.client ?? defaultSteadfastClient;
	await ensureCourierReady(client);

	const order = await prisma.order.findUnique({ where: { id: orderId } });
	if (!order) {
		throw new AppError(httpStatus.NOT_FOUND, "Order not found");
	}
	if (!order.consignmentId && !order.trackingCode) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"অর্ডারটি এখনও কুরিয়ারে বুক করা হয়নি।",
		);
	}

	const reqPayload: Record<string, unknown> = {
		consignment_id: order.consignmentId,
		invoice: order.orderNumber,
		...(payload.note ? { note: sanitizeSteadfastText(payload.note, 300) } : {}),
	};

	const res = await client.createPickupRequest(reqPayload);
	await prisma.courierEvent.create({
		data: {
			orderId: order.id,
			source: CourierEventSource.PICKUP_REQUEST,
			status: res.ok ? "requested" : "failed",
			processingStatus: res.ok ? "PROCESSED" : "FAILED",
			note: payload.note || res.errorMessage || "Pickup request",
			payload: (truncateJsonSafe(res.data) ?? {}) as Prisma.InputJsonValue,
		},
	});

	if (!res.ok) {
		throw new AppError(
			httpStatus.BAD_GATEWAY,
			res.errorMessage || "Pickup request failed",
			"",
			res.errorCode,
		);
	}

	return res.data;
};

const requestReturn = async (
	orderId: string,
	payload: { confirm: true; reason?: string },
	deps: ServiceDeps = {},
) => {
	const client = deps.client ?? defaultSteadfastClient;
	await ensureCourierReady(client);

	const order = await prisma.order.findUnique({ where: { id: orderId } });
	if (!order) {
		throw new AppError(httpStatus.NOT_FOUND, "Order not found");
	}
	if (!order.consignmentId && !order.trackingCode) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"অর্ডারটি এখনও কুরিয়ারে বুক করা হয়নি।",
		);
	}

	const reqPayload: Record<string, unknown> = {
		consignment_id: order.consignmentId,
		invoice: order.orderNumber,
		...(payload.reason
			? { reason: sanitizeSteadfastText(payload.reason, 300) }
			: {}),
	};

	const res = await client.createReturnRequest(reqPayload);
	await prisma.courierEvent.create({
		data: {
			orderId: order.id,
			source: CourierEventSource.RETURN_REQUEST,
			status: res.ok ? "requested" : "failed",
			processingStatus: res.ok ? "PROCESSED" : "FAILED",
			note: payload.reason || res.errorMessage || "Return request",
			payload: (truncateJsonSafe(res.data) ?? {}) as Prisma.InputJsonValue,
		},
	});

	if (!res.ok) {
		throw new AppError(
			httpStatus.BAD_GATEWAY,
			res.errorMessage || "Return request failed",
			"",
			res.errorCode,
		);
	}

	return res.data;
};

const handleWebhook = async (
	headers: { authorization?: string; webhookTokenHeader?: string },
	rawBody: unknown,
	deps: ServiceDeps = {},
) => {
	const client = deps.client ?? defaultSteadfastClient;
	const expectedToken =
		client.getRuntimeConfig().webhookToken || config.steadfast.webhookToken;

	// Never accept unauthenticated webhook updates when STEADFAST_WEBHOOK_TOKEN is unset
	if (!expectedToken) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"Webhook authentication not configured",
			"",
			"WEBHOOK_NOT_CONFIGURED",
		);
	}

	const bearerRaw = headers.authorization?.startsWith("Bearer ")
		? headers.authorization.slice(7).trim()
		: undefined;
	const fallbackRaw = headers.webhookTokenHeader?.trim();
	const providedToken = bearerRaw || fallbackRaw;

	if (!constantTimeTokenEqual(providedToken, expectedToken)) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"Invalid webhook token",
			"",
			"WEBHOOK_UNAUTHORIZED",
		);
	}

	const parsed = parseSteadfastWebhookPayload(rawBody);
	const safePayload = (truncateJsonSafe(rawBody) ??
		{}) as Prisma.InputJsonValue;

	const existingEvent = await prisma.courierEvent.findUnique({
		where: { eventKey: parsed.eventKey },
		select: { id: true },
	});
	if (existingEvent) {
		return {
			accepted: true,
			duplicate: true,
			processingStatus: "DUPLICATE",
		};
	}

	let order: Order | null = null;
	if (parsed.invoice) {
		order = await prisma.order.findUnique({
			where: { orderNumber: parsed.invoice },
		});
	}
	if (!order && parsed.consignmentId) {
		order = await prisma.order.findFirst({
			where: { consignmentId: parsed.consignmentId },
		});
	}
	if (!order && parsed.trackingCode) {
		order = await prisma.order.findFirst({
			where: { trackingCode: parsed.trackingCode },
		});
	}

	if (
		!order ||
		parsed.kind === "PAYOUT_EVENT" ||
		parsed.kind === "RETURN_EVENT" ||
		parsed.kind === "UNKNOWN" ||
		(!parsed.courierStatus && !parsed.returnStatus)
	) {
		try {
			await prisma.courierEvent.create({
				data: {
					orderId: order?.id ?? null,
					source: CourierEventSource.WEBHOOK,
					status: parsed.returnStatus || parsed.courierStatus || parsed.kind,
					eventKey: parsed.eventKey,
					processingStatus: "IGNORED",
					note: !order
						? "Ignored webhook: order not matched"
						: `Ignored webhook kind: ${parsed.kind}`,
					payload: safePayload,
				},
			});
		} catch (err) {
			// Ignore unique conflict on duplicate concurrent webhook
			if (
				err &&
				typeof err === "object" &&
				"code" in err &&
				(err as { code?: string }).code === "P2002"
			) {
				return {
					accepted: true,
					duplicate: true,
					processingStatus: "DUPLICATE",
				};
			}
		}
		return {
			accepted: true,
			duplicate: false,
			processingStatus: "IGNORED",
		};
	}

	try {
		const rawStatus = parsed.returnStatus || parsed.courierStatus || "unknown";
		const applied = await applyCourierStatusUpdate({
			order,
			source: CourierEventSource.WEBHOOK,
			rawStatus,
			rawPayload: safePayload,
			eventTime: parsed.eventTime,
			eventKey: parsed.eventKey,
			note: parsed.message,
		});

		if (applied.changed && applied.mapped.shouldNotifyAttentionTelegram) {
			await NotificationServices.notifyCourierAttentionTelegram({
				orderNumber: order.orderNumber,
				courierStatus: applied.mapped.normalizedStatus,
				statusLabelBn: applied.mapped.labelBn,
				trackingCode: order.trackingCode,
			}).catch(() => {});
		}

		return {
			accepted: true,
			duplicate: false,
			processingStatus: "PROCESSED",
			orderNumber: order.orderNumber,
			courierStatus: applied.mapped.normalizedStatus,
		};
	} catch (err) {
		if (
			err &&
			typeof err === "object" &&
			"code" in err &&
			(err as { code?: string }).code === "P2002"
		) {
			return { accepted: true, duplicate: true, processingStatus: "DUPLICATE" };
		}

		await prisma.courierEvent
			.create({
				data: {
					orderId: order.id,
					source: CourierEventSource.WEBHOOK,
					status: parsed.courierStatus ?? "error",
					processingStatus: "FAILED",
					note: scrubSteadfastCredentials(err).slice(0, 200),
					payload: safePayload,
				},
			})
			.catch(() => {});

		return {
			accepted: true,
			duplicate: false,
			processingStatus: "FAILED",
		};
	}
};

export function resetCourierCachesForTest() {
	balanceCache = null;
	paymentsCache.clear();
	trackingsCache.clear();
}

const getEventLogs = async (query: {
	page: number;
	limit: number;
	processingStatus?: string;
}) => {
	const page = Math.max(1, query.page);
	const limit = Math.min(50, Math.max(1, query.limit));
	const skip = (page - 1) * limit;

	const where: Prisma.CourierEventWhereInput = {
		...(query.processingStatus
			? { processingStatus: query.processingStatus }
			: {}),
	};

	const [data, total] = await Promise.all([
		prisma.courierEvent.findMany({
			where,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: limit,
			select: {
				id: true,
				orderId: true,
				source: true,
				status: true,
				processingStatus: true,
				note: true,
				createdAt: true,
				order: {
					select: {
						orderNumber: true,
						trackingCode: true,
					},
				},
			},
		}),
		prisma.courierEvent.count({ where }),
	]);

	return {
		data,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

export const CourierServices = {
	getStatus,
	getEventLogs,
	updateSettings,
	bookOrder,
	bulkBookOrders,
	refreshOrderStatus,
	getOrderTrackings,
	getPublicTrackSteps,
	getCustomerRisk,
	getBalance,
	getPayments,
	requestPickup,
	requestReturn,
	handleWebhook,
	applyCourierStatusUpdate,
};
