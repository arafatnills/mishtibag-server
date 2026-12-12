import z from "zod";
import { FlashDiscountType } from "../../../generated/prisma/enums";
import {
	coercedInt,
	nullableDate,
	nullableInt,
	nullableString,
	nullableUuid,
	optionalBoolean,
} from "../../utils/zodHelpers";

const BundleItemInputSchema = z.object({
	productId: z.string().uuid("Valid productId is required"),
	variantId: nullableUuid("Invalid variantId"),
	quantity: coercedInt(z.number().int().min(1).max(100)),
});

export const CreateBundleZodSchema = z
	.object({
		nameBn: z.string().trim().min(2).max(120),
		nameEn: z.string().trim().min(2).max(120),
		slug: z
			.string()
			.trim()
			.max(140)
			.optional()
			.transform((v) => (v === "" ? undefined : v)),
		descriptionBn: nullableString(z.string().trim().max(1500)),
		descriptionEn: nullableString(z.string().trim().max(1500)),
		imageUrl: nullableString(z.string().trim().max(500)),
		bundlePrice: coercedInt(z.number().int().min(1)),
		isActive: optionalBoolean().default(true),
		isFeatured: optionalBoolean().default(false),
		sortOrder: coercedInt(z.number().int().min(0)).default(0),
		startsAt: nullableDate(),
		endsAt: nullableDate(),
		items: z
			.array(BundleItemInputSchema)
			.min(1, "বান্ডেলে কমপক্ষে ১টি পণ্য থাকতে হবে")
			.max(20),
	})
	.superRefine((data, ctx) => {
		if (data.startsAt && data.endsAt && data.startsAt >= data.endsAt) {
			ctx.addIssue({
				code: "custom",
				path: ["endsAt"],
				message: "শেষ হওয়ার সময় শুরুর সময়ের পরে হতে হবে",
			});
		}
	});

export const UpdateBundleZodSchema = z
	.object({
		nameBn: z.string().trim().min(2).max(120).optional(),
		nameEn: z.string().trim().min(2).max(120).optional(),
		slug: z.string().trim().min(2).max(140).optional(),
		descriptionBn: nullableString(z.string().trim().max(1500)),
		descriptionEn: nullableString(z.string().trim().max(1500)),
		imageUrl: nullableString(z.string().trim().max(500)),
		removeImage: optionalBoolean().optional(),
		bundlePrice: coercedInt(z.number().int().min(1)).optional(),
		isActive: optionalBoolean().optional(),
		isFeatured: optionalBoolean().optional(),
		sortOrder: coercedInt(z.number().int().min(0)).optional(),
		startsAt: nullableDate(),
		endsAt: nullableDate(),
		items: z.array(BundleItemInputSchema).min(1).max(20).optional(),
	})
	.superRefine((data, ctx) => {
		if (data.startsAt && data.endsAt && data.startsAt >= data.endsAt) {
			ctx.addIssue({
				code: "custom",
				path: ["endsAt"],
				message: "শেষ হওয়ার সময় শুরুর সময়ের পরে হতে হবে",
			});
		}
	});

export const CreateFlashSaleZodSchema = z
	.object({
		titleBn: z.string().trim().min(2).max(120),
		titleEn: nullableString(z.string().trim().max(120)),
		badgeTextBn: nullableString(z.string().trim().max(60)),
		badgeTextEn: nullableString(z.string().trim().max(60)),
		productId: nullableUuid("Invalid productId"),
		variantId: nullableUuid("Invalid variantId"),
		bundleId: nullableUuid("Invalid bundleId"),
		discountType: z.enum(FlashDiscountType),
		discountValue: coercedInt(z.number().int().min(1)),
		maxQuantity: nullableInt(z.number().int().min(1)),
		startsAt: z.coerce.date(),
		endsAt: z.coerce.date(),
		isActive: optionalBoolean().default(true),
		sortOrder: coercedInt(z.number().int().min(0)).default(0),
	})
	.superRefine((data, ctx) => {
		const hasProduct = Boolean(data.productId);
		const hasBundle = Boolean(data.bundleId);
		if (hasProduct === hasBundle) {
			ctx.addIssue({
				code: "custom",
				path: ["productId"],
				message: "যেকোনো একটি পণ্য অথবা বান্ডেল নির্বাচন করুন (দুটো একসাথে নয়)",
			});
		}
		if (hasBundle && data.variantId) {
			ctx.addIssue({
				code: "custom",
				path: ["variantId"],
				message: "বান্ডেল ফ্ল্যাশ সেলে ভ্যারিয়েন্ট প্রযোজ্য নয়",
			});
		}
		if (
			data.discountType === FlashDiscountType.PERCENT &&
			data.discountValue > 95
		) {
			ctx.addIssue({
				code: "custom",
				path: ["discountValue"],
				message: "শতকরা ছাড় সর্বোচ্চ ৯৫% হতে পারে",
			});
		}
		if (data.startsAt >= data.endsAt) {
			ctx.addIssue({
				code: "custom",
				path: ["endsAt"],
				message: "ফ্ল্যাশ সেল শেষের সময় শুরুর পরে হতে হবে",
			});
		}
	});

export const UpdateFlashSaleZodSchema = z
	.object({
		titleBn: z.string().trim().min(2).max(120).optional(),
		titleEn: nullableString(z.string().trim().max(120)),
		badgeTextBn: nullableString(z.string().trim().max(60)),
		badgeTextEn: nullableString(z.string().trim().max(60)),
		discountType: z.enum(FlashDiscountType).optional(),
		discountValue: coercedInt(z.number().int().min(1)).optional(),
		maxQuantity: nullableInt(z.number().int().min(1)),
		startsAt: z.coerce.date().optional(),
		endsAt: z.coerce.date().optional(),
		isActive: optionalBoolean().optional(),
		sortOrder: coercedInt(z.number().int().min(0)).optional(),
	})
	.superRefine((data, ctx) => {
		if (
			data.discountType === FlashDiscountType.PERCENT &&
			data.discountValue !== undefined &&
			data.discountValue > 95
		) {
			ctx.addIssue({
				code: "custom",
				path: ["discountValue"],
				message: "শতকরা ছাড় সর্বোচ্চ ৯৫% হতে পারে",
			});
		}
		if (data.startsAt && data.endsAt && data.startsAt >= data.endsAt) {
			ctx.addIssue({
				code: "custom",
				path: ["endsAt"],
				message: "ফ্ল্যাশ সেল শেষের সময় শুরুর পরে হতে হবে",
			});
		}
	});

export const UpdateStackingSettingsZodSchema = z.object({
	allowFlashSaleWithCoupon: z.boolean().optional(),
	allowFlashSaleWithTier: z.boolean().optional(),
	allowFlashSaleWithOffer: z.boolean().optional(),
	allowBundleWithCoupon: z.boolean().optional(),
});

export const BundleListQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(12),
	search: z.string().trim().max(120).optional(),
	isActive: z.enum(["true", "false"]).optional(),
});

export const FlashSaleListQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(20),
	status: z.enum(["all", "active", "scheduled", "ended"]).default("all"),
	search: z.string().trim().max(120).optional(),
});

export const BundleFlashValidation = {
	CreateBundleZodSchema,
	UpdateBundleZodSchema,
	CreateFlashSaleZodSchema,
	UpdateFlashSaleZodSchema,
	UpdateStackingSettingsZodSchema,
	BundleListQueryZodSchema,
	FlashSaleListQueryZodSchema,
};
