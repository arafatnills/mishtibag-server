import z from "zod";
import { NotificationStatus } from "../../../generated/prisma/enums";
import config, { parseWhatsAppAdminNumbers } from "../../config";
import { prisma } from "../../lib/prisma";
import { parseQuery } from "../../utils/queryValidation";
import type {
	IWhatsAppAlertResult,
	IWhatsAppOrderInput,
	IWhatsAppSendOptions,
} from "./notification.interface";
import { maskPhoneNumber, sendWhatsAppAlert } from "./whatsapp.service";

const getSiteWhatsAppSettings = async () => {
	try {
		return await prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
			select: {
				whatsappAlertsEnabled: true,
				whatsappExtraNumbers: true,
			},
		});
	} catch {
		return {
			whatsappAlertsEnabled: true,
			whatsappExtraNumbers: "",
		};
	}
};

const getCombinedAdminNumbers = (extraRaw: string): string[] => {
	const envNumbers = config.whatsapp.adminNumbers;
	const extraNumbers = parseWhatsAppAdminNumbers(extraRaw);
	return [...new Set([...envNumbers, ...extraNumbers])];
};

/**
 * Triggers a WhatsApp new-order alert after an order has committed.
 * Bounded by a short timeout (8s default) for Vercel serverless safety,
 * and completely wrapped in try/catch so it never throws or alters order creation.
 */
const notifyNewOrder = async (
	order: IWhatsAppOrderInput,
	options: Pick<IWhatsAppSendOptions, "fetchFn" | "timeoutMs"> = {},
): Promise<void> => {
	try {
		const siteSetting = await getSiteWhatsAppSettings();
		const adminNumbers = getCombinedAdminNumbers(
			siteSetting.whatsappExtraNumbers,
		);

		if (!siteSetting.whatsappAlertsEnabled) {
			await prisma.notificationLog.create({
				data: {
					type: "NEW_ORDER",
					channel: "WHATSAPP",
					orderId: order.id,
					orderNumber: order.orderNumber,
					status: NotificationStatus.SKIPPED,
					errorCode: "DISABLED_IN_SETTINGS",
					errorMessage: "WhatsApp alerts are disabled in site settings",
				},
			});
			return;
		}

		if (
			!config.whatsapp.accessToken ||
			!config.whatsapp.phoneNumberId ||
			adminNumbers.length === 0
		) {
			await prisma.notificationLog.create({
				data: {
					type: "NEW_ORDER",
					channel: "WHATSAPP",
					orderId: order.id,
					orderNumber: order.orderNumber,
					status: NotificationStatus.SKIPPED,
					errorCode: "NOT_CONFIGURED",
					errorMessage: "WhatsApp environment configuration is incomplete",
				},
			});
			return;
		}

		// Duplicate protection: never send a second SENT alert for the same order
		const alreadySent = await prisma.notificationLog.findFirst({
			where: {
				orderId: order.id,
				type: "NEW_ORDER",
				channel: "WHATSAPP",
				status: NotificationStatus.SENT,
			},
			select: { id: true },
		});
		if (alreadySent) {
			return;
		}

		const result = await sendWhatsAppAlert(order, {
			fetchFn: options.fetchFn,
			timeoutMs: options.timeoutMs,
			configOverride: { adminNumbers },
		});

		try {
			await prisma.notificationLog.create({
				data: {
					type: "NEW_ORDER",
					channel: "WHATSAPP",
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
			// Ignore unique constraint race on SENT or logging failures
			console.error(
				"NotificationLog write error:",
				logErr instanceof Error ? logErr.message : "unknown",
			);
		}
	} catch (err) {
		// Never fail order creation; best-effort failure log without secrets
		try {
			await prisma.notificationLog.create({
				data: {
					type: "NEW_ORDER",
					channel: "WHATSAPP",
					orderId: order.id,
					orderNumber: order.orderNumber,
					status: NotificationStatus.FAILED,
					errorCode: "UNEXPECTED_ERROR",
					errorMessage:
						err instanceof Error
							? err.message.slice(0, 160)
							: "Unexpected notification failure",
				},
			});
		} catch {
			// Swallow completely
		}
	}
};

const getWhatsAppStatus = async () => {
	const siteSetting = await getSiteWhatsAppSettings();
	const extraNumbers = parseWhatsAppAdminNumbers(
		siteSetting.whatsappExtraNumbers,
	);
	const allNumbers = getCombinedAdminNumbers(siteSetting.whatsappExtraNumbers);

	const recentLogs = await prisma.notificationLog.findMany({
		where: { channel: "WHATSAPP" },
		orderBy: [{ createdAt: "desc" }, { id: "desc" }],
		take: 20,
		select: {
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
		},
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

const sendWhatsAppTestAlert = async (
	options: Pick<IWhatsAppSendOptions, "fetchFn" | "timeoutMs"> = {},
): Promise<IWhatsAppAlertResult> => {
	const siteSetting = await getSiteWhatsAppSettings();
	const adminNumbers = getCombinedAdminNumbers(
		siteSetting.whatsappExtraNumbers,
	);

	const fakeOrder: IWhatsAppOrderInput = {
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

	const result = await sendWhatsAppAlert(fakeOrder, {
		fetchFn: options.fetchFn,
		timeoutMs: options.timeoutMs,
		configOverride: { adminNumbers },
		isTest: true,
	});

	try {
		await prisma.notificationLog.create({
			data: {
				type: "TEST_ALERT",
				channel: "WHATSAPP",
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

	return result;
};

const WhatsAppLogsQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(10),
	status: z.enum(NotificationStatus).optional(),
});

const getWhatsAppLogs = async (rawQuery: unknown = {}) => {
	const query = parseQuery(WhatsAppLogsQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const where = {
		channel: "WHATSAPP" as const,
		...(query.status ? { status: query.status } : {}),
	};

	const [data, total] = await Promise.all([
		prisma.notificationLog.findMany({
			where,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: limit,
			select: {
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
			},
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
	getWhatsAppStatus,
	getWhatsAppLogs,
	updateWhatsAppSettings,
	sendWhatsAppTestAlert,
};
