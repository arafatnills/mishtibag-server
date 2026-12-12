import type { Response } from "express";
import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import {
	AvailabilityStatus,
	NotificationStatus,
	NotifyRequestStatus,
} from "../../../generated/prisma/enums";
import config from "../../config";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import {
	normalizePhoneSearch,
	parseDhakaDateEnd,
	parseDhakaDateStart,
} from "../../utils/helpers";
import { parseQuery } from "../../utils/queryValidation";
import { BrandServices } from "../brand/brand.service";
import { sendWhatsAppStockNotify } from "../notification/whatsapp.service";
import { computeEffectiveAvailabilityStatus } from "../product/product.availability";
import { formatCsvRow } from "../report/report.service";
import type {
	IAdminNotifyQuery,
	IAdminNotifySummaryQuery,
	ICreateNotifyRequestPayload,
	INotifyProductCustomersPayload,
	IUpdateNotifySettingsPayload,
} from "./notifyRequest.interface";
import {
	AdminNotifyListQueryZodSchema,
	AdminNotifySummaryQueryZodSchema,
} from "./notifyRequest.validation";

export const DEFAULT_NOTIFY_TEMPLATE_BN =
	'আসসালামু আলাইকুম! মিষ্টিবাগের "{productName}" এখন পাওয়া যাচ্ছে। অর্ডার করতে ভিজিট করুন: {productUrl}';
export const DEFAULT_NOTIFY_TEMPLATE_EN =
	'Assalamu Alaikum! "{productName}" is now back in stock at Mishtibag. Order here: {productUrl}';

function sanitizeFreeText(
	raw: string | null | undefined,
	maxLen = 80,
): string | null {
	if (!raw) return null;
	const cleaned = raw
		.replace(/[<>]/g, "")
		.replace(/[\r\n\t]+/g, " ")
		.replace(/\s{2,}/g, " ")
		.trim();
	if (!cleaned) return null;
	return cleaned.slice(0, maxLen);
}

export function renderNotifyTemplate(
	template: string,
	vars: {
		productName: string;
		productUrl: string;
		shopName: string;
		customerName?: string | null;
	},
): string {
	return template
		.replace(/\{productName\}/g, vars.productName)
		.replace(/\{productUrl\}/g, vars.productUrl)
		.replace(/\{shopName\}/g, vars.shopName)
		.replace(/\{customerName\}/g, vars.customerName || "গ্রাহক");
}

export function buildWhatsAppClickToChatUrl(
	bdPhone: string,
	message: string,
): string {
	const digits = bdPhone.replace(/[^\d]/g, "");
	const intl = digits.startsWith("01") ? `88${digits}` : digits;
	return `https://wa.me/${intl}?text=${encodeURIComponent(message)}`;
}

async function getNotifySettingsRow() {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
		select: {
			notifyAllowOutOfStock: true,
			notifyTemplateBn: true,
			notifyTemplateEn: true,
		},
	});
}

function getClientOrigin(): string {
	const raw = (
		config.primary_client_url || "https://mishtibag-client.vercel.app"
	)
		.trim()
		.replace(/\/+$/, "");
	return raw.startsWith("http") ? raw : `https://${raw}`;
}

