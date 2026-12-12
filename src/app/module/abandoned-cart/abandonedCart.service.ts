import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import { AbandonedCartStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import {
	calculateLineOffer,
	normalizeBdPhone,
	normalizePhoneSearch,
	parseDhakaDateEnd,
	parseDhakaDateStart,
} from "../../utils/helpers";
import { parseQuery } from "../../utils/queryValidation";
import { BrandServices } from "../brand/brand.service";
import { resolveUnitPriceWithTier } from "../bulk-pricing/bulkPricing.pricing";
import type {
	IAbandonedCartItemSnapshot,
	IBulkDeleteAbandonedCartPayload,
	IUpdateAbandonedCartPayload,
	IUpsertAbandonedCartPayload,
} from "./abandonedCart.interface";
import { AbandonedCartValidation } from "./abandonedCart.validation";

export const ABANDONED_IDLE_MINUTES = 30;
export const ABANDONED_RETENTION_DAYS = 30;

let lastOpportunisticCleanupAt = 0;

export function maskLocalBdPhone(phone: string): string {
	const clean = phone.trim();
	if (clean.length < 7) return "****";
	return `${clean.slice(0, 3)}${"*".repeat(Math.max(4, clean.length - 7))}${clean.slice(-4)}`;
}

const cleanupExpiredAbandonedCarts = async (now = new Date()) => {
	const retentionCutoff = new Date(
		now.getTime() - ABANDONED_RETENTION_DAYS * 86400 * 1000,
	);
	const res = await prisma.abandonedCart.deleteMany({
		where: {
			lastActivityAt: { lt: retentionCutoff },
		},
	});
	return { deletedCount: res.count };
};

const runOpportunisticCleanup = async () => {
	const nowMs = Date.now();
	if (nowMs - lastOpportunisticCleanupAt < 60 * 60 * 1000) return;
	lastOpportunisticCleanupAt = nowMs;
	try {
		await cleanupExpiredAbandonedCarts(new Date(nowMs));
	} catch {
		// Best-effort cleanup; never break listing
	}
};

const upsertAbandonedCart = async (payload: IUpsertAbandonedCartPayload) => {
	// Empty cart removes any previous draft capture for this visitor token
	if (!payload.items || payload.items.length === 0) {
		await prisma.abandonedCart.deleteMany({
			where: { clientToken: payload.clientToken },
		});
		return { ok: true };
	}

	const merged = new Map<
		string,
		{ productId: string; variantId: string | null; quantity: number }
	>();
	for (const item of payload.items) {
		const variantId = item.variantId ?? null;
		const key = `${item.productId}:${variantId ?? "base"}`;
		const existing = merged.get(key);
		if (existing) {
			existing.quantity = Math.min(500, existing.quantity + item.quantity);
		} else {
			merged.set(key, {
				productId: item.productId,
				variantId,
				quantity: item.quantity,
			});
		}
	}

	const productIds = [...new Set([...merged.values()].map((i) => i.productId))];
	const products = await prisma.product.findMany({
		where: { id: { in: productIds }, isActive: true },
		include: {
			variants: { where: { isActive: true } },
			offers: { where: { isActive: true } },
		},
	});
	const productMap = new Map(products.map((p) => [p.id, p]));

	const siteConfig = await BrandServices.getPublishedSiteConfig().catch(
		() => null,
	);
	const offersEnabled = siteConfig?.features.offers ?? true;
	const bulkPricingEnabled = siteConfig?.features.bulkPricing ?? false;

	const priceTiers =
		bulkPricingEnabled && productIds.length > 0
			? await prisma.productPriceTier
					.findMany({
						where: { productId: { in: productIds }, isActive: true },
						orderBy: { minQty: "asc" },
					})
					.catch(() => [])
			: [];
	const tiersByProduct = new Map<string, typeof priceTiers>();
	for (const tier of priceTiers) {
		const list = tiersByProduct.get(tier.productId) ?? [];
		list.push(tier);
		tiersByProduct.set(tier.productId, list);
	}

	let subtotal = 0;
	const itemSnapshots: IAbandonedCartItemSnapshot[] = [];

	for (const item of merged.values()) {
		const product = productMap.get(item.productId);
		if (!product) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Unknown or inactive product in cart",
			);
		}

		let baseUnitPrice = product.salePrice ?? product.basePrice;
		let variantName: string | null = null;

		if (item.variantId) {
			const variant = product.variants.find((v) => v.id === item.variantId);
			if (!variant) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"Unknown or inactive product variant in cart",
				);
			}
			baseUnitPrice = variant.salePrice ?? variant.price;
			variantName = variant.nameBn;
		} else if (product.variants.length > 0) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Variant selection required for product",
			);
		}

		const tierResolved = resolveUnitPriceWithTier({
			baseUnitPrice,
			variantId: item.variantId,
			quantity: item.quantity,
			priceTiers: tiersByProduct.get(product.id) ?? [],
			enabled: bulkPricingEnabled,
		});
		const unitPrice = tierResolved.unitPrice;

		const offerRes = offersEnabled
			? calculateLineOffer(product.offers, item.variantId, item.quantity)
			: { freeQuantity: 0, offerTitle: null };
		const lineTotal = unitPrice * item.quantity;
		subtotal += lineTotal;

		itemSnapshots.push({
			productId: product.id,
			variantId: item.variantId,
			productNameBn: product.nameBn,
			productNameEn: product.nameEn,
			variantName,
			unitLabel: variantName || product.unitType,
			unitPrice,
			quantity: item.quantity,
			freeQuantity: offerRes.freeQuantity,
			lineTotal,
		});
	}

	const now = new Date();
	const normalizedPhone = normalizeBdPhone(payload.phone);

	await prisma.abandonedCart.upsert({
		where: { clientToken: payload.clientToken },
		update: {
			phone: normalizedPhone,
			name: payload.name ?? undefined,
			districtName: payload.districtName ?? undefined,
			thanaName: payload.thanaName ?? undefined,
			items: itemSnapshots as unknown as Prisma.InputJsonValue,
			subtotal,
			language: payload.language || "bn",
			utmSource: payload.utmSource ?? undefined,
			status: AbandonedCartStatus.ACTIVE,
			lastActivityAt: now,
		},
		create: {
			clientToken: payload.clientToken,
			phone: normalizedPhone,
			name: payload.name ?? null,
			districtName: payload.districtName ?? null,
			thanaName: payload.thanaName ?? null,
			items: itemSnapshots as unknown as Prisma.InputJsonValue,
			subtotal,
			language: payload.language || "bn",
			utmSource: payload.utmSource ?? null,
			status: AbandonedCartStatus.ACTIVE,
			lastActivityAt: now,
		},
	});

	return { ok: true };
};

