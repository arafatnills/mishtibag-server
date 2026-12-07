import z from "zod";
import {
	nullableString,
	optionalBoolean,
	optionalInt,
	optionalString,
} from "../../utils/zodHelpers";

export const CreateCategoryZodSchema = z.object({
	nameBn: z.string().trim().min(1, "Bangla name is required"),
	nameEn: z.string().trim().min(1, "English name is required"),
	slug: optionalString(),
	description: nullableString(),
	imageUrl: nullableString(),
	isActive: optionalBoolean(),
	sortOrder: optionalInt(),
});

export const UpdateCategoryZodSchema = CreateCategoryZodSchema.partial();

export const CategoryValidation = {
	CreateCategoryZodSchema,
	UpdateCategoryZodSchema,
};
