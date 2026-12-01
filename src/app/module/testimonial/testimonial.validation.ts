import z from "zod";

export const CreateTestimonialZodSchema = z.object({
	name: z.string().trim().min(2, "Customer name is required"),
	location: z.string().trim().optional(),
	content: z.string().trim().min(5, "Review content is required"),
	rating: z.number().int().min(1).max(5).default(5),
	imageUrl: z.string().trim().optional(),
	isActive: z.boolean().optional(),
	sortOrder: z.number().int().optional(),
});

export const UpdateTestimonialZodSchema = CreateTestimonialZodSchema.partial();

export const TestimonialValidation = {
	CreateTestimonialZodSchema,
	UpdateTestimonialZodSchema,
};
