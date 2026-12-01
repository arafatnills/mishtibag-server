import z from "zod";

export const CreateOfferZodSchema = z.object({
	title: z.string().trim().min(2, "Offer title is required"),
	titleEn: z.string().trim().optional(),
	description: z.string().trim().optional(),
	buyQuantity: z.number().int().min(1, "Buy quantity must be at least 1"),
	freeQuantity: z.number().int().min(1, "Free quantity must be at least 1"),
	startsAt: z.coerce.date().nullable().optional(),
	endsAt: z.coerce.date().nullable().optional(),
	isActive: z.boolean().optional(),
	productId: z.string().uuid("Valid productId is required"),
	variantId: z.string().uuid().nullable().optional(),
});

export const UpdateOfferZodSchema = CreateOfferZodSchema.partial();

export const OfferValidation = {
	CreateOfferZodSchema,
	UpdateOfferZodSchema,
};
