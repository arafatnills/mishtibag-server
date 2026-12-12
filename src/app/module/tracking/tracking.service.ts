import z from "zod";
import { TrackingStatus } from "../../../generated/prisma/enums";
import config from "../../config";
import { prisma } from "../../lib/prisma";
import { parseQuery } from "../../utils/queryValidation";
import { BrandServices } from "../brand/brand.service";
import { sendMetaEvent, splitName } from "./meta.service";
import type {
	IMetaCustomDataInput,
	IMetaEventInput,
	IMetaSendOptions,
	IMetaSendResult,
	IMetaTrackingContext,
	IRequestMetaContext,
	MetaMirroredEventName,
} from "./tracking.interface";

const getSiteMetaSetting = async (): Promise<boolean> => {
	try {
		const setting = await prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
			select: { metaTrackingEnabled: true },
		});
		return setting.metaTrackingEnabled;
	} catch {
		return true;
	}
};

const recordTrackingLog = async (params: {
	eventName: string;
	eventId: string;
	orderId?: string | null;
	status: TrackingStatus;
	httpStatus?: number | null;
	errorMessage?: string | null;
}) => {
	try {
		await prisma.trackingLog.create({
			data: {
				eventName: params.eventName,
				eventId: params.eventId,
				orderId: params.orderId ?? null,
				status: params.status,
				httpStatus: params.httpStatus ?? null,
				errorMessage: params.errorMessage ?? null,
			},
		});
	} catch {
		// Ignore unique constraint race on (eventName, eventId) or logging errors
	}
};

const trackServerEvent = async (
	params: {
		event: IMetaEventInput;
		orderId?: string | null;
		consentGiven?: boolean;
	},
	options: Pick<IMetaSendOptions, "fetchFn" | "timeoutMs"> = {},
): Promise<{ status: TrackingStatus; result?: IMetaSendResult }> => {
	const { event, orderId, consentGiven } = params;

	try {
		const [enabled, brandConfig] = await Promise.all([
			getSiteMetaSetting(),
			BrandServices.getPublishedSiteConfig(),
		]);
		if (!enabled || !brandConfig.features.metaTracking) {
			await recordTrackingLog({
				eventName: event.eventName,
				eventId: event.eventId,
				orderId,
				status: TrackingStatus.SKIPPED,
				errorMessage: "Meta tracking is disabled in site settings",
			});
			return { status: TrackingStatus.SKIPPED };
		}

		if (consentGiven !== true) {
			await recordTrackingLog({
				eventName: event.eventName,
				eventId: event.eventId,
				orderId,
				status: TrackingStatus.SKIPPED,
				errorMessage: "Tracking consent not granted",
			});
			return { status: TrackingStatus.SKIPPED };
		}

		if (!config.meta.pixelId || !config.meta.accessToken) {
			await recordTrackingLog({
				eventName: event.eventName,
				eventId: event.eventId,
				orderId,
				status: TrackingStatus.SKIPPED,
				errorMessage: "Meta CAPI environment configuration is incomplete",
			});
			return { status: TrackingStatus.SKIPPED };
		}

		const existing = await prisma.trackingLog.findUnique({
			where: {
				eventName_eventId: {
					eventName: event.eventName,
					eventId: event.eventId,
				},
			},
			select: { id: true, status: true },
		});
		if (existing) {
			return { status: existing.status };
		}

		const result = await sendMetaEvent(event, options);

		await recordTrackingLog({
			eventName: event.eventName,
			eventId: event.eventId,
			orderId,
			status: result.success ? TrackingStatus.SENT : TrackingStatus.FAILED,
			httpStatus: result.httpStatus ?? null,
			errorMessage: result.errorMessage ?? null,
		});

		return {
			status: result.success ? TrackingStatus.SENT : TrackingStatus.FAILED,
			result,
		};
	} catch (err) {
		await recordTrackingLog({
			eventName: event.eventName,
			eventId: event.eventId,
			orderId,
			status: TrackingStatus.FAILED,
			errorMessage:
				err instanceof Error
					? err.message.slice(0, 160)
					: "Unexpected tracking failure",
		});
		return { status: TrackingStatus.FAILED };
	}
};

const trackPublicMirroredEvent = async (
	payload: {
		eventName: MetaMirroredEventName;
		eventId: string;
		eventSourceUrl?: string;
		fbp?: string;
		fbc?: string;
		consentGiven: boolean;
		customData?: IMetaCustomDataInput;
	},
	reqMeta: IRequestMetaContext,
	options: Pick<IMetaSendOptions, "fetchFn" | "timeoutMs"> = {},
) => {
	return trackServerEvent(
		{
			event: {
				eventName: payload.eventName,
				eventId: payload.eventId,
				eventSourceUrl: payload.eventSourceUrl || reqMeta.refererUrl,
				userData: {
					clientIpAddress: reqMeta.clientIpAddress,
					clientUserAgent: reqMeta.clientUserAgent,
					fbp: payload.fbp,
					fbc: payload.fbc,
					country: "bd",
				},
				customData: payload.customData,
			},
			consentGiven: payload.consentGiven,
		},
		options,
	);
};