const createPublicNotifyRequest = async (
	payload: ICreateNotifyRequestPayload,
) => {
	const now = new Date();
	const product = await prisma.product.findUnique({
		where: { id: payload.productId },
		include: {
			variants: { where: { isActive: true } },
		},
	});

	if (!product || !product.isActive) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			"পণ্যটি পাওয়া যায়নি",
			"",
			"PRODUCT_NOT_FOUND",
		);
	}

	let selectedVariant: (typeof product.variants)[number] | null = null;
	if (payload.variantId) {
		selectedVariant =
			product.variants.find((v) => v.id === payload.variantId) ?? null;
		if (!selectedVariant) {
			throw new AppError(
				httpStatus.NOT_FOUND,
				"নির্বাচিত ভ্যারিয়েন্ট পাওয়া যায়নি",
				"",
				"VARIANT_NOT_FOUND",
			);
		}
	}

	const settings = await getNotifySettingsRow();
	const effectiveStatus = computeEffectiveAvailabilityStatus(product, now);

	const targetStock = selectedVariant ? selectedVariant.stock : product.stock;

	const isComingOrSeasonal =
		effectiveStatus === AvailabilityStatus.COMING_SOON ||
		effectiveStatus === AvailabilityStatus.OUT_OF_SEASON;

	const isOutOfStockAllowed =
		settings.notifyAllowOutOfStock &&
		effectiveStatus === AvailabilityStatus.AVAILABLE &&
		targetStock <= 0;

	if (!isComingOrSeasonal && !isOutOfStockAllowed) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"এই পণ্যটি এখন সরাসরি অর্ডার করা যাচ্ছে অথবা রিমাইন্ডারের জন্য প্রযোজ্য নয়",
			"",
			"PRODUCT_NOT_ELIGIBLE_FOR_NOTIFY",
		);
	}

	const safeName = sanitizeFreeText(payload.name, 80);
	const normalizedVariantId = selectedVariant?.id ?? null;

	// Check existing row explicitly (PostgreSQL treats NULL variantId values as distinct in composite UNIQUE indexes)
	const existing = await prisma.stockNotifyRequest.findFirst({
		where: {
			productId: product.id,
			variantId: normalizedVariantId,
			phone: payload.phone,
		},
	});

	if (existing) {
		const alreadyPending = existing.status === NotifyRequestStatus.PENDING;
		const updated = await prisma.stockNotifyRequest.update({
			where: { id: existing.id },
			data: {
				name: safeName ?? existing.name,
				channel: payload.channel ?? existing.channel,
				language: payload.language ?? existing.language,
				status: NotifyRequestStatus.PENDING,
				notifiedAt: null,
			},
			select: {
				id: true,
				productId: true,
				variantId: true,
				channel: true,
				language: true,
				status: true,
				createdAt: true,
			},
		});

		return {
			alreadySubscribed: alreadyPending,
			request: updated,
		};
	}

	try {
		const created = await prisma.stockNotifyRequest.create({
			data: {
				productId: product.id,
				variantId: normalizedVariantId,
				phone: payload.phone,
				name: safeName,
				channel: payload.channel ?? "WHATSAPP",
				language: payload.language ?? "bn",
				status: NotifyRequestStatus.PENDING,
			},
			select: {
				id: true,
				productId: true,
				variantId: true,
				channel: true,
				language: true,
				status: true,
				createdAt: true,
			},
		});
		return {
			alreadySubscribed: false,
			request: created,
		};
	} catch (err: unknown) {
		if (
			typeof err === "object" &&
			err !== null &&
			"code" in err &&
			err.code === "P2002"
		) {
			const fallbackExisting = await prisma.stockNotifyRequest.findFirst({
				where: {
					productId: product.id,
					variantId: normalizedVariantId,
					phone: payload.phone,
				},
				select: {
					id: true,
					productId: true,
					variantId: true,
					channel: true,
					language: true,
					status: true,
					createdAt: true,
				},
			});
			if (fallbackExisting) {
				return {
					alreadySubscribed: true,
					request: fallbackExisting,
				};
			}
		}
		throw err;
	}
};

function buildAdminListWhere(
	query: ReturnType<typeof parseQuery<typeof AdminNotifyListQueryZodSchema>>,
): Prisma.StockNotifyRequestWhereInput {
	const andConditions: Prisma.StockNotifyRequestWhereInput[] = [];

	if (query.productId) {
		andConditions.push({ productId: query.productId });
	}
	if (query.status) {
		andConditions.push({ status: query.status });
	}
	if (query.channel) {
		andConditions.push({ channel: query.channel });
	}
	if (query.dateFrom || query.dateTo) {
		const createdAt: Prisma.DateTimeFilter = {};
		if (query.dateFrom) {
			const d = parseDhakaDateStart(query.dateFrom);
			if (d) createdAt.gte = d;
		}
		if (query.dateTo) {
			const d = parseDhakaDateEnd(query.dateTo);
			if (d) createdAt.lte = d;
		}
		andConditions.push({ createdAt });
	}
	if (query.search) {
		const normPhone = normalizePhoneSearch(query.search);
		const orConds: Prisma.StockNotifyRequestWhereInput[] = [
			{ name: { contains: query.search, mode: "insensitive" } },
			{ product: { nameBn: { contains: query.search, mode: "insensitive" } } },
			{ product: { nameEn: { contains: query.search, mode: "insensitive" } } },
		];
		if (normPhone) {
			orConds.push({ phone: { contains: normPhone } });
		}
		andConditions.push({ OR: orConds });
	}

	return andConditions.length > 0 ? { AND: andConditions } : {};
}

