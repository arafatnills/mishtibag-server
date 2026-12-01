import z from "zod";

export const CreateCategoryZodSchema = z.object({
	nameBn: z.string().trim().min(1, "Bangla name is required"),
	nameEn: z.string().trim().min(1, "English name is required"),
	slug: z.string().trim().optional(),
	description: z.string().trim().optional(),
	imageUrl: z.string().trim().optional(),
	isActive: z.boolean().optional(),
	sortOrder: z.number().int().optional(),
});

export const UpdateCategoryZodSchema = CreateCategoryZodSchema.partial();

export const CategoryValidation = {
	CreateCategoryZodSchema,
	UpdateCategoryZodSchema,
};