interface IPurchaseOrderInput {
	id: string;
	orderNumber: string;
	customerName: string;
	phone: string;
	email?: string | null;
	districtName: string;
	grandTotal: number;
	items: Array<{
		id: string;
		productId?: string | null;
		quantity: number;
		unitPrice: number;
	}>;
}

const trackServerPurchase = async (
	order: IPurchaseOrderInput,
	metaTracking: IMetaTrackingContext | undefined,
	reqMeta: IRequestMetaContext,
	options: Pick<IMetaSendOptions, "fetchFn" | "timeoutMs"> = {},
): Promise<void> => {
	const { fn, ln } = splitName(order.customerName);
	const numItems = order.items.reduce((sum, i) => sum + i.quantity, 0);

	await trackServerEvent(
		{
			orderId: order.id,
			consentGiven: metaTracking?.consentGiven === true,
			event: {
				eventName: "Purchase",
				eventId: `purchase_${order.orderNumber}`,
				eventSourceUrl: metaTracking?.eventSourceUrl || reqMeta.refererUrl,
				userData: {
					email: order.email,
					phone: order.phone,
					firstName: fn,
					lastName: ln,
					city: order.districtName,
					country: "bd",
					externalId: order.phone,
					clientIpAddress: reqMeta.clientIpAddress,
					clientUserAgent: reqMeta.clientUserAgent,
					fbp: metaTracking?.fbp,
					fbc: metaTracking?.fbc,
				},
				customData: {
					currency: "BDT",
					value: order.grandTotal,
					content_type: "product",
					content_ids: order.items
						.map((i) => i.productId || i.id)
						.filter(Boolean),
					contents: order.items.map((i) => ({
						id: i.productId || i.id,
						quantity: i.quantity,
						item_price: i.unitPrice,
					})),
					num_items: numItems,
					order_id: order.orderNumber,
				},
			},
		},
		options,
	);
};

const getMetaTrackingStatus = async () => {
	const enabled = await getSiteMetaSetting();
	const recentLogs = await prisma.trackingLog.findMany({
		orderBy: [{ createdAt: "desc" }, { id: "desc" }],
		take: 20,
		select: {
			id: true,
			eventName: true,
			eventId: true,
			orderId: true,
			status: true,
			httpStatus: true,
			errorMessage: true,
			createdAt: true,
		},
	});

	return {
		configured: {
			pixelId: Boolean(config.meta.pixelId),
			accessToken: Boolean(config.meta.accessToken),
			testEventCode: Boolean(config.meta.testEventCode),
		},
		isReady: Boolean(config.meta.pixelId && config.meta.accessToken),
		enabled,
		testMode: Boolean(config.meta.testEventCode),
		environment: process.env.VERCEL_ENV || config.node_env,
		deploymentId: process.env.VERCEL_DEPLOYMENT_ID || null,
		commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
		apiVersion: config.meta.apiVersion,
		recentLogs,
	};
};

const updateMetaTrackingSettings = async (metaTrackingEnabled: boolean) => {
	await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: { metaTrackingEnabled },
		create: { id: 1, metaTrackingEnabled },
	});
	return getMetaTrackingStatus();
};

const sendMetaTestEvent = async (
	reqMeta: IRequestMetaContext,
	options: Pick<IMetaSendOptions, "fetchFn" | "timeoutMs"> = {},
): Promise<IMetaSendResult> => {
	const eventId = `test_${Date.now()}`;
	const result = await sendMetaEvent(
		{
			eventName: "ViewContent",
			eventId,
			eventSourceUrl:
				reqMeta.refererUrl || "https://mishtibag-client.vercel.app",
			userData: {
				country: "bd",
				clientIpAddress: reqMeta.clientIpAddress,
				clientUserAgent: reqMeta.clientUserAgent,
			},
			customData: {
				currency: "BDT",
				value: 399,
				content_type: "product",
				content_ids: ["test-product"],
				content_name: "Test Event — Mishtibag",
			},
		},
		options,
	);

	await recordTrackingLog({
		eventName: "TEST_ViewContent",
		eventId,
		status: result.success
			? TrackingStatus.SENT
			: result.errorCode === "NOT_CONFIGURED"
				? TrackingStatus.SKIPPED
				: TrackingStatus.FAILED,
		httpStatus: result.httpStatus ?? null,
		errorMessage: result.errorMessage ?? null,
	});

	return result;
};

const MetaLogsQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(10),
	status: z.enum(TrackingStatus).optional(),
	eventName: z.string().trim().optional(),
});

const getMetaTrackingLogs = async (rawQuery: unknown = {}) => {
	const query = parseQuery(MetaLogsQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const where = {
		...(query.status ? { status: query.status } : {}),
		...(query.eventName ? { eventName: query.eventName } : {}),
	};

	const [data, total] = await Promise.all([
		prisma.trackingLog.findMany({
			where,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: limit,
			select: {
				id: true,
				eventName: true,
				eventId: true,
				orderId: true,
				status: true,
				httpStatus: true,
				errorMessage: true,
				createdAt: true,
			},
		}),
		prisma.trackingLog.count({ where }),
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

export const TrackingServices = {
	trackServerEvent,
	trackPublicMirroredEvent,
	trackServerPurchase,
	getMetaTrackingStatus,
	getMetaTrackingLogs,
	updateMetaTrackingSettings,
	sendMetaTestEvent,
};
