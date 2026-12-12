import z from "zod";
import { NotificationStatus } from "../../../generated/prisma/enums";
import config, {
	parseTelegramChatIds,
	parseWhatsAppAdminNumbers,
} from "../../config";
import { prisma } from "../../lib/prisma";
import { parseQuery } from "../../utils/queryValidation";
import { BrandServices } from "../brand/brand.service";
import type {
	INotificationOrderInput,
	ITelegramAlertResult,
	ITelegramSendOptions,
	IWhatsAppAlertResult,
	IWhatsAppSendOptions,
} from "./notification.interface";
import {
	normalizeIncludedSections,
	sendDailySummaryReport,
} from "./summary.service";
import {
	escapeTelegramHtml,
	maskChatId,
	scrubSecretToken,
	sendTelegramAlert,
	sendTelegramCustomHtmlNotice,
} from "./telegram.service";
import { maskPhoneNumber, sendWhatsAppAlert } from "./whatsapp.service";

type NotificationChannel = "WHATSAPP" | "TELEGRAM";

const DEFAULT_DISPATCH_TIMEOUT_MS = 10000;

const LOG_SELECT = {
	id: true,
	type: true,
	channel: true,
	orderId: true,
	orderNumber: true,
	status: true,
	errorCode: true,
	errorMessage: true,
	providerMessageId: true,
	createdAt: true,
} as const;

const getSiteNotificationSettings = async () => {
	try {
		return await prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
			select: {
				whatsappAlertsEnabled: true,
				whatsappExtraNumbers: true,
				telegramAlertsEnabled: true,
				telegramExtraChatIds: true,
			},
		});
	} catch {
		return {
			whatsappAlertsEnabled: true,
			whatsappExtraNumbers: "",
			telegramAlertsEnabled: true,
			telegramExtraChatIds: "",
		};
	}
};

const getCombinedAdminNumbers = (extraRaw: string): string[] => {
	const envNumbers = config.whatsapp.adminNumbers;
	const extraNumbers = parseWhatsAppAdminNumbers(extraRaw);
	return [...new Set([...envNumbers, ...extraNumbers])];
};

const getCombinedTelegramChatIds = (extraRaw: string): string[] => {
	const envChatIds = config.telegram.chatIds;
	const extraChatIds = parseTelegramChatIds(extraRaw);
	return [...new Set([...envChatIds, ...extraChatIds])];
};

function buildSampleTestOrder(): INotificationOrderInput {
	return {
		id: "test-order",
		orderNumber: "MB-TEST-000001",
		customerName: "টেস্ট গ্রাহক (Test)",
		phone: "01700000000",
		districtName: "ঢাকা",
		thanaName: "ধানমন্ডি",
		subtotal: 1150,
		discount: 0,
		deliveryCharge: 100,
		grandTotal: 1250,
		paymentMethod: "COD",
		items: [
			{
				productNameBn: "রাজশাহী হিমসাগর আম",
				variantName: "৫ কেজি",
				quantity: 1,
				freeQuantity: 0,
			},
		],
	};
}

interface ChannelDispatchSpec {
	channel: NotificationChannel;
	enabled: boolean;
	isConfigured: boolean;
	disabledMessage: string;
	notConfiguredMessage: string;
	send: () => Promise<{
		success: boolean;
		errorCode?: string;
		errorMessage?: string;
		messageId?: string;
	}>;
	sanitizeError?: (msg: string) => string;
}

