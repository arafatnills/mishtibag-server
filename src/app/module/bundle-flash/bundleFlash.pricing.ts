import { AvailabilityStatus, FlashDiscountType } from "../../../generated/prisma/enums";
import { computeEffectiveAvailabilityStatus } from "../product/product.availability";

export interface IFlashSaleLike {
	id: string;
	titleBn: string;
	titleEn?: string | null;
	badgeTextBn?: string | null;
	badgeTextEn?: string | null;
	productId?: string | null;
	variantId?: string | null;
	bundleId?: string | null;
	discountType: FlashDiscountType;
	discountValue: number;
	maxQuantity: number | null;
	soldQuantity: number;
	startsAt: Date;
	endsAt: Date;
	isActive: boolean;
	sortOrder?: number;
}

export interface IResolvedFlashSalePrice {
	applied: boolean;
	flashSaleId: string | null;
	flashSaleTitle: string | null;
	badgeTextBn: string | null;
	badgeTextEn: string | null;
	endsAt: Date | null;
	regularPrice: number;
	salePrice: number;
	discountPerUnit: number;
	remainingQuantity: number | null;
}

export function isFlashSaleActiveAt(
	sale: Pick<
		IFlashSaleLike,
		"isActive" | "startsAt" | "endsAt" | "maxQuantity" | "soldQuantity"
	>,
	requestedQty = 1,
	now = new Date(),
): boolean {
	if (!sale.isActive) return false;
	if (sale.startsAt > now || sale.endsAt < now) return false;
	if (sale.maxQuantity !== null) {
		if (sale.soldQuantity + requestedQty > sale.maxQuantity) return false;
	}
	return true;
}

export function computeFlashSalePrice(
	regularPrice: number,
	sale: IFlashSaleLike | null | undefined,
	requestedQty = 1,
	now = new Date(),
): IResolvedFlashSalePrice {
	if (!sale || !isFlashSaleActiveAt(sale, requestedQty, now)) {
		return {
			applied: false,
			flashSaleId: null,
			flashSaleTitle: null,
			badgeTextBn: null,
			badgeTextEn: null,
			endsAt: null,
			regularPrice,
			salePrice: regularPrice,
			discountPerUnit: 0,
			remainingQuantity: null,
		};
	}

	let salePrice = regularPrice;
	if (sale.discountType === FlashDiscountType.PERCENT) {
		const pct = Math.min(95, Math.max(1, sale.discountValue));
		const disc = Math.round((regularPrice * pct) / 100);
		salePrice = Math.max(1, regularPrice - disc);
	} else if (sale.discountType === FlashDiscountType.FIXED_AMOUNT) {
		salePrice = Math.max(1, regularPrice - Math.max(0, sale.discountValue));
	} else if (sale.discountType === FlashDiscountType.FIXED_PRICE) {
		salePrice = Math.max(1, Math.min(regularPrice, sale.discountValue));
	}

	const discountPerUnit = Math.max(0, regularPrice - salePrice);
	if (discountPerUnit <= 0) {
		return {
			applied: false,
			flashSaleId: null,
			flashSaleTitle: null,
			badgeTextBn: null,
			badgeTextEn: null,
			endsAt: null,
			regularPrice,
			salePrice: regularPrice,
			discountPerUnit: 0,
			remainingQuantity: null,
		};
	}

	return {
		applied: true,
		flashSaleId: sale.id,
		flashSaleTitle: sale.titleBn,
		badgeTextBn: sale.badgeTextBn ?? sale.titleBn,
		badgeTextEn: sale.badgeTextEn ?? sale.titleEn ?? sale.titleBn,
		endsAt: sale.endsAt,
		regularPrice,
		salePrice,
		discountPerUnit,
		remainingQuantity:
			sale.maxQuantity !== null
				? Math.max(0, sale.maxQuantity - sale.soldQuantity)
				: null,
	};
}

export function pickBestFlashSale(
	sales: IFlashSaleLike[],
	target: { productId?: string | null; variantId?: string | null; bundleId?: string | null },
	regularPrice: number,
	requestedQty = 1,
	now = new Date(),
): IResolvedFlashSalePrice {
	const matching = sales.filter((s) => {
		if (!isFlashSaleActiveAt(s, requestedQty, now)) return false;
		if (target.bundleId) {
			return s.bundleId === target.bundleId;
		}
		if (target.variantId && s.variantId === target.variantId) return true;
		if (target.productId && s.productId === target.productId && !s.variantId) {
			return true;
		}
		return false;
	});

	// Variant-specific flash sales take priority over product-wide sales
	const variantSpecific = target.variantId
		? matching.filter((s) => s.variantId === target.variantId)
		: [];
	const candidates = variantSpecific.length > 0 ? variantSpecific : matching;

	let best: IResolvedFlashSalePrice = computeFlashSalePrice(
		regularPrice,
		null,
		requestedQty,
		now,
	);
	for (const candidate of candidates) {
		const res = computeFlashSalePrice(
			regularPrice,
			candidate,
			requestedQty,
			now,
		);
		if (res.applied && res.discountPerUnit > best.discountPerUnit) {
			best = res;
		}
	}
	return best;
}

