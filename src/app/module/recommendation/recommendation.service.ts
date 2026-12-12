import { subDays } from "date-fns";
import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import { AvailabilityStatus, OrderStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { parseQuery } from "../../utils/queryValidation";
import { toValidationError } from "../../utils/zodHelpers";
import {
	computeEffectiveAvailabilityStatus,
	toPublicProductDto,
} from "../product/product.availability";
import {
	AdminRecommendationListQueryZodSchema,
	FbtQueryZodSchema,
	SearchSuggestQueryZodSchema,
} from "./recommendation.validation";

const publicProductInclude = {
	category: {
		select: {
			id: true,
			nameBn: true,
			nameEn: true,
			slug: true,
		},
	},
	images: {
		orderBy: { sortOrder: "asc" as const },
	},
	variants: {
		where: { isActive: true },
		orderBy: { sortOrder: "asc" as const },
	},
	offers: {
		where: { isActive: true },
		orderBy: { buyQuantity: "asc" as const },
	},
};

export interface ICoPurchasePair {
	productId: string;
	relatedProductId: string;
	coOrderCount: number;
	score: number;
}

/**
 * Pure co-purchase matrix calculation from grouped order product sets.
 * Computes symmetric lift/cosine-like similarity: count(A,B) / sqrt(freq(A) * freq(B)).
 */
export function computeCoPurchasePairs(
	orderProductLists: string[][],
	maxPerProduct = 12,
): ICoPurchasePair[] {
	const productFreq = new Map<string, number>();
	const pairCount = new Map<string, number>();

	for (const rawList of orderProductLists) {
		const unique = [...new Set(rawList.filter(Boolean))];
		if (unique.length < 2) continue;

		for (const pid of unique) {
			productFreq.set(pid, (productFreq.get(pid) ?? 0) + 1);
		}

		for (let i = 0; i < unique.length; i++) {
			for (let j = i + 1; j < unique.length; j++) {
				const a = unique[i];
				const b = unique[j];
				const key1 = `${a}::${b}`;
				const key2 = `${b}::${a}`;
				pairCount.set(key1, (pairCount.get(key1) ?? 0) + 1);
				pairCount.set(key2, (pairCount.get(key2) ?? 0) + 1);
			}
		}
	}

	const groupedBySource = new Map<string, ICoPurchasePair[]>();
	for (const [key, count] of pairCount.entries()) {
		const [productId, relatedProductId] = key.split("::");
		const freqA = productFreq.get(productId) ?? 1;
		const freqB = productFreq.get(relatedProductId) ?? 1;
		const score = Math.round((count / Math.sqrt(freqA * freqB)) * 10000) / 10000;

		const list = groupedBySource.get(productId) ?? [];
		list.push({ productId, relatedProductId, coOrderCount: count, score });
		groupedBySource.set(productId, list);
	}

	const results: ICoPurchasePair[] = [];
	for (const list of groupedBySource.values()) {
		list.sort((a, b) => {
			if (b.coOrderCount !== a.coOrderCount) {
				return b.coOrderCount - a.coOrderCount;
			}
			return b.score - a.score;
		});
		results.push(...list.slice(0, maxPerProduct));
	}
	return results;
}

function isOrderableNow(
	product: {
		isActive: boolean;
		availabilityStatus: AvailabilityStatus;
		seasonEndsAt: Date | null;
		stock: number;
		preOrderRemaining: number | null;
	},
	now = new Date(),
): boolean {
	if (!product.isActive) return false;
	const effective = computeEffectiveAvailabilityStatus(product, now);
	if (effective === AvailabilityStatus.AVAILABLE) {
		return product.stock > 0;
	}
	if (effective === AvailabilityStatus.PRE_ORDER) {
		return (
			product.preOrderRemaining === null || product.preOrderRemaining > 0
		);
	}
	return false;
}

const searchSuggestions = async (rawQuery: unknown) => {
	const parsed = SearchSuggestQueryZodSchema.safeParse(rawQuery);
	if (!parsed.success) {
		throw toValidationError(parsed.error);
	}
	const query = parsed.data;
	const q = query.q;
	const now = new Date();

	const products = await prisma.product.findMany({
		where: {
			isActive: true,
			category: { isActive: true },
			OR: [
				{ nameBn: { contains: q, mode: "insensitive" } },
				{ nameEn: { contains: q, mode: "insensitive" } },
				{ slug: { contains: q, mode: "insensitive" } },
				{ origin: { contains: q, mode: "insensitive" } },
			],
		},
		select: {
			id: true,
			slug: true,
			nameBn: true,
			nameEn: true,
			basePrice: true,
			salePrice: true,
			effectivePrice: true,
			stock: true,
			availabilityStatus: true,
			seasonEndsAt: true,
			unitType: true,
			unitValue: true,
			isFeatured: true,
			soldCount: true,
			category: {
				select: { nameBn: true, nameEn: true, slug: true },
			},
			images: {
				orderBy: { sortOrder: "asc" },
				take: 1,
				select: { url: true },
			},
		},
		orderBy: [{ isFeatured: "desc" }, { soldCount: "desc" }, { sortOrder: "asc" }],
		take: query.limit * 2,
	});

	const qLower = q.toLowerCase();
	const ranked = [...products].sort((a, b) => {
		const aPrefix =
			a.nameBn.toLowerCase().startsWith(qLower) ||
			a.nameEn.toLowerCase().startsWith(qLower)
				? 1
				: 0;
		const bPrefix =
			b.nameBn.toLowerCase().startsWith(qLower) ||
			b.nameEn.toLowerCase().startsWith(qLower)
				? 1
				: 0;
		return bPrefix - aPrefix;
	});

	return ranked.slice(0, query.limit).map((p) => ({
		id: p.id,
		slug: p.slug,
		nameBn: p.nameBn,
		nameEn: p.nameEn,
		effectivePrice: p.effectivePrice,
		basePrice: p.basePrice,
		salePrice: p.salePrice,
		stock: p.stock,
		availabilityStatus: computeEffectiveAvailabilityStatus(p, now),
		unitType: p.unitType,
		unitValue: p.unitValue,
		categoryNameBn: p.category.nameBn,
		categoryNameEn: p.category.nameEn,
		imageUrl: p.images[0]?.url ?? null,
	}));
};

const getFrequentlyBoughtTogether = async (rawQuery: unknown) => {
	const parsed = FbtQueryZodSchema.safeParse(rawQuery);
	if (!parsed.success) {
		throw toValidationError(parsed.error);
	}
	const query = parsed.data;
	const sourceIds = [
		...new Set([
			...(query.productId ? [query.productId] : []),
			...(query.productIds
				? query.productIds
						.split(",")
						.map((s) => s.trim())
						.filter((s) => /^[0-9a-f-]{36}$/i.test(s))
				: []),
		]),
	].slice(0, 15);

	if (sourceIds.length === 0) {
		return [];
	}

	const [setting, sourceProducts, pairs] = await Promise.all([
		prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
			select: { fbtMaxItems: true },
		}),
		prisma.product.findMany({
			where: { id: { in: sourceIds } },
			select: { id: true, categoryId: true },
		}),
		prisma.productCoPurchase.findMany({
			where: {
				productId: { in: sourceIds },
				relatedProductId: { notIn: sourceIds },
			},
			include: {
				relatedProduct: {
					include: publicProductInclude,
				},
			},
			orderBy: [
				{ isPinned: "desc" },
				{ sortOrder: "asc" },
				{ coOrderCount: "desc" },
				{ score: "desc" },
			],
			take: 40,
		}),
	]);

	const maxItems = Math.min(query.limit, Math.max(2, setting.fbtMaxItems || 4));
	const now = new Date();
	const excludedIds = new Set(
		pairs.filter((p) => p.isExcluded).map((p) => p.relatedProductId),
	);

	const selectedMap = new Map<
		string,
		ReturnType<typeof toPublicProductDto>
	>();

	for (const pair of pairs) {
		if (pair.isExcluded) continue;
		const rel = pair.relatedProduct;
		if (!rel || selectedMap.has(rel.id)) continue;
		if (!isOrderableNow(rel, now)) continue;
		selectedMap.set(rel.id, toPublicProductDto(rel, now));
		if (selectedMap.size >= maxItems) break;
	}

	// Fallback to same-category active orderable products if needed
	if (selectedMap.size < maxItems) {
		const categoryIds = [
			...new Set(sourceProducts.map((p) => p.categoryId).filter(Boolean)),
		];
		const excludeAll = [...sourceIds, ...excludedIds, ...selectedMap.keys()];

		if (categoryIds.length > 0) {
			const fallbackProducts = await prisma.product.findMany({
				where: {
					isActive: true,
					categoryId: { in: categoryIds },
					id: { notIn: excludeAll },
					category: { isActive: true },
				},
				include: publicProductInclude,
				orderBy: [{ isFeatured: "desc" }, { soldCount: "desc" }, { sortOrder: "asc" }],
				take: maxItems * 2,
			});

			for (const fp of fallbackProducts) {
				if (selectedMap.has(fp.id)) continue;
				if (!isOrderableNow(fp, now)) continue;
				selectedMap.set(fp.id, toPublicProductDto(fp, now));
				if (selectedMap.size >= maxItems) break;
			}
		}

		// Secondary fallback to popular active products across store for cart drawer
		if (selectedMap.size < maxItems) {
			const moreExclude = [...sourceIds, ...excludedIds, ...selectedMap.keys()];
			const popularFallback = await prisma.product.findMany({
				where: {
					isActive: true,
					id: { notIn: moreExclude },
					category: { isActive: true },
				},
				include: publicProductInclude,
				orderBy: [{ soldCount: "desc" }, { isFeatured: "desc" }],
				take: maxItems * 2,
			});

			for (const fp of popularFallback) {
				if (selectedMap.has(fp.id)) continue;
				if (!isOrderableNow(fp, now)) continue;
				selectedMap.set(fp.id, toPublicProductDto(fp, now));
				if (selectedMap.size >= maxItems) break;
			}
		}
	}

	return [...selectedMap.values()];
};

