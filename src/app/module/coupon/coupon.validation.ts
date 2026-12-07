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

const CouponBaseShape = {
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
	minOrderAmount: optionalInt(z.number().min(0)),
	maxDiscountAmount: nullableInt(z.number().min(1)),
	usageLimit: nullableInt(z.number().min(1)),
	startsAt: nullableDate(),
	endsAt: nullableDate(),
	isActive: optionalBoolean(),
};

export const CreateCouponZodSchema = z.object({
	...CouponBaseShape,
	minOrderAmount: optionalInt(z.number().min(0)).default(0),
	usageLimit: nullableInt(z.number().min(1)).default(1),
});

export const UpdateCouponZodSchema = z.object(CouponBaseShape).partial();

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
