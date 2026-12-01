import type { IQuery } from "../interfaces";

// Bangladeshi mobile number: 01[3-9]XXXXXXXX (11 digits)
export const BD_PHONE_REGEX = /^01[3-9]\d{8}$/;

// Normalize +8801XXXXXXXXX or 8801XXXXXXXXX to 01XXXXXXXXX before validation
export const normalizeBdPhone = (phone: string): string => {
	const cleaned = phone.replace(/[\s-]/g, "");
	if (cleaned.startsWith("+880") && cleaned.length === 14) {
		return cleaned.slice(3);
	}
	if (cleaned.startsWith("880") && cleaned.length === 13) {
		return cleaned.slice(2);
	}
	return cleaned;
};

export const slugify = (text: string): string => {
	return text
		.toLowerCase()
		.trim()
		.replace(/[^\w\s-]/g, "")
		.replace(/[\s_-]+/g, "-")
		.replace(/^-+|-+$/g, "");
};

export const getPagination = (query: IQuery) => {
	const page = Math.max(1, Number(query.page) || 1);
	const limit = Math.min(100, Math.max(1, Number(query.limit) || 12));
	const skip = (page - 1) * limit;
	return { page, limit, skip };
};

export interface IOfferLike {
	id: string;
	title: string;
	buyQuantity: number;
	freeQuantity: number;
	startsAt: Date | null;
	endsAt: Date | null;
	isActive: boolean;
	variantId: string | null;
}

export const isOfferCurrentlyActive = (
	offer: Pick<IOfferLike, "isActive" | "startsAt" | "endsAt">,
	now = new Date(),
): boolean => {
	if (!offer.isActive) return false;
	if (offer.startsAt && offer.startsAt > now) return false;
	if (offer.endsAt && offer.endsAt < now) return false;
	return true;
};

/**
 * Picks the best active offer for a product/variant (variant-specific wins over product-wide)
 * and computes how many free units a customer receives for `paidQty`.
 */
export const calculateLineOffer = (
	offers: IOfferLike[],
	variantId: string | null | undefined,
	paidQty: number,
) => {
	const now = new Date();
	const activeOffers = offers.filter((o) => isOfferCurrentlyActive(o, now));

	const matchedOffer =
		activeOffers.find((o) => variantId && o.variantId === variantId) ??
		activeOffers.find((o) => o.variantId === null) ??
		null;

	if (
		!matchedOffer ||
		matchedOffer.buyQuantity <= 0 ||
		paidQty < matchedOffer.buyQuantity
	) {
		return {
			freeQuantity: 0,
			offerTitle: null as string | null,
		};
	}

	const bundles = Math.floor(paidQty / matchedOffer.buyQuantity);
	return {
		freeQuantity: bundles * matchedOffer.freeQuantity,
		offerTitle: matchedOffer.title,
	};
};