const validateRecentlyViewed = async (ids: string[]) => {
	const uniqueIds = [...new Set(ids)].slice(0, 12);
	if (uniqueIds.length === 0) return [];
	const now = new Date();

	const products = await prisma.product.findMany({
		where: {
			id: { in: uniqueIds },
			isActive: true,
			category: { isActive: true },
		},
		include: publicProductInclude,
	});

	const productMap = new Map(
		products.map((p) => [p.id, toPublicProductDto(p, now)]),
	);
	return uniqueIds
		.map((id) => productMap.get(id))
		.filter((item): item is NonNullable<typeof item> => Boolean(item));
};

const recalculateCoPurchases = async (overrideLookbackDays?: number) => {
	const setting = await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
		select: { fbtLookbackDays: true },
	});
	const lookbackDays = overrideLookbackDays ?? setting.fbtLookbackDays ?? 180;
	const since = subDays(new Date(), lookbackDays);

	const orders = await prisma.order.findMany({
		where: {
			createdAt: { gte: since },
			orderStatus: { notIn: [OrderStatus.CANCELLED, OrderStatus.RETURNED] },
		},
		select: {
			id: true,
			items: {
				select: { productId: true },
			},
		},
		take: 5000,
	});

	const orderProductLists = orders.map((o) =>
		o.items
			.map((i) => i.productId)
			.filter((pid): pid is string => Boolean(pid)),
	);
	const pairs = computeCoPurchasePairs(orderProductLists, 12);

	const activeProducts = await prisma.product.findMany({
		where: { isActive: true },
		select: { id: true },
	});
	const activeSet = new Set(activeProducts.map((p) => p.id));
	const validPairs = pairs.filter(
		(p) => activeSet.has(p.productId) && activeSet.has(p.relatedProductId),
	);

	const now = new Date();

	await prisma.$transaction(async (tx) => {
		// Reset computed counts on non-pinned rows that are no longer in top pairs
		await tx.productCoPurchase.updateMany({
			where: { isPinned: false, isExcluded: false },
			data: { coOrderCount: 0, score: 0 },
		});

		for (const pair of validPairs) {
			await tx.productCoPurchase.upsert({
				where: {
					productId_relatedProductId: {
						productId: pair.productId,
						relatedProductId: pair.relatedProductId,
					},
				},
				update: {
					coOrderCount: pair.coOrderCount,
					score: pair.score,
					computedAt: now,
				},
				create: {
					productId: pair.productId,
					relatedProductId: pair.relatedProductId,
					coOrderCount: pair.coOrderCount,
					score: pair.score,
					computedAt: now,
				},
			});
		}

		// Clean up non-pinned, non-excluded zero-count stale rows
		await tx.productCoPurchase.deleteMany({
			where: {
				isPinned: false,
				isExcluded: false,
				coOrderCount: 0,
			},
		});

		await tx.siteSetting.update({
			where: { id: 1 },
			data: { fbtLastComputedAt: now },
		});
	});

	return {
		ordersScanned: orders.length,
		pairsUpdated: validPairs.length,
		computedAt: now.toISOString(),
	};
};