async function dispatchChannelNewOrder(
	order: INotificationOrderInput,
	spec: ChannelDispatchSpec,
): Promise<void> {
	try {
		if (!spec.enabled) {
			await prisma.notificationLog.create({
				data: {
					type: "NEW_ORDER",
					channel: spec.channel,
					orderId: order.id,
					orderNumber: order.orderNumber,
					status: NotificationStatus.SKIPPED,
					errorCode: "DISABLED_IN_SETTINGS",
					errorMessage: spec.disabledMessage,
				},
			});
			return;
		}

		if (!spec.isConfigured) {
			await prisma.notificationLog.create({
				data: {
					type: "NEW_ORDER",
					channel: spec.channel,
					orderId: order.id,
					orderNumber: order.orderNumber,
					status: NotificationStatus.SKIPPED,
					errorCode: "NOT_CONFIGURED",
					errorMessage: spec.notConfiguredMessage,
				},
			});
			return;
		}

		// Duplicate protection: never send a second SENT alert for the same order per channel
		const alreadySent = await prisma.notificationLog.findFirst({
			where: {
				orderId: order.id,
				type: "NEW_ORDER",
				channel: spec.channel,
				status: NotificationStatus.SENT,
			},
			select: { id: true },
		});
		if (alreadySent) {
			return;
		}

		const result = await spec.send();

		try {
			await prisma.notificationLog.create({
				data: {
					type: "NEW_ORDER",
					channel: spec.channel,
					orderId: order.id,
					orderNumber: order.orderNumber,
					status: result.success
						? NotificationStatus.SENT
						: NotificationStatus.FAILED,
					errorCode: result.errorCode ?? null,
					errorMessage: result.errorMessage ?? null,
					providerMessageId: result.messageId ?? null,
				},
			});
		} catch (logErr) {
			console.error(
				"NotificationLog write error:",
				logErr instanceof Error ? logErr.message : "unknown",
			);
		}
	} catch (err) {
		const rawMessage =
			err instanceof Error ? err.message : "Unexpected notification failure";
		const safeMessage = (
			spec.sanitizeError ? spec.sanitizeError(rawMessage) : rawMessage
		).slice(0, 160);

		try {
			await prisma.notificationLog.create({
				data: {
					type: "NEW_ORDER",
					channel: spec.channel,
					orderId: order.id,
					orderNumber: order.orderNumber,
					status: NotificationStatus.FAILED,
					errorCode: "UNEXPECTED_ERROR",
					errorMessage: safeMessage,
				},
			});
		} catch {
			// Swallow completely so order creation is never affected
		}
	}
}

export interface INotifyNewOrderOptions {
	fetchFn?: typeof fetch;
	whatsappFetchFn?: typeof fetch;
	telegramFetchFn?: typeof fetch;
	timeoutMs?: number;
	dispatchTimeoutMs?: number;
}

/**
 * Triggers WhatsApp and Telegram new-order alerts concurrently after an order commits.
 * Each channel is isolated, idempotent per order, and bounded by a short timeout
 * so neither failure nor slowness can break or stall order creation.
 */
const notifyNewOrder = async (
	order: INotificationOrderInput,
	options: INotifyNewOrderOptions = {},
): Promise<void> => {
	let dispatchTimer: ReturnType<typeof setTimeout> | undefined;
	try {
		const [siteSetting, brandConfig] = await Promise.all([
			getSiteNotificationSettings(),
			BrandServices.getPublishedSiteConfig(),
		]);
		const adminNumbers = getCombinedAdminNumbers(
			siteSetting.whatsappExtraNumbers,
		);
		const telegramChatIds = getCombinedTelegramChatIds(
			siteSetting.telegramExtraChatIds,
		);

		const whatsappPromise = dispatchChannelNewOrder(order, {
			channel: "WHATSAPP",
			enabled:
				brandConfig.features.whatsappAlerts &&
				siteSetting.whatsappAlertsEnabled,
			isConfigured: Boolean(
				config.whatsapp.accessToken &&
					config.whatsapp.phoneNumberId &&
					adminNumbers.length > 0,
			),
			disabledMessage: "WhatsApp alerts are disabled",
			notConfiguredMessage: "WhatsApp environment configuration is incomplete",
			send: () =>
				sendWhatsAppAlert(order, {
					fetchFn: options.whatsappFetchFn ?? options.fetchFn,
					timeoutMs: options.timeoutMs,
					configOverride: { adminNumbers },
					shopName: brandConfig.shopName,
				}),
		});

		const telegramPromise = dispatchChannelNewOrder(order, {
			channel: "TELEGRAM",
			enabled:
				brandConfig.features.telegramAlerts &&
				siteSetting.telegramAlertsEnabled,
			isConfigured: Boolean(
				config.telegram.botToken && telegramChatIds.length > 0,
			),
			disabledMessage: "Telegram alerts are disabled",
			notConfiguredMessage: "Telegram environment configuration is incomplete",
			send: () =>
				sendTelegramAlert(order, {
					fetchFn: options.telegramFetchFn ?? options.fetchFn,
					timeoutMs: options.timeoutMs,
					configOverride: { chatIds: telegramChatIds },
					shopName: brandConfig.shopName,
				}),
			sanitizeError: (msg) => scrubSecretToken(msg, config.telegram.botToken),
		});

		const boundMs = options.dispatchTimeoutMs ?? DEFAULT_DISPATCH_TIMEOUT_MS;
		const allSettled = Promise.allSettled([whatsappPromise, telegramPromise]);
		const timeoutPromise = new Promise<void>((resolve) => {
			dispatchTimer = setTimeout(resolve, boundMs);
		});

		await Promise.race([allSettled, timeoutPromise]);
	} catch {
		// Never throw back into order creation
	} finally {
		if (dispatchTimer) {
			clearTimeout(dispatchTimer);
		}
	}
};

