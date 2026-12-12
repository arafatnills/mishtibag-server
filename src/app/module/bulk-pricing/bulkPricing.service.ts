import httpStatus from "http-status";
import z from "zod";
import type { Prisma } from "../../../generated/prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import {
	calculateLineOffer,
	calculateOfferProgress,
} from "../../utils/helpers";
import { parseQuery } from "../../utils/queryValidation";
import { BrandServices } from "../brand/brand.service";
import { resolveUnitPriceWithTier } from "./bulkPricing.pricing";
import { AdminBulkTierListQueryZodSchema } from "./bulkPricing.validation";

const UuidCheck = z.string().uuid();

const getPublicTiersByProduct = async (productId: string) => {
	if (!UuidCheck.safeParse(productId).success) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid productId");
	}
	return prisma.productPriceTier.findMany({
		where: { productId, isActive: true },
		orderBy: [{ variantId: "asc" }, { minQty: "asc" }],
	});
};

const validateCartWithTiers = async (
	rawItems: Array<{
		productId: string;
		variantId?: string | null;
		quantity: number;
	}>,
) => {
	if (!rawItems || rawItems.length === 0) {
		return {
			items: [],
			subtotal: 0,
			totalBaseSubtotal: 0,
			totalBulkSavings: 0,
		};
	}

	const siteConfig = await BrandServices.getPublishedSiteConfig();
	const bulkEnabled = siteConfig.features.bulkPricing;
	const offersEnabled = siteConfig.features.offers;

	const merged = new Map<
		string,
		{ productId: string; variantId: string | null; quantity: number }
	>();
	for (const item of rawItems) {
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
	const [products, tiers] = await Promise.all([
		prisma.product.findMany({
			where: { id: { in: productIds }, isActive: true },
			include: {
				variants: { where: { isActive: true } },
				offers: { where: { isActive: true } },
			},
		}),
		bulkEnabled
			? prisma.productPriceTier.findMany({
					where: { productId: { in: productIds }, isActive: true },
					orderBy: { minQty: "asc" },
				})
			: Promise.resolve([]),
	]);

	const productMap = new Map(products.map((p) => [p.id, p]));
	const tiersByProduct = new Map<string, typeof tiers>();
	for (const t of tiers) {
		const list = tiersByProduct.get(t.productId) ?? [];
		list.push(t);
		tiersByProduct.set(t.productId, list);
	}

	let subtotal = 0;
	let totalBaseSubtotal = 0;
	const lines = [];

	for (const item of merged.values()) {
		const product = productMap.get(item.productId);
		if (!product) continue;

		let baseUnitPrice = product.salePrice ?? product.basePrice;
		if (item.variantId) {
			const variant = product.variants.find((v) => v.id === item.variantId);
			if (!variant) continue;
			baseUnitPrice = variant.salePrice ?? variant.price;
		}

		const tierResult = resolveUnitPriceWithTier({
			baseUnitPrice,
			variantId: item.variantId,
			quantity: item.quantity,
			priceTiers: tiersByProduct.get(product.id) ?? [],
			enabled: bulkEnabled,
		});

		const offerRes = offersEnabled
			? calculateLineOffer(product.offers, item.variantId, item.quantity)
			: { freeQuantity: 0, offerTitle: null };

		const offerProgress = offersEnabled
			? calculateOfferProgress(product.offers, item.variantId, item.quantity)
			: null;

		const lineTotal = tierResult.unitPrice * item.quantity;
		const baseLineTotal = tierResult.baseUnitPrice * item.quantity;
		subtotal += lineTotal;
		totalBaseSubtotal += baseLineTotal;

		lines.push({
			productId: item.productId,
			variantId: item.variantId,
			quantity: item.quantity,
			baseUnitPrice: tierResult.baseUnitPrice,
			unitPrice: tierResult.unitPrice,
			appliedTierMinQty: tierResult.appliedTierMinQty,
			appliedTierLabel: tierResult.appliedTierLabel,
			nextTier: tierResult.nextTier,
			freeQuantity: offerRes.freeQuantity,
			offerTitle: offerRes.offerTitle,
			offerProgress,
			lineTotal,
			savings: Math.max(0, baseLineTotal - lineTotal),
		});
	}

	return {
		items: lines,
		subtotal,
		totalBaseSubtotal,
		totalBulkSavings: Math.max(0, totalBaseSubtotal - subtotal),
	};
};

const getAdminTiers = async (rawQuery: Record<string, unknown>) => {
	const query = parseQuery(AdminBulkTierListQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const where: Prisma.ProductPriceTierWhereInput = {};
	if (query.productId) where.productId = query.productId;
	if (query.isActive === "true") where.isActive = true;
	if (query.isActive === "false") where.isActive = false;
	if (query.search) {
		where.OR = [
			{ product: { nameBn: { contains: query.search, mode: "insensitive" } } },
			{ product: { nameEn: { contains: query.search, mode: "insensitive" } } },
			{ labelBn: { contains: query.search, mode: "insensitive" } },
			{ labelEn: { contains: query.search, mode: "insensitive" } },
		];
	}

	const [items, total] = await Promise.all([
		prisma.productPriceTier.findMany({
			where,
			include: {
				product: {
					select: {
						id: true,
						nameBn: true,
						nameEn: true,
						slug: true,
						basePrice: true,
						salePrice: true,
					},
				},
				variant: {
					select: {
						id: true,
						nameBn: true,
						nameEn: true,
						price: true,
						salePrice: true,
					},
				},
			},
			orderBy: [{ productId: "asc" }, { variantId: "asc" }, { minQty: "asc" }],
			skip,
			take: limit,
		}),
		prisma.productPriceTier.count({ where }),
	]);

	return {
		items,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

const createTier = async (payload: {
	productId: string;
	variantId?: string | null;
	minQty: number;
	unitPrice: number;
	labelBn?: string | null;
	labelEn?: string | null;
	isActive?: boolean;
}) => {
	const product = await prisma.product.findUnique({
		where: { id: payload.productId },
		include: { variants: { where: { id: payload.variantId ?? undefined } } },
	});
	if (!product) {
		throw new AppError(httpStatus.NOT_FOUND, "পণ্যটি পাওয়া যায়নি");
	}

	const variantId = payload.variantId ?? null;
	if (variantId) {
		const variant = product.variants.find((v) => v.id === variantId);
		if (!variant) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"নির্বাচিত ধরন/ভ্যারিয়েন্টটি এই পণ্যের নয়",
			);
		}
	}

	const existing = await prisma.productPriceTier.findFirst({
		where: {
			productId: payload.productId,
			variantId,
			minQty: payload.minQty,
		},
	});
	if (existing) {
		throw new AppError(
			httpStatus.CONFLICT,
			`${payload.minQty}+ পরিমাণের জন্য একটি মূল্য স্তর আগে থেকেই আছে`,
		);
	}

	return prisma.productPriceTier.create({
		data: {
			productId: payload.productId,
			variantId,
			minQty: payload.minQty,
			unitPrice: payload.unitPrice,
			labelBn: payload.labelBn ?? null,
			labelEn: payload.labelEn ?? null,
			isActive: payload.isActive ?? true,
		},
		include: {
			product: {
				select: { id: true, nameBn: true, nameEn: true, slug: true },
			},
			variant: {
				select: { id: true, nameBn: true, nameEn: true },
			},
		},
	});
};

const updateTier = async (
	id: string,
	payload: {
		minQty?: number;
		unitPrice?: number;
		labelBn?: string | null;
		labelEn?: string | null;
		isActive?: boolean;
	},
) => {
	const existing = await prisma.productPriceTier.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "পাইকারি মূল্য স্তর পাওয়া যায়নি");
	}

	if (payload.minQty !== undefined && payload.minQty !== existing.minQty) {
		const dup = await prisma.productPriceTier.findFirst({
			where: {
				id: { not: id },
				productId: existing.productId,
				variantId: existing.variantId,
				minQty: payload.minQty,
			},
		});
		if (dup) {
			throw new AppError(
				httpStatus.CONFLICT,
				`${payload.minQty}+ পরিমাণের জন্য অন্য একটি মূল্য স্তর রয়েছে`,
			);
		}
	}

	return prisma.productPriceTier.update({
		where: { id },
		data: {
			minQty: payload.minQty,
			unitPrice: payload.unitPrice,
			labelBn: payload.labelBn,
			labelEn: payload.labelEn,
			isActive: payload.isActive,
		},
		include: {
			product: {
				select: { id: true, nameBn: true, nameEn: true, slug: true },
			},
			variant: {
				select: { id: true, nameBn: true, nameEn: true },
			},
		},
	});
};

const deleteTier = async (id: string) => {
	const existing = await prisma.productPriceTier.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "পাইকারি মূল্য স্তর পাওয়া যায়নি");
	}
	await prisma.productPriceTier.delete({ where: { id } });
	return null;
};

export const BulkPricingServices = {
	getPublicTiersByProduct,
	validateCartWithTiers,
	getAdminTiers,
	createTier,
	updateTier,
	deleteTier,
};
