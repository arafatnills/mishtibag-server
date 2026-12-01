import z from "zod";

export const CreateBannerZodSchema = z.object({
	title: z.string().trim().min(1, "Banner title is required"),
	subtitle: z.string().trim().optional(),
	imageUrl: z.string().trim().optional(),
	link: z.string().trim().optional(),
	buttonText: z.string().trim().optional(),
	sortOrder: z.number().int().optional(),
	isActive: z.boolean().optional(),
});

export const UpdateBannerZodSchema = CreateBannerZodSchema.partial();

export const BannerValidation = {
	CreateBannerZodSchema,
	UpdateBannerZodSchema,
};