const getWhatsAppStatus = async () => {
	const siteSetting = await getSiteNotificationSettings();
	const extraNumbers = parseWhatsAppAdminNumbers(
		siteSetting.whatsappExtraNumbers,
	);
	const allNumbers = getCombinedAdminNumbers(siteSetting.whatsappExtraNumbers);

	const recentLogs = await prisma.notificationLog.findMany({
		where: { channel: "WHATSAPP" },
		orderBy: [{ createdAt: "desc" }, { id: "desc" }],
		take: 20,
		select: LOG_SELECT,
	});

	return {
		configured: {
			accessToken: Boolean(config.whatsapp.accessToken),
			phoneNumberId: Boolean(config.whatsapp.phoneNumberId),
			businessAccountId: Boolean(config.whatsapp.businessAccountId),
			adminNumbers: allNumbers.length > 0,
			templateName: Boolean(config.whatsapp.templateName),
		},
		isReady: Boolean(
			config.whatsapp.accessToken &&
				config.whatsapp.phoneNumberId &&
				allNumbers.length > 0,
		),
		enabled: siteSetting.whatsappAlertsEnabled,
		mode: config.whatsapp.templateName
			? ("template" as const)
			: ("text" as const),
		templateLang: config.whatsapp.templateLang,
		apiVersion: config.whatsapp.apiVersion,
		maskedAdminNumbers: allNumbers.map(maskPhoneNumber),
		maskedExtraNumbers: extraNumbers.map(maskPhoneNumber),
		recentLogs,
	};
};

const updateWhatsAppSettings = async (payload: {
	whatsappAlertsEnabled?: boolean;
	whatsappExtraNumbers?: string[];
}) => {
	const data: {
		whatsappAlertsEnabled?: boolean;
		whatsappExtraNumbers?: string;
	} = {};

	if (typeof payload.whatsappAlertsEnabled === "boolean") {
		data.whatsappAlertsEnabled = payload.whatsappAlertsEnabled;
	}

	if (Array.isArray(payload.whatsappExtraNumbers)) {
		data.whatsappExtraNumbers = payload.whatsappExtraNumbers.join(",");
	}

	await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: data,
		create: { id: 1, ...data },
	});

	return getWhatsAppStatus();
};

const getTelegramStatus = async () => {
	const siteSetting = await getSiteNotificationSettings();
	const extraChatIds = parseTelegramChatIds(siteSetting.telegramExtraChatIds);
	const allChatIds = getCombinedTelegramChatIds(
		siteSetting.telegramExtraChatIds,
	);

	const recentLogs = await prisma.notificationLog.findMany({
		where: { channel: "TELEGRAM" },
		orderBy: [{ createdAt: "desc" }, { id: "desc" }],
		take: 20,
		select: LOG_SELECT,
	});

	return {
		configured: {
			botToken: Boolean(config.telegram.botToken),
			chatIds: allChatIds.length > 0,
			apiBase: Boolean(config.telegram.apiBase),
		},
		isReady: Boolean(config.telegram.botToken && allChatIds.length > 0),
		enabled: siteSetting.telegramAlertsEnabled,
		maskedChatIds: allChatIds.map(maskChatId),
		maskedExtraChatIds: extraChatIds.map(maskChatId),
		recentLogs,
	};
};