const getAdminRecommendations = async (rawQuery: unknown) => {
	const query = parseQuery(AdminRecommendationListQueryZodSchema, rawQuery);
	const skip = (query.page - 1) * query.limit;

	const where: Prisma.ProductWhereInput = {
		isActive: true,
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

	const [products, total, setting] = await Promise.all([
		prisma.product.findMany({
			where,
			select: {
				id: true,
				nameBn: true,
				nameEn: true,
				slug: true,
				images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } },
				coPurchasesAsSource: {
					orderBy: [
						{ isPinned: "desc" },
						{ sortOrder: "asc" },
						{ coOrderCount: "desc" },
					],
					include: {
						relatedProduct: {
							select: {
								id: true,
								nameBn: true,
								nameEn: true,
								slug: true,
								isActive: true,
								effectivePrice: true,
							},
						},
					},
				},
			},
			orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
			skip,
			take: query.limit,
		}),
		prisma.product.count({ where }),
		prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
			select: {
				fbtLastComputedAt: true,
				fbtLookbackDays: true,
				fbtMaxItems: true,
			},
		}),
	]);

	return {
		data: products,
		settings: setting,
		meta: {
			page: query.page,
			limit: query.limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / query.limit)),
		},
	};
};

const upsertFbtOverride = async (payload: {
	productId: string;
	relatedProductId: string;
	isPinned: boolean;
	isExcluded: boolean;
	sortOrder: number;
}) => {
	const [source, target] = await Promise.all([
		prisma.product.findUnique({ where: { id: payload.productId }, select: { id: true } }),
		prisma.product.findUnique({
			where: { id: payload.relatedProductId },
			select: { id: true },
		}),
	]);
	if (!source || !target) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}

	return prisma.productCoPurchase.upsert({
		where: {
			productId_relatedProductId: {
				productId: payload.productId,
				relatedProductId: payload.relatedProductId,
			},
		},
		update: {
			isPinned: payload.isExcluded ? false : payload.isPinned,
			isExcluded: payload.isExcluded,
			sortOrder: payload.sortOrder,
		},
		create: {
			productId: payload.productId,
			relatedProductId: payload.relatedProductId,
			isPinned: payload.isExcluded ? false : payload.isPinned,
			isExcluded: payload.isExcluded,
			sortOrder: payload.sortOrder,
		},
		include: {
			relatedProduct: {
				select: {
					id: true,
					nameBn: true,
					nameEn: true,
					slug: true,
					effectivePrice: true,
					isActive: true,
				},
			},
		},
	});
};