const getNotifyRequestsAdmin = async (rawQuery: IAdminNotifyQuery) => {
	const query = parseQuery(AdminNotifyListQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const where = buildAdminListWhere(query);

	const [rows, total, settings, brand] = await Promise.all([
		prisma.stockNotifyRequest.findMany({
			where,
			include: {
				product: {
					select: {
						id: true,
						slug: true,
						nameBn: true,
						nameEn: true,
						availabilityStatus: true,
						seasonEndsAt: true,
						stock: true,
						isActive: true,
					},
				},
				variant: {
					select: {
						id: true,
						nameBn: true,
						nameEn: true,
					},
				},
			},
			orderBy: [{ createdAt: "desc" }, { id: "asc" }],
			skip,
			take: limit,
		}),
		prisma.stockNotifyRequest.count({ where }),
		getNotifySettingsRow(),
		BrandServices.getPublishedSiteConfig().catch(() => null),
	]);

	const origin = getClientOrigin();
	const now = new Date();
	const shopBn = brand?.shopName || "মিষ্টিবাগ";
	const shopEn = brand?.shopNameEn || "Mishtibag";

	const data = rows.map((row) => {
		const lang = row.language === "en" ? "en" : "bn";
		const productName = lang === "en" ? row.product.nameEn : row.product.nameBn;
		const productUrl = `${origin}/products/${encodeURIComponent(row.product.slug)}/`;
		const tpl =
			lang === "en"
				? settings.notifyTemplateEn || DEFAULT_NOTIFY_TEMPLATE_EN
				: settings.notifyTemplateBn || DEFAULT_NOTIFY_TEMPLATE_BN;
		const message = renderNotifyTemplate(tpl, {
			productName,
			productUrl,
			shopName: lang === "en" ? shopEn : shopBn,
			customerName: row.name,
		});

		return {
			...row,
			effectiveAvailabilityStatus: computeEffectiveAvailabilityStatus(
				row.product,
				now,
			),
			whatsappClickToChat: buildWhatsAppClickToChatUrl(row.phone, message),
		};
	});

	return {
		data,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / limit)),
		},
	};
};