const updateTelegramSettings = async (payload: {
	telegramAlertsEnabled?: boolean;
	telegramExtraChatIds?: string[];
}) => {
	const data: {
		telegramAlertsEnabled?: boolean;
		telegramExtraChatIds?: string;
	} = {};

	if (typeof payload.telegramAlertsEnabled === "boolean") {
		data.telegramAlertsEnabled = payload.telegramAlertsEnabled;
	}

	if (Array.isArray(payload.telegramExtraChatIds)) {
		data.telegramExtraChatIds = payload.telegramExtraChatIds.join(",");
	}

	await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: data,
		create: { id: 1, ...data },
	});

	return getTelegramStatus();
};

async function recordTestNotificationLog(
	channel: NotificationChannel,
	result: {
		success: boolean;
		errorCode?: string;
		errorMessage?: string;
		messageId?: string;
	},
): Promise<void> {
	try {
		await prisma.notificationLog.create({
			data: {
				type: "TEST_ALERT",
				channel,
				orderId: null,
				orderNumber: "TEST",
				status: result.success
					? NotificationStatus.SENT
					: result.errorCode === "NOT_CONFIGURED"
						? NotificationStatus.SKIPPED
						: NotificationStatus.FAILED,
				errorCode: result.errorCode ?? null,
				errorMessage: result.errorMessage ?? null,
				providerMessageId: result.messageId ?? null,
			},
		});
	} catch {
		// Do not fail test response if log insert fails
	}
}

const sendWhatsAppTestAlert = async (
	options: Pick<IWhatsAppSendOptions, "fetchFn" | "timeoutMs"> = {},
): Promise<IWhatsAppAlertResult> => {
	const siteSetting = await getSiteNotificationSettings();
	const adminNumbers = getCombinedAdminNumbers(
		siteSetting.whatsappExtraNumbers,
	);

	const result = await sendWhatsAppAlert(buildSampleTestOrder(), {
		fetchFn: options.fetchFn,
		timeoutMs: options.timeoutMs,
		configOverride: { adminNumbers },
		isTest: true,
	});

	await recordTestNotificationLog("WHATSAPP", result);
	return result;
};

const sendTelegramTestAlert = async (
	options: Pick<ITelegramSendOptions, "fetchFn" | "timeoutMs"> = {},
): Promise<ITelegramAlertResult> => {
	const siteSetting = await getSiteNotificationSettings();
	const chatIds = getCombinedTelegramChatIds(siteSetting.telegramExtraChatIds);

	const result = await sendTelegramAlert(buildSampleTestOrder(), {
		fetchFn: options.fetchFn,
		timeoutMs: options.timeoutMs,
		configOverride: { chatIds },
		isTest: true,
	});

	await recordTestNotificationLog("TELEGRAM", result);
	return result;
};

const NotificationLogsQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(10),
	status: z.enum(NotificationStatus).optional(),
});