const markRecoveredForOrder = async (params: {
	orderId: string;
	phone: string;
	clientToken?: string | null;
}) => {
	try {
		const normalizedPhone = normalizeBdPhone(params.phone);
		const orConditions: Prisma.AbandonedCartWhereInput[] = [
			{ phone: normalizedPhone },
		];
		if (params.clientToken?.trim()) {
			orConditions.push({ clientToken: params.clientToken.trim() });
		}

		await prisma.abandonedCart.updateMany({
			where: {
				status: {
					in: [AbandonedCartStatus.ACTIVE, AbandonedCartStatus.CONTACTED],
				},
				OR: orConditions,
			},
			data: {
				status: AbandonedCartStatus.RECOVERED,
				recoveredOrderId: params.orderId,
			},
		});
	} catch {
		// Never break order creation on abandoned-cart recovery failure
	}
};

function buildAbandonedFilterConditions(params: {
	search?: string;
	status?: AbandonedCartStatus;
	dateFrom?: string;
	dateTo?: string;
	minTotal?: number;
	includeInProgress?: boolean;
	now?: Date;
}): Prisma.AbandonedCartWhereInput {
	const now = params.now ?? new Date();
	const idleCutoff = new Date(
		now.getTime() - ABANDONED_IDLE_MINUTES * 60 * 1000,
	);
	const andConditions: Prisma.AbandonedCartWhereInput[] = [];

	if (params.status) {
		andConditions.push({ status: params.status });
		if (
			params.status === AbandonedCartStatus.ACTIVE &&
			!params.includeInProgress
		) {
			andConditions.push({ lastActivityAt: { lte: idleCutoff } });
		}
	} else if (!params.includeInProgress) {
		andConditions.push({
			OR: [
				{ status: { not: AbandonedCartStatus.ACTIVE } },
				{
					status: AbandonedCartStatus.ACTIVE,
					lastActivityAt: { lte: idleCutoff },
				},
			],
		});
	}

	if (params.search) {
		const normalizedPhone = normalizePhoneSearch(params.search);
		andConditions.push({
			OR: [
				{ name: { contains: params.search, mode: "insensitive" } },
				{ phone: { contains: params.search, mode: "insensitive" } },
				...(normalizedPhone
					? [
							{
								phone: {
									contains: normalizedPhone,
									mode: "insensitive" as const,
								},
							},
						]
					: []),
			],
		});
	}

	if (params.dateFrom || params.dateTo) {
		const gte = params.dateFrom ? parseDhakaDateStart(params.dateFrom) : null;
		const lte = params.dateTo ? parseDhakaDateEnd(params.dateTo) : null;
		if (gte || lte) {
			andConditions.push({
				lastActivityAt: {
					...(gte ? { gte } : {}),
					...(lte ? { lte } : {}),
				},
			});
		}
	}

	if (typeof params.minTotal === "number" && params.minTotal > 0) {
		andConditions.push({ subtotal: { gte: params.minTotal } });
	}

	return andConditions.length > 0 ? { AND: andConditions } : {};
}

