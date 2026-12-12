import z from "zod";

export const SearchSuggestQueryZodSchema = z.object({
	q: z.string().trim().min(1, "Search query required").max(80),
	limit: z.coerce.number().int().min(1).max(12).default(8),
});

export const FbtQueryZodSchema = z
	.object({
		productId: z.string().uuid().optional(),
		productIds: z.string().trim().max(600).optional(),
		limit: z.coerce.number().int().min(1).max(8).default(4),
	})
	.refine((d) => Boolean(d.productId || d.productIds), {
		message: "productId or productIds is required",
	});

export const ValidateRecentZodSchema = z.object({
	ids: z
		.array(z.string().uuid("Invalid product id"))
		.max(12, "Maximum 12 product IDs allowed"),
});

export const AdminRecommendationListQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(15),
	search: z.string().trim().max(80).optional(),
});

export const UpsertFbtOverrideZodSchema = z
	.object({
		productId: z.string().uuid("Invalid productId"),
		relatedProductId: z.string().uuid("Invalid relatedProductId"),
		isPinned: z.boolean().default(true),
		isExcluded: z.boolean().default(false),
		sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
	})
	.refine((d) => d.productId !== d.relatedProductId, {
		message: "A product cannot be recommended with itself",
		path: ["relatedProductId"],
	});

export const UpdateRecommendationSettingsZodSchema = z.object({
	fbtLookbackDays: z.coerce.number().int().min(7).max(730).optional(),
	fbtMaxItems: z.coerce.number().int().min(2).max(8).optional(),
});

export const RecommendationValidation = {
	SearchSuggestQueryZodSchema,
	FbtQueryZodSchema,
	ValidateRecentZodSchema,
	AdminRecommendationListQueryZodSchema,
	UpsertFbtOverrideZodSchema,
	UpdateRecommendationSettingsZodSchema,
};