const getNotificationLogsByChannel = async (
	channel: NotificationChannel,
	rawQuery: unknown = {},
) => {
	const query = parseQuery(NotificationLogsQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const where = {
		channel,
		...(query.status ? { status: query.status } : {}),
	};

	const [data, total] = await Promise.all([
		prisma.notificationLog.findMany({
			where,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: limit,
			select: LOG_SELECT,
		}),
		prisma.notificationLog.count({ where }),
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

const getWhatsAppLogs = (rawQuery: unknown = {}) =>
	getNotificationLogsByChannel("WHATSAPP", rawQuery);

const getTelegramLogs = (rawQuery: unknown = {}) =>
	getNotificationLogsByChannel("TELEGRAM", rawQuery);

const notifyCourierAttentionTelegram = async (
	input: {
		orderNumber: string;
		courierStatus: string;
		statusLabelBn: string;
		trackingCode?: string | null;
	},
	options: { fetchFn?: typeof fetch; timeoutMs?: number } = {},
): Promise<void> => {
	try {
		const siteSetting = await getSiteNotificationSettings();
		if (!siteSetting.telegramAlertsEnabled) return;
		const chatIds = getCombinedTelegramChatIds(
			siteSetting.telegramExtraChatIds,
		);
		if (!config.telegram.botToken || chatIds.length === 0) return;

		const safeOrder = escapeTelegramHtml(input.orderNumber, 48);
		const safeLabel = escapeTelegramHtml(input.statusLabelBn, 120);
		const trackingSuffix = input.trackingCode
			? ` (Tracking: <code>${escapeTelegramHtml(input.trackingCode, 64)}</code>)`
			: "";
		const line = `⚠️ <b>কুরিয়ার আপডেট (${safeOrder})</b>: ${safeLabel}${trackingSuffix}`;

		await sendTelegramCustomHtmlNotice(line, {
			fetchFn: options.fetchFn,
			timeoutMs: options.timeoutMs,
			configOverride: { chatIds },
		});
	} catch {
		// Never fail webhook or status sync on notification errors
	}
};

const getSummarySettings = async () => {
	const setting = await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
		select: {
			dailySummaryEnabled: true,
			dailySummaryIncludeSections: true,
			lowStockAlertsEnabled: true,
			defaultLowStockThreshold: true,
			lastDailySummaryDate: true,
			lastDailySummaryAt: true,
			telegramAlertsEnabled: true,
			telegramExtraChatIds: true,
		},
	});
	const chatIds = getCombinedTelegramChatIds(setting.telegramExtraChatIds);
	return {
		dailySummaryEnabled: setting.dailySummaryEnabled,
		dailySummaryIncludeSections: normalizeIncludedSections(
			setting.dailySummaryIncludeSections,
		),
		lowStockAlertsEnabled: setting.lowStockAlertsEnabled,
		defaultLowStockThreshold: setting.defaultLowStockThreshold,
		lastDailySummaryDate: setting.lastDailySummaryDate,
		lastDailySummaryAt: setting.lastDailySummaryAt,
		telegramConfigured: Boolean(config.telegram.botToken && chatIds.length > 0),
		cronConfigured: Boolean(config.cron.secret),
	};
};

const updateSummarySettings = async (payload: {
	dailySummaryEnabled?: boolean;
	lowStockAlertsEnabled?: boolean;
	defaultLowStockThreshold?: number;
	dailySummaryIncludeSections?: string[];
}) => {
	await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {
			...(payload.dailySummaryEnabled !== undefined && {
				dailySummaryEnabled: payload.dailySummaryEnabled,
			}),
			...(payload.lowStockAlertsEnabled !== undefined && {
				lowStockAlertsEnabled: payload.lowStockAlertsEnabled,
			}),
			...(payload.defaultLowStockThreshold !== undefined && {
				defaultLowStockThreshold: payload.defaultLowStockThreshold,
			}),
			...(payload.dailySummaryIncludeSections !== undefined && {
				dailySummaryIncludeSections: payload.dailySummaryIncludeSections,
			}),
		},
		create: {
			id: 1,
			dailySummaryEnabled: payload.dailySummaryEnabled ?? true,
			lowStockAlertsEnabled: payload.lowStockAlertsEnabled ?? true,
			defaultLowStockThreshold: payload.defaultLowStockThreshold ?? 5,
			...(payload.dailySummaryIncludeSections !== undefined && {
				dailySummaryIncludeSections: payload.dailySummaryIncludeSections,
			}),
		},
	});
	return getSummarySettings();
};

const sendDailySummaryNow = async (date?: string) => {
	return sendDailySummaryReport({ date, force: true, isCron: false });
};

const getSummaryAndLowStockLogs = async (rawQuery: unknown = {}) => {
	const query = parseQuery(NotificationLogsQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const where = {
		type: { in: ["DAILY_SUMMARY", "LOW_STOCK"] },
		...(query.status ? { status: query.status } : {}),
	};

	const [data, total] = await Promise.all([
		prisma.notificationLog.findMany({
			where,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: limit,
			select: LOG_SELECT,
		}),
		prisma.notificationLog.count({ where }),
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

export const NotificationServices = {
	notifyNewOrder,
	notifyCourierAttentionTelegram,
	getWhatsAppStatus,
	getWhatsAppLogs,
	updateWhatsAppSettings,
	sendWhatsAppTestAlert,
	getTelegramStatus,
	getTelegramLogs,
	updateTelegramSettings,
	sendTelegramTestAlert,
	getSummarySettings,
	updateSummarySettings,
	sendDailySummaryNow,
	getSummaryAndLowStockLogs,
};
