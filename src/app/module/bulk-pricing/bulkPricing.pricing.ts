export interface IPriceTierInput {
	variantId: string | null;
	minQty: number;
	unitPrice: number;
	labelBn?: string | null;
	labelEn?: string | null;
	isActive: boolean;
}

export interface INextPriceTier {
	minQty: number;
	unitPrice: number;
	qtyNeeded: number;
	labelBn: string | null;
	labelEn: string | null;
}

export interface IResolvedTierPricing {
	baseUnitPrice: number;
	unitPrice: number;
	appliedTierMinQty: number | null;
	appliedTierLabel: string | null;
	nextTier: INextPriceTier | null;
}

/**
 * Shared authoritative bulk/wholesale tier pricing resolver used across:
 * - Public & manual order pricing (`computeOrderPricing`)
 * - Storefront cart validation (`validateCartWithTiers`)
 * - Abandoned cart snapshot pricing (`upsertAbandonedCart`)
 */
export function resolveUnitPriceWithTier(params: {
	baseUnitPrice: number;
	variantId: string | null;
	quantity: number;
	priceTiers: IPriceTierInput[];
	enabled: boolean;
}): IResolvedTierPricing {
	const { baseUnitPrice, variantId, quantity, priceTiers, enabled } = params;

	if (!enabled || priceTiers.length === 0 || quantity < 1) {
		return {
			baseUnitPrice,
			unitPrice: baseUnitPrice,
			appliedTierMinQty: null,
			appliedTierLabel: null,
			nextTier: null,
		};
	}

	const matchingTiers = priceTiers
		.filter(
			(t) =>
				t.isActive &&
				(variantId ? t.variantId === variantId : t.variantId === null),
		)
		.sort((a, b) => a.minQty - b.minQty);

	if (matchingTiers.length === 0) {
		return {
			baseUnitPrice,
			unitPrice: baseUnitPrice,
			appliedTierMinQty: null,
			appliedTierLabel: null,
			nextTier: null,
		};
	}

	let bestTier: IPriceTierInput | null = null;
	for (const tier of matchingTiers) {
		if (tier.minQty <= quantity) {
			bestTier = tier;
		}
	}

	let effectiveUnitPrice = baseUnitPrice;
	let appliedTierMinQty: number | null = null;
	let appliedTierLabel: string | null = null;

	if (bestTier && bestTier.unitPrice < baseUnitPrice) {
		effectiveUnitPrice = bestTier.unitPrice;
		appliedTierMinQty = bestTier.minQty;
		appliedTierLabel =
			bestTier.labelBn?.trim() ||
			bestTier.labelEn?.trim() ||
			`${bestTier.minQty}+ পাইকারি`;
	}

	let nextTier: INextPriceTier | null = null;
	for (const tier of matchingTiers) {
		if (tier.minQty > quantity && tier.unitPrice < effectiveUnitPrice) {
			nextTier = {
				minQty: tier.minQty,
				unitPrice: tier.unitPrice,
				qtyNeeded: tier.minQty - quantity,
				labelBn: tier.labelBn ?? null,
				labelEn: tier.labelEn ?? null,
			};
			break;
		}
	}

	return {
		baseUnitPrice,
		unitPrice: effectiveUnitPrice,
		appliedTierMinQty,
		appliedTierLabel,
		nextTier,
	};
}
