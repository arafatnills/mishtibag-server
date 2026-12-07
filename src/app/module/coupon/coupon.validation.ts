import z from "zod";
import { DiscountType } from "../../../generated/prisma/enums";
import {
	coercedInt,
	nullableDate,
	nullableInt,
	nullableString,
	optionalBoolean,
	optionalInt,
} from "../../utils/zodHelpers";

export const CreateCouponZodSchema = z.object({
	code: z
		.string()
		.trim()
		.min(2, "Coupon code is required")
		.transform((val) => val.toUpperCase()),
	description: nullableString(),
	discountType: z.enum(DiscountType),
	discountValue: coercedInt(
		z.number().min(1, "Discount value must be positive"),
	),
	minOrderAmount: optionalInt(z.number().min(0)).default(0),
	maxDiscountAmount: nullableInt(z.number().min(1)),
	usageLimit: nullableInt(z.number().min(1)),
	startsAt: nullableDate(),
	endsAt: nullableDate(),
	isActive: optionalBoolean(),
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
