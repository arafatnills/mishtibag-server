import z from "zod";
import {
	coercedInt,
	nullableDate,
	nullableString,
	nullableUuid,
	optionalBoolean,
} from "../../utils/zodHelpers";

export const CreateOfferZodSchema = z.object({
	title: z.string().trim().min(2, "Offer title is required"),
	titleEn: nullableString(),
	description: nullableString(),
	buyQuantity: coercedInt(z.number().min(1, "Buy quantity must be at least 1")),
	freeQuantity: coercedInt(
		z.number().min(1, "Free quantity must be at least 1"),
	),
	startsAt: nullableDate(),
	endsAt: nullableDate(),
	isActive: optionalBoolean(),
	productId: z.string().uuid("Valid productId is required"),
	variantId: nullableUuid("Invalid variantId"),
});

export const UpdateOfferZodSchema = CreateOfferZodSchema.partial();

export const OfferValidation = {
	CreateOfferZodSchema,
	UpdateOfferZodSchema,
};
