import crypto from "node:crypto";

export interface ILoyaltySettingsConfig {
	loyaltyEarnBdtPerPoint: number;
	loyaltyEarnPointsPerUnit: number;
	loyaltyRedeemPointValueBdt: number;
	loyaltyMaxRedeemPct: number;
	loyaltyMinOrderForRedeem: number;
	loyaltyPointsExpiryDays: number;
	referralDiscountAmount: number;
	referralBonusPoints: number;
	loyaltyAllowWithCoupon: boolean;
}

export const DEFAULT_LOYALTY_SETTINGS: ILoyaltySettingsConfig = {
	loyaltyEarnBdtPerPoint: 100,
	loyaltyEarnPointsPerUnit: 1,
	loyaltyRedeemPointValueBdt: 1,
	loyaltyMaxRedeemPct: 20,
	loyaltyMinOrderForRedeem: 500,
	loyaltyPointsExpiryDays: 365,
	referralDiscountAmount: 50,
	referralBonusPoints: 50,
	loyaltyAllowWithCoupon: false,
};

/**
 * Computes points earned on an eligible net paid subtotal (excluding delivery & gift wrap).
 */
export function computeEarnedPoints(
	eligibleAmountBdt: number,
	settings: Pick<
		ILoyaltySettingsConfig,
		"loyaltyEarnBdtPerPoint" | "loyaltyEarnPointsPerUnit"
	>,
): number {
	if (
		!Number.isFinite(eligibleAmountBdt) ||
		eligibleAmountBdt <= 0 ||
		settings.loyaltyEarnBdtPerPoint <= 0 ||
		settings.loyaltyEarnPointsPerUnit <= 0
	) {
		return 0;
	}
	const units = Math.floor(eligibleAmountBdt / settings.loyaltyEarnBdtPerPoint);
	return Math.max(0, units * settings.loyaltyEarnPointsPerUnit);
}

/**
 * Computes maximum redeemable points and BDT discount respecting balance,
 * minimum order subtotal, and percentage cap of post-promo subtotal.
 */
export function computeMaxRedeemablePoints(params: {
	pointsBalance: number;
	subtotalAfterPromoDiscounts: number;
	settings: Pick<
		ILoyaltySettingsConfig,
		| "loyaltyRedeemPointValueBdt"
		| "loyaltyMaxRedeemPct"
		| "loyaltyMinOrderForRedeem"
	>;
}): { maxPoints: number; maxDiscountBdt: number } {
	const { pointsBalance, subtotalAfterPromoDiscounts, settings } = params;
	if (
		pointsBalance <= 0 ||
		subtotalAfterPromoDiscounts <= 0 ||
		subtotalAfterPromoDiscounts < settings.loyaltyMinOrderForRedeem ||
		settings.loyaltyRedeemPointValueBdt <= 0 ||
		settings.loyaltyMaxRedeemPct <= 0
	) {
		return { maxPoints: 0, maxDiscountBdt: 0 };
	}

	const pct = Math.min(100, Math.max(0, settings.loyaltyMaxRedeemPct));
	const maxDiscountCapBdt = Math.floor(
		(subtotalAfterPromoDiscounts * pct) / 100,
	);
	const maxPointsByCap = Math.floor(
		maxDiscountCapBdt / settings.loyaltyRedeemPointValueBdt,
	);
	const maxPoints = Math.max(0, Math.min(pointsBalance, maxPointsByCap));

	return {
		maxPoints,
		maxDiscountBdt: maxPoints * settings.loyaltyRedeemPointValueBdt,
	};
}

export function computePointsDiscountBdt(
	points: number,
	pointValueBdt: number,
): number {
	if (points <= 0 || pointValueBdt <= 0) return 0;
	return Math.floor(points) * Math.floor(pointValueBdt);
}

/**
 * Computes how many points have newly expired under FIFO credit consumption.
 */
export function computeExpiredPointsDelta(params: {
	totalExpiredPositiveCredits: number;
	totalConsumedOrReversed: number;
	totalAlreadyExpired: number;
}): number {
	const raw =
		params.totalExpiredPositiveCredits -
		params.totalConsumedOrReversed -
		params.totalAlreadyExpired;
	return Math.max(0, raw);
}

/**
 * Generates an easy-to-share referral code (e.g. MB7K92X4) derived from phone + salt.
 */
export function generateReferralCodeCandidate(
	phone: string,
	attempt = 0,
): string {
	const hash = crypto
		.createHash("sha256")
		.update(`mb-ref:${phone}:${attempt}`)
		.digest("hex")
		.toUpperCase();
	// Map hex chars cleanly + add readable digits from last 2 phone digits
	const tail = phone.replace(/\D/g, "").slice(-2) || "00";
	const suffix = hash.slice(0, 6);
	return `MB${tail}${suffix}`;
}

export function addExpiryDays(from: Date, expiryDays: number): Date | null {
	if (!Number.isFinite(expiryDays) || expiryDays <= 0) return null;
	return new Date(from.getTime() + expiryDays * 24 * 60 * 60 * 1000);
}
