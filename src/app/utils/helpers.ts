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

// Normalize partial or full BD phone search strings (e.g. "+880171" -> "0171", "88017" -> "017")
export const normalizePhoneSearch = (raw: string): string => {
	const cleaned = raw.replace(/[\s-]/g, "");
	if (cleaned.startsWith("+880")) {
		return `0${cleaned.slice(4)}`;
	}
	if (cleaned.startsWith("880")) {
		return `0${cleaned.slice(3)}`;
	}
	return cleaned;
};

// Parse YYYY-MM-DD as start of day in Asia/Dhaka (UTC+06:00)
export const parseDhakaDateStart = (dateStr: string): Date | null => {
	const trimmed = dateStr.trim();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
		const d = new Date(trimmed);
		return Number.isNaN(d.getTime()) ? null : d;
	}
	return new Date(`${trimmed}T00:00:00.000+06:00`);
};

// Parse YYYY-MM-DD as end of day in Asia/Dhaka (UTC+06:00)
export const parseDhakaDateEnd = (dateStr: string): Date | null => {
	const trimmed = dateStr.trim();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
		const d = new Date(trimmed);
		return Number.isNaN(d.getTime()) ? null : d;
	}
	return new Date(`${trimmed}T23:59:59.999+06:00`);
};

// Format Date as YYYY-MM-DD in Asia/Dhaka
export const formatDhakaDateKey = (date: Date): string => {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone: "Asia/Dhaka",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(date);
};

// Format Date as "dd MMM" in Asia/Dhaka
export const formatDhakaShortDate = (date: Date): string => {
	return new Intl.DateTimeFormat("en-GB", {
		timeZone: "Asia/Dhaka",
		day: "2-digit",
		month: "short",
	}).format(date);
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

/**
 * Shared server-side offer progress helper paired with `calculateLineOffer`.
 */
export const calculateOfferProgress = (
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

	if (!matchedOffer || matchedOffer.buyQuantity <= 0) {
		return null;
	}

	const bundles = Math.floor(paidQty / matchedOffer.buyQuantity);
	const currentFreeQuantity = bundles * matchedOffer.freeQuantity;
	const remainder = paidQty % matchedOffer.buyQuantity;
	const remainingForNext =
		remainder === 0 && paidQty > 0
			? matchedOffer.buyQuantity
			: matchedOffer.buyQuantity - remainder;
	const progressPct = Math.min(
		100,
		Math.round(((paidQty > 0 && remainder === 0 ? matchedOffer.buyQuantity : remainder) / matchedOffer.buyQuantity) * 100),
	);

	return {
		offerId: matchedOffer.id,
		offerTitle: matchedOffer.title,
		buyQuantity: matchedOffer.buyQuantity,
		freeQuantity: matchedOffer.freeQuantity,
		currentFreeQuantity,
		remainingForNext,
		progressPct,
	};
};