export type IAttachedFlashSale = IResolvedFlashSalePrice & {
	serverTime: string;
};

/**
 * Resolves active flash sales for a product and every active variant on that product.
 * Variant-specific sales override product-wide sales; products with variants mirror
 * the default variant (variants[0]) flash sale onto productFlashSale so cards stay aligned.
 */
export function resolveProductAndVariantFlashSales<
	TVar extends { id: string; price: number; salePrice: number | null },
>(params: {
	productId: string;
	regularPrice: number;
	variants: TVar[];
	sales: IFlashSaleLike[];
	now?: Date;
}): {
	productFlashSale: IAttachedFlashSale | null;
	variantsWithFlash: (TVar & { flashSale: IAttachedFlashSale | null })[];
} {
	const {
		productId,
		regularPrice,
		variants,
		sales,
		now = new Date(),
	} = params;
	const serverTime = now.toISOString();

	const variantsWithFlash = variants.map((variant) => {
		const vRegPrice = variant.salePrice ?? variant.price;
		const resolved = pickBestFlashSale(
			sales,
			{ productId, variantId: variant.id },
			vRegPrice,
			1,
			now,
		);
		return {
			...variant,
			flashSale: resolved.applied ? { ...resolved, serverTime } : null,
		};
	});

	let productFlashSale: IAttachedFlashSale | null = null;
	if (variantsWithFlash.length > 0) {
		productFlashSale = variantsWithFlash[0].flashSale;
	} else {
		const resolved = pickBestFlashSale(
			sales,
			{ productId },
			regularPrice,
			1,
			now,
		);
		productFlashSale = resolved.applied ? { ...resolved, serverTime } : null;
	}

	return { productFlashSale, variantsWithFlash };
}

export interface IBundleComponentLike {
	quantity: number;
	product: {
		id: string;
		isActive: boolean;
		basePrice: number;
		salePrice: number | null;
		stock: number;
		availabilityStatus: AvailabilityStatus;
		preOrderRemaining?: number | null;
		seasonEndsAt?: Date | null;
	};
	variant?: {
		id: string;
		isActive: boolean;
		price: number;
		salePrice: number | null;
		stock: number;
	} | null;
}

export function computeBundleSummary(
	bundlePrice: number,
	components: IBundleComponentLike[],
	now = new Date(),
) {
	if (components.length === 0) {
		return {
			regularTotal: bundlePrice,
			savings: 0,
			availableStock: 0,
			isOrderable: false,
			hasPreOrder: false,
		};
	}

	let regularTotal = 0;
	let minBundles = Number.POSITIVE_INFINITY;
	let isOrderable = true;
	let hasPreOrder = false;

	for (const comp of components) {
		const prod = comp.product;
		if (!prod.isActive || comp.quantity < 1) {
			isOrderable = false;
			minBundles = 0;
			continue;
		}
		if (comp.variant && !comp.variant.isActive) {
			isOrderable = false;
			minBundles = 0;
			continue;
		}

		const compUnitPrice = comp.variant
			? (comp.variant.salePrice ?? comp.variant.price)
			: (prod.salePrice ?? prod.basePrice);
		regularTotal += compUnitPrice * comp.quantity;

		const eff = computeEffectiveAvailabilityStatus(prod, now);
		if (
			eff === AvailabilityStatus.COMING_SOON ||
			eff === AvailabilityStatus.OUT_OF_SEASON
		) {
			isOrderable = false;
			minBundles = 0;
			continue;
		}

		let compStock = comp.variant ? comp.variant.stock : prod.stock;
		if (eff === AvailabilityStatus.PRE_ORDER) {
			hasPreOrder = true;
			compStock =
				prod.preOrderRemaining !== null && prod.preOrderRemaining !== undefined
					? prod.preOrderRemaining
					: 999;
		}

		const possibleBundles = Math.floor(Math.max(0, compStock) / comp.quantity);
		if (possibleBundles < minBundles) {
			minBundles = possibleBundles;
		}
		if (possibleBundles <= 0) {
			isOrderable = false;
		}
	}

	const availableStock = Number.isFinite(minBundles) ? Math.max(0, minBundles) : 0;
	const savings = Math.max(0, regularTotal - bundlePrice);

	return {
		regularTotal,
		savings,
		availableStock,
		isOrderable: isOrderable && availableStock > 0,
		hasPreOrder,
	};
}
