import z from "zod";
import { DiscountType } from "../../../generated/prisma/enums";

export const CreateCouponZodSchema = z.object({
	code: z
		.string()
		.trim()
		.min(2, "Coupon code is required")
		.transform((val) => val.toUpperCase()),
	description: z.string().trim().optional(),
	discountType: z.enum(DiscountType),
	discountValue: z.number().int().min(1, "Discount value must be positive"),
	minOrderAmount: z.number().int().min(0).default(0),
	maxDiscountAmount: z.number().int().min(1).nullable().optional(),
	usageLimit: z.number().int().min(1).nullable().optional(),
	startsAt: z.coerce.date().nullable().optional(),
	endsAt: z.coerce.date().nullable().optional(),
	isActive: z.boolean().optional(),
});

export const UpdateCouponZodSchema = CreateCouponZodSchema.partial();

export const ValidateCouponZodSchema = z.object({
	code: z
		.string()
		.trim()
		.min(1, "Coupon code is required")
		.transform((val) => val.toUpperCase()),
	subtotal: z.number().int().min(0),
});

export const CouponValidation = {
	CreateCouponZodSchema,
	UpdateCouponZodSchema,
	ValidateCouponZodSchema,
};