const deleteFbtOverride = async (id: string) => {
	const existing = await prisma.productCoPurchase.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Recommendation entry not found");
	}
	await prisma.productCoPurchase.delete({ where: { id } });
	return null;
};

const getSettingsAdmin = async () => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
		select: {
			fbtLastComputedAt: true,
			fbtLookbackDays: true,
			fbtMaxItems: true,
		},
	});
};

const updateSettingsAdmin = async (payload: {
	fbtLookbackDays?: number;
	fbtMaxItems?: number;
}) => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {
			...(payload.fbtLookbackDays !== undefined && {
				fbtLookbackDays: payload.fbtLookbackDays,
			}),
			...(payload.fbtMaxItems !== undefined && {
				fbtMaxItems: payload.fbtMaxItems,
			}),
		},
		create: {
			id: 1,
			fbtLookbackDays: payload.fbtLookbackDays ?? 180,
			fbtMaxItems: payload.fbtMaxItems ?? 4,
		},
		select: {
			fbtLastComputedAt: true,
			fbtLookbackDays: true,
			fbtMaxItems: true,
		},
	});
};

export const RecommendationServices = {
	searchSuggestions,
	getFrequentlyBoughtTogether,
	validateRecentlyViewed,
	recalculateCoPurchases,
	getAdminRecommendations,
	upsertFbtOverride,
	deleteFbtOverride,
	getSettingsAdmin,
	updateSettingsAdmin,
};