const getAbandonedCartSummary = async (now = new Date()) => {
	const idleCutoff = new Date(
		now.getTime() - ABANDONED_IDLE_MINUTES * 60 * 1000,
	);
	const sevenDaysAgo = new Date(now.getTime() - 7 * 86400 * 1000);

	const [abandoned7d, totalActiveAbandoned, contactedCount, recoveredAgg] =
		await Promise.all([
			prisma.abandonedCart.count({
				where: {
					lastActivityAt: { gte: sevenDaysAgo, lte: idleCutoff },
					status: {
						in: [AbandonedCartStatus.ACTIVE, AbandonedCartStatus.CONTACTED],
					},
				},
			}),
			prisma.abandonedCart.count({
				where: {
					status: AbandonedCartStatus.ACTIVE,
					lastActivityAt: { lte: idleCutoff },
				},
			}),
			prisma.abandonedCart.count({
				where: { status: AbandonedCartStatus.CONTACTED },
			}),
			prisma.abandonedCart.aggregate({
				where: { status: AbandonedCartStatus.RECOVERED },
				_count: { id: true },
				_sum: { subtotal: true },
			}),
		]);

	return {
		abandoned7d,
		activeCount: totalActiveAbandoned,
		contactedCount,
		recoveredCount: recoveredAgg._count.id,
		recoveredRevenue: recoveredAgg._sum.subtotal ?? 0,
		idleMinutesThreshold: ABANDONED_IDLE_MINUTES,
	};
};

const getAbandonedCartsAdmin = async (rawQuery: unknown = {}) => {
	await runOpportunisticCleanup();

	const query = parseQuery(
		AbandonedCartValidation.AbandonedCartQueryZodSchema,
		rawQuery,
	);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const where = buildAbandonedFilterConditions({
		search: query.search,
		status: query.status,
		dateFrom: query.dateFrom,
		dateTo: query.dateTo,
		minTotal: query.minTotal,
		includeInProgress: query.includeInProgress,
	});

	const [rows, total, summary] = await Promise.all([
		prisma.abandonedCart.findMany({
			where,
			orderBy: [{ [query.sortBy]: query.sortOrder }, { id: "asc" }],
			skip,
			take: limit,
		}),
		prisma.abandonedCart.count({ where }),
		getAbandonedCartSummary(),
	]);

	const data = rows.map((row) => ({
		...row,
		maskedPhone: maskLocalBdPhone(row.phone),
	}));

	return {
		data,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
		summary,
	};
};

const getAbandonedCartByIdAdmin = async (id: string) => {
	const cart = await prisma.abandonedCart.findUnique({ where: { id } });
	if (!cart) {
		throw new AppError(httpStatus.NOT_FOUND, "Abandoned cart not found");
	}
	return {
		...cart,
		maskedPhone: maskLocalBdPhone(cart.phone),
	};
};

const updateAbandonedCartAdmin = async (
	id: string,
	payload: IUpdateAbandonedCartPayload,
) => {
	const existing = await prisma.abandonedCart.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Abandoned cart not found");
	}

	const data: Prisma.AbandonedCartUpdateInput = {};
	if (payload.status !== undefined) {
		data.status = payload.status;
		if (payload.status === AbandonedCartStatus.CONTACTED) {
			data.contactedAt = existing.contactedAt ?? new Date();
		}
	}
	if (payload.adminNote !== undefined) {
		data.adminNote = payload.adminNote;
	}

	const updated = await prisma.abandonedCart.update({
		where: { id },
		data,
	});

	return {
		...updated,
		maskedPhone: maskLocalBdPhone(updated.phone),
	};
};

const deleteAbandonedCartAdmin = async (id: string) => {
	const existing = await prisma.abandonedCart.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Abandoned cart not found");
	}
	await prisma.abandonedCart.delete({ where: { id } });
	return { deletedId: id };
};

const bulkDeleteAbandonedCartsAdmin = async (
	payload: IBulkDeleteAbandonedCartPayload,
) => {
	if (payload.mode === "expired") {
		const res = await prisma.abandonedCart.deleteMany({
			where: { status: AbandonedCartStatus.EXPIRED },
		});
		const retentionRes = await cleanupExpiredAbandonedCarts();
		return { deletedCount: res.count + retentionRes.deletedCount };
	}

	const where = buildAbandonedFilterConditions({
		search: payload.search,
		status: payload.status,
		dateFrom: payload.dateFrom,
		dateTo: payload.dateTo,
		minTotal: payload.minTotal,
		includeInProgress: false,
	});
	const res = await prisma.abandonedCart.deleteMany({ where });
	return { deletedCount: res.count };
};

export const AbandonedCartServices = {
	upsertAbandonedCart,
	markRecoveredForOrder,
	cleanupExpiredAbandonedCarts,
	getAbandonedCartSummary,
	getAbandonedCartsAdmin,
	getAbandonedCartByIdAdmin,
	updateAbandonedCartAdmin,
	deleteAbandonedCartAdmin,
	bulkDeleteAbandonedCartsAdmin,
};
