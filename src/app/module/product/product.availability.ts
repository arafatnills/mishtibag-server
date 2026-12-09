import type { Prisma } from "../../../generated/prisma/client";
import { AvailabilityStatus } from "../../../generated/prisma/enums";

export const PREORDER_LOW_REMAINING_THRESHOLD = 10;

const AVAILABILITY_FILTER_MAP: Record<string, AvailabilityStatus> = {
	available: AvailabilityStatus.AVAILABLE,
	preorder: AvailabilityStatus.PRE_ORDER,
	pre_order: AvailabilityStatus.PRE_ORDER,
	comingsoon: AvailabilityStatus.COMING_SOON,
	coming_soon: AvailabilityStatus.COMING_SOON,
	outofseason: AvailabilityStatus.OUT_OF_SEASON,
	out_of_season: AvailabilityStatus.OUT_OF_SEASON,
};

export function parseAvailabilityFilter(
	raw?: string,
): AvailabilityStatus | undefined {
	if (!raw) return undefined;
	return AVAILABILITY_FILTER_MAP[raw.trim().toLowerCase()];
}

export function buildAvailabilityWhereCondition(
	status: AvailabilityStatus,
	now = new Date(),
): Prisma.ProductWhereInput {
	if (status === AvailabilityStatus.OUT_OF_SEASON) {
		return {
			OR: [
				{ availabilityStatus: AvailabilityStatus.OUT_OF_SEASON },
				{ seasonEndsAt: { lte: now } },
			],
		};
	}

	return {
		availabilityStatus: status,
		OR: [{ seasonEndsAt: null }, { seasonEndsAt: { gt: now } }],
	};
}

export function computeEffectiveAvailabilityStatus(
	product: {
		availabilityStatus: AvailabilityStatus;
		seasonEndsAt?: Date | null;
	},
	now = new Date(),
): AvailabilityStatus {
	if (product.seasonEndsAt && product.seasonEndsAt <= now) {
		return AvailabilityStatus.OUT_OF_SEASON;
	}
	return product.availabilityStatus;
}

export function canOrderProductByAvailability(
	product: {
		availabilityStatus: AvailabilityStatus;
		seasonEndsAt?: Date | null;
		stock: number;
		preOrderRemaining?: number | null;
	},
	now = new Date(),
): boolean {
	const effectiveStatus = computeEffectiveAvailabilityStatus(product, now);
	if (effectiveStatus === AvailabilityStatus.AVAILABLE) {
		return product.stock > 0;
	}
	if (effectiveStatus === AvailabilityStatus.PRE_ORDER) {
		return (
			product.preOrderRemaining === null ||
			product.preOrderRemaining === undefined ||
			product.preOrderRemaining > 0
		);
	}
	return false;
}

export function toPublicProductDto<
	T extends {
		availabilityStatus: AvailabilityStatus;
		expectedDeliveryFrom: Date | null;
		expectedDeliveryTo: Date | null;
		preOrderLimit: number | null;
		preOrderRemaining: number | null;
		preOrderNote: string | null;
		preOrderNoteEn: string | null;
		seasonEndsAt: Date | null;
		stock: number;
	},
>(product: T, now = new Date()) {
	const effectiveStatus = computeEffectiveAvailabilityStatus(product, now);
	const canOrder = canOrderProductByAvailability(product, now);
	const hasPreOrderLimit =
		product.preOrderLimit !== null && product.preOrderLimit !== undefined;
	const preOrderFewLeft =
		effectiveStatus === AvailabilityStatus.PRE_ORDER &&
		product.preOrderRemaining !== null &&
		product.preOrderRemaining !== undefined &&
		product.preOrderRemaining > 0 &&
		product.preOrderRemaining <= PREORDER_LOW_REMAINING_THRESHOLD;

	const {
		preOrderLimit: _omitLimit,
		preOrderRemaining: _omitRemaining,
		...safeProduct
	} = product;

	return {
		...safeProduct,
		availabilityStatus: effectiveStatus,
		canOrder,
		hasPreOrderLimit,
		preOrderFewLeft,
	};
}

function getDhakaDateParts(date: Date, locale: "bn-BD" | "en-GB") {
	const parts = new Intl.DateTimeFormat(locale, {
		timeZone: "Asia/Dhaka",
		day: "numeric",
		month: "long",
		year: "numeric",
	}).formatToParts(date);
	return {
		day: parts.find((p) => p.type === "day")?.value || "",
		month: parts.find((p) => p.type === "month")?.value || "",
		year: parts.find((p) => p.type === "year")?.value || "",
	};
}

function isSameDhakaDay(a: Date, b: Date): boolean {
	const fmt = (d: Date) =>
		new Intl.DateTimeFormat("en-CA", {
			timeZone: "Asia/Dhaka",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		}).format(d);
	return fmt(a) === fmt(b);
}

export function formatDeliveryWindowBn(
	from?: Date | string | null,
	to?: Date | string | null,
): string | null {
	const fromDate = from ? new Date(from) : null;
	const toDate = to ? new Date(to) : null;
	const validFrom =
		fromDate && !Number.isNaN(fromDate.getTime()) ? fromDate : null;
	const validTo = toDate && !Number.isNaN(toDate.getTime()) ? toDate : null;

	if (!validFrom && !validTo) return null;
	if (validFrom && (!validTo || isSameDhakaDay(validFrom, validTo))) {
		const p = getDhakaDateParts(validFrom, "bn-BD");
		return `${p.day} ${p.month} ${p.year}`;
	}
	if (!validFrom && validTo) {
		const p = getDhakaDateParts(validTo, "bn-BD");
		return `${p.day} ${p.month} ${p.year}`;
	}
	if (validFrom && validTo) {
		const pf = getDhakaDateParts(validFrom, "bn-BD");
		const pt = getDhakaDateParts(validTo, "bn-BD");
		if (pf.month === pt.month && pf.year === pt.year) {
			return `${pf.day}–${pt.day} ${pt.month} ${pt.year}`;
		}
		if (pf.year === pt.year) {
			return `${pf.day} ${pf.month} – ${pt.day} ${pt.month} ${pt.year}`;
		}
		return `${pf.day} ${pf.month} ${pf.year} – ${pt.day} ${pt.month} ${pt.year}`;
	}
	return null;
}