const getNotifyDemandSummaryAdmin = async (
	rawQuery: IAdminNotifySummaryQuery,
) => {
	const query = parseQuery(AdminNotifySummaryQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;
	const now = new Date();

	const productWhere: Prisma.ProductWhereInput = {
		notifyRequests:
			query.status === "PENDING"
				? { some: { status: NotifyRequestStatus.PENDING } }
				: { some: {} },
		...(query.search
			? {
					OR: [
						{ nameBn: { contains: query.search, mode: "insensitive" } },
						{ nameEn: { contains: query.search, mode: "insensitive" } },
						{ slug: { contains: query.search, mode: "insensitive" } },
					],
				}
			: {}),
	};

	const [products, grouped, total] = await Promise.all([
		prisma.product.findMany({
			where: productWhere,
			select: {
				id: true,
				slug: true,
				nameBn: true,
				nameEn: true,
				stock: true,
				availabilityStatus: true,
				seasonEndsAt: true,
				isActive: true,
				images: {
					orderBy: { sortOrder: "asc" },
					take: 1,
					select: { url: true },
				},
			},
		}),
		prisma.stockNotifyRequest.groupBy({
			by: ["productId", "status"],
			_count: { _all: true },
			_max: { createdAt: true },
		}),
		prisma.product.count({ where: productWhere }),
	]);

	const statsMap = new Map<
		string,
		{
			pendingCount: number;
			notifiedCount: number;
			cancelledCount: number;
			lastRequestAt: Date | null;
		}
	>();

	for (const g of grouped) {
		const cur = statsMap.get(g.productId) ?? {
			pendingCount: 0,
			notifiedCount: 0,
			cancelledCount: 0,
			lastRequestAt: null,
		};
		if (g.status === NotifyRequestStatus.PENDING) {
			cur.pendingCount += g._count._all;
		} else if (g.status === NotifyRequestStatus.NOTIFIED) {
			cur.notifiedCount += g._count._all;
		} else if (g.status === NotifyRequestStatus.CANCELLED) {
			cur.cancelledCount += g._count._all;
		}
		if (
			g._max.createdAt &&
			(!cur.lastRequestAt || g._max.createdAt > cur.lastRequestAt)
		) {
			cur.lastRequestAt = g._max.createdAt;
		}
		statsMap.set(g.productId, cur);
	}

	const summaryRows = products
		.map((p) => {
			const st = statsMap.get(p.id) ?? {
				pendingCount: 0,
				notifiedCount: 0,
				cancelledCount: 0,
				lastRequestAt: null,
			};
			return {
				productId: p.id,
				slug: p.slug,
				nameBn: p.nameBn,
				nameEn: p.nameEn,
				stock: p.stock,
				isActive: p.isActive,
				imageUrl: p.images[0]?.url ?? null,
				availabilityStatus: p.availabilityStatus,
				effectiveAvailabilityStatus: computeEffectiveAvailabilityStatus(p, now),
				pendingCount: st.pendingCount,
				notifiedCount: st.notifiedCount,
				cancelledCount: st.cancelledCount,
				lastRequestAt: st.lastRequestAt,
			};
		})
		.sort((a, b) => {
			if (b.pendingCount !== a.pendingCount) {
				return b.pendingCount - a.pendingCount;
			}
			const ta = a.lastRequestAt ? a.lastRequestAt.getTime() : 0;
			const tb = b.lastRequestAt ? b.lastRequestAt.getTime() : 0;
			return tb - ta;
		});

	const paged = summaryRows.slice(skip, skip + limit);

	return {
		data: paged,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / limit)),
		},
	};
};

