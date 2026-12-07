import z from "zod";
import {
	nullableString,
	optionalBoolean,
	optionalInt,
} from "../../utils/zodHelpers";

export const CreateTestimonialZodSchema = z.object({
	name: z.string().trim().min(2, "Customer name is required"),
	nameEn: nullableString(),
	location: nullableString(),
	locationEn: nullableString(),
	content: z.string().trim().min(5, "Review content is required"),
	contentEn: nullableString(),
	rating: optionalInt(z.number().min(1).max(5)).default(5),
	imageUrl: nullableString(),
	isActive: optionalBoolean(),
	sortOrder: optionalInt(),
});

export const UpdateTestimonialZodSchema = CreateTestimonialZodSchema.partial();

export const TestimonialValidation = {
	CreateTestimonialZodSchema,
	UpdateTestimonialZodSchema,
};
