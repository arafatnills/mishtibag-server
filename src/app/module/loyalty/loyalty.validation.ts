import z from "zod";
import { LoyaltyTxType, ReferralStatus } from "../../../generated/prisma/enums";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";

const bdPhoneZod = z
	.string()
	.trim()
	.transform(normalizeBdPhone)
	.refine((val) => BD_PHONE_REGEX.test(val), {
		message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)",
	});

const orderNumberZod = z
	.string()
	.trim()
	.transform((v) => v.toUpperCase())
	.refine((v) => /^MB-\d{4}-\d{6}$/.test(v), {
		message: "সঠিক অর্ডার নম্বর দিন (যেমন: MB-2026-000001)",
	});

export const CheckLoyaltyZodSchema = z.object({
	phone: bdPhoneZod,
	orderNumber: orderNumberZod,
});

export const ValidateReferralZodSchema = z.object({
	code: z
		.string()
		.trim()
		.min(4, "সঠিক রেফারেল কোড দিন")
		.max(24, "রেফারেল কোডটি খুব দীর্ঘ")
		.transform((v) => v.toUpperCase()),
	phone: z.preprocess(
		(val) => {
			if (val === null || val === undefined) return undefined;
			if (typeof val === "string") {
				const t = val.trim();
				return t === "" ? undefined : normalizeBdPhone(t);
			}
			return val;
		},
		z
			.string()
			.refine((val) => BD_PHONE_REGEX.test(val), {
				message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন",
			})
			.optional(),
	),
	couponApplied: z
		.union([z.boolean(), z.enum(["true", "false"])])
		.optional()
		.transform((v) => v === true || v === "true"),
});

export const AdminAdjustLoyaltyZodSchema = z.object({
	phone: bdPhoneZod,
	points: z.coerce
		.number()
		.int("পয়েন্ট অবশ্যই পূর্ণসংখ্যা হতে হবে")
		.refine((val) => val !== 0 && Math.abs(val) <= 100000, {
			message: "পয়েন্ট ১ থেকে ১,০০,০০০ এর মধ্যে (ধনাত্মক বা ঋণাত্মক) হতে হবে",
		}),
	reason: z
		.string()
		.trim()
		.min(5, "অ্যাডজাস্টমেন্টের কারণ কমপক্ষে ৫ অক্ষরের হতে হবে")
		.max(300, "কারণ সর্বোচ্চ ৩০০ অক্ষরের হতে হবে"),
});

export const UpdateLoyaltySettingsZodSchema = z.object({
	loyaltyEarnBdtPerPoint: z.coerce.number().int().min(1).max(100000),
	loyaltyEarnPointsPerUnit: z.coerce.number().int().min(0).max(1000),
	loyaltyRedeemPointValueBdt: z.coerce.number().int().min(1).max(1000),
	loyaltyMaxRedeemPct: z.coerce.number().int().min(0).max(100),
	loyaltyMinOrderForRedeem: z.coerce.number().int().min(0).max(1000000),
	loyaltyPointsExpiryDays: z.coerce.number().int().min(0).max(3650),
	referralDiscountAmount: z.coerce.number().int().min(0).max(50000),
	referralBonusPoints: z.coerce.number().int().min(0).max(50000),
	loyaltyAllowWithCoupon: z.boolean(),
});

export const AdminLoyaltyAccountsQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	search: z.string().trim().max(40).optional(),
});

export const AdminLoyaltyTransactionsQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	search: z.string().trim().max(40).optional(),
	type: z.enum(LoyaltyTxType).optional(),
});

export const AdminLoyaltyReferralsQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	search: z.string().trim().max(40).optional(),
	status: z.enum(ReferralStatus).optional(),
});

export const LoyaltyValidation = {
	CheckLoyaltyZodSchema,
	ValidateReferralZodSchema,
	AdminAdjustLoyaltyZodSchema,
	UpdateLoyaltySettingsZodSchema,
	AdminLoyaltyAccountsQueryZodSchema,
	AdminLoyaltyTransactionsQueryZodSchema,
	AdminLoyaltyReferralsQueryZodSchema,
};