const notifyProductSubscribersAdmin = async (
	productId: string,
	payload: INotifyProductCustomersPayload,
) => {
	const product = await prisma.product.findUnique({
		where: { id: productId },
		select: {
			id: true,
			slug: true,
			nameBn: true,
			nameEn: true,
		},
	});
	if (!product) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}

	const [pendingRequests, settings, brand] = await Promise.all([
		prisma.stockNotifyRequest.findMany({
			where: {
				productId,
				status: NotifyRequestStatus.PENDING,
				...(payload.variantId ? { variantId: payload.variantId } : {}),
			},
			include: {
				variant: { select: { nameBn: true, nameEn: true } },
			},
			orderBy: { createdAt: "asc" },
		}),
		getNotifySettingsRow(),
		BrandServices.getPublishedSiteConfig().catch(() => null),
	]);

	if (pendingRequests.length === 0) {
		return {
			productId,
			notifiedCount: 0,
			whatsappConfigured: Boolean(
				config.whatsapp.accessToken && config.whatsapp.phoneNumberId,
			),
			whatsappSent: 0,
			whatsappFailed: 0,
			whatsappSkipped: 0,
			links: [],
		};
	}

	const origin = getClientOrigin();
	const productUrl = `${origin}/products/${encodeURIComponent(product.slug)}/`;
	const shopBn = brand?.shopName || "মিষ্টিবাগ";
	const shopEn = brand?.shopNameEn || "Mishtibag";

	const prepared = pendingRequests.map((reqRow) => {
		const lang = reqRow.language === "en" ? "en" : "bn";
		const variantSuffix = reqRow.variant
			? ` (${lang === "en" ? reqRow.variant.nameEn || reqRow.variant.nameBn : reqRow.variant.nameBn})`
			: "";
		const productName = `${lang === "en" ? product.nameEn : product.nameBn}${variantSuffix}`;
		const tpl =
			lang === "en"
				? settings.notifyTemplateEn || DEFAULT_NOTIFY_TEMPLATE_EN
				: settings.notifyTemplateBn || DEFAULT_NOTIFY_TEMPLATE_BN;

		const message = renderNotifyTemplate(tpl, {
			productName,
			productUrl,
			shopName: lang === "en" ? shopEn : shopBn,
			customerName: reqRow.name,
		});

		return {
			id: reqRow.id,
			phone: reqRow.phone,
			name: reqRow.name,
			channel: reqRow.channel,
			language: lang,
			productName,
			message,
			whatsappClickToChat: buildWhatsAppClickToChatUrl(reqRow.phone, message),
		};
	});

	let whatsappSent = 0;
	let whatsappFailed = 0;
	let whatsappSkipped = 0;
	const hasWhatsAppCreds = Boolean(
		config.whatsapp.accessToken && config.whatsapp.phoneNumberId,
	);

	if (payload.sendWhatsapp !== false) {
		const whatsappTargets = prepared.filter((p) => p.channel === "WHATSAPP");
		const settled = await Promise.allSettled(
			whatsappTargets.map((item) =>
				sendWhatsAppStockNotify({
					recipientPhone: item.phone,
					messageText: item.message,
					productName: item.productName,
					productUrl,
					language: item.language,
				}),
			),
		);

		const logRows: Prisma.NotificationLogCreateManyInput[] = [];
		for (const res of settled) {
			if (res.status === "fulfilled") {
				const r = res.value;
				if (r.skipped) {
					whatsappSkipped += 1;
					logRows.push({
						type: "STOCK_NOTIFY",
						channel: "WHATSAPP",
						status: NotificationStatus.SKIPPED,
						errorCode: r.errorCode,
						errorMessage: r.errorMessage,
					});
				} else if (r.success) {
					whatsappSent += 1;
					logRows.push({
						type: "STOCK_NOTIFY",
						channel: "WHATSAPP",
						status: NotificationStatus.SENT,
						providerMessageId: r.messageId,
					});
				} else {
					whatsappFailed += 1;
					logRows.push({
						type: "STOCK_NOTIFY",
						channel: "WHATSAPP",
						status: NotificationStatus.FAILED,
						errorCode: r.errorCode,
						errorMessage: r.errorMessage,
					});
				}
			} else {
				whatsappFailed += 1;
				logRows.push({
					type: "STOCK_NOTIFY",
					channel: "WHATSAPP",
					status: NotificationStatus.FAILED,
					errorCode: "UNEXPECTED_ERROR",
					errorMessage: "Failed sending WhatsApp stock notify",
				});
			}
		}

		if (logRows.length > 0) {
			await prisma.notificationLog
				.createMany({ data: logRows })
				.catch(() => {});
		}
	}

	const now = new Date();
	await prisma.stockNotifyRequest.updateMany({
		where: {
			id: { in: pendingRequests.map((r) => r.id) },
			status: NotifyRequestStatus.PENDING,
		},
		data: {
			status: NotifyRequestStatus.NOTIFIED,
			notifiedAt: now,
		},
	});

	return {
		productId,
		notifiedCount: pendingRequests.length,
		whatsappConfigured: hasWhatsAppCreds,
		whatsappSent,
		whatsappFailed,
		whatsappSkipped,
		links: prepared.map((item) => ({
			id: item.id,
			name: item.name,
			phone: item.phone,
			channel: item.channel,
			language: item.language,
			message: item.message,
			whatsappClickToChat: item.whatsappClickToChat,
		})),
	};
};

const updateNotifyRequestStatusAdmin = async (
	id: string,
	status: NotifyRequestStatus,
) => {
	const existing = await prisma.stockNotifyRequest.findUnique({
		where: { id },
	});
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Notify request not found");
	}

	return prisma.stockNotifyRequest.update({
		where: { id },
		data: {
			status,
			notifiedAt:
				status === NotifyRequestStatus.NOTIFIED
					? (existing.notifiedAt ?? new Date())
					: null,
		},
	});
};

const deleteNotifyRequestAdmin = async (id: string) => {
	const existing = await prisma.stockNotifyRequest.findUnique({
		where: { id },
	});
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Notify request not found");
	}
	await prisma.stockNotifyRequest.delete({ where: { id } });
	return null;
};

const getNotifySettingsAdmin = async () => {
	return getNotifySettingsRow();
};

const updateNotifySettingsAdmin = async (
	payload: IUpdateNotifySettingsPayload,
) => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {
			...(payload.notifyAllowOutOfStock !== undefined && {
				notifyAllowOutOfStock: payload.notifyAllowOutOfStock,
			}),
			...(payload.notifyTemplateBn !== undefined && {
				notifyTemplateBn: payload.notifyTemplateBn,
			}),
			...(payload.notifyTemplateEn !== undefined && {
				notifyTemplateEn: payload.notifyTemplateEn,
			}),
		},
		create: {
			id: 1,
			notifyAllowOutOfStock: payload.notifyAllowOutOfStock ?? false,
			notifyTemplateBn: payload.notifyTemplateBn ?? DEFAULT_NOTIFY_TEMPLATE_BN,
			notifyTemplateEn: payload.notifyTemplateEn ?? DEFAULT_NOTIFY_TEMPLATE_EN,
		},
		select: {
			notifyAllowOutOfStock: true,
			notifyTemplateBn: true,
			notifyTemplateEn: true,
		},
	});
};

const exportNotifyRequestsCsvAdmin = async (
	rawQuery: IAdminNotifyQuery,
	adminId: string,
	res: Response,
) => {
	const parsed = parseQuery(AdminNotifyListQueryZodSchema, {
		...rawQuery,
		page: 1,
		limit: 100,
	});
	const where = buildAdminListWhere(parsed);

	const rows = await prisma.stockNotifyRequest.findMany({
		where,
		include: {
			product: { select: { nameBn: true, nameEn: true, slug: true } },
			variant: { select: { nameBn: true } },
		},
		orderBy: { createdAt: "desc" },
		take: 5000,
	});

	res.setHeader("Content-Type", "text/csv; charset=utf-8");
	res.setHeader(
		"Content-Disposition",
		'attachment; filename="mishtibag-notify-requests.csv"',
	);
	res.setHeader("Cache-Control", "no-store");

	const chunks: string[] = ["\uFEFF"];
	chunks.push(
		formatCsvRow([
			"ID",
			"Product (Bn)",
			"Product (En)",
			"Variant",
			"Phone",
			"Name",
			"Channel",
			"Language",
			"Status",
			"Requested At (Dhaka)",
			"Notified At (Dhaka)",
		]),
	);

	const fmtDate = (d: Date | null) =>
		d
			? new Intl.DateTimeFormat("sv-SE", {
					timeZone: "Asia/Dhaka",
					dateStyle: "short",
					timeStyle: "medium",
				}).format(d)
			: "";

	for (const r of rows) {
		chunks.push(
			formatCsvRow([
				r.id,
				r.product.nameBn,
				r.product.nameEn,
				r.variant?.nameBn ?? "",
				r.phone,
				r.name ?? "",
				r.channel,
				r.language,
				r.status,
				fmtDate(r.createdAt),
				fmtDate(r.notifiedAt),
			]),
		);
	}

	await prisma.exportLog
		.create({
			data: {
				adminId,
				exportType: "notify_requests",
				dateFrom: parsed.dateFrom || "all",
				dateTo: parsed.dateTo || "all",
				rowCount: rows.length,
			},
		})
		.catch(() => {});

	res.status(httpStatus.OK).send(chunks.join(""));
};

export const NotifyRequestServices = {
	createPublicNotifyRequest,
	getNotifyRequestsAdmin,
	getNotifyDemandSummaryAdmin,
	notifyProductSubscribersAdmin,
	updateNotifyRequestStatusAdmin,
	deleteNotifyRequestAdmin,
	getNotifySettingsAdmin,
	updateNotifySettingsAdmin,
	exportNotifyRequestsCsvAdmin,
};
