import z from "zod";

export const UpdateSiteSettingZodSchema = z.object({
	shopName: z.string().trim().min(1).optional(),
	tagline: z.string().trim().optional(),
	logoUrl: z.string().trim().optional(),
	phone: z.string().trim().optional(),
	whatsapp: z.string().trim().optional(),
	email: z.string().trim().optional(),
	address: z.string().trim().optional(),
	facebookUrl: z.string().trim().optional(),
	youtubeUrl: z.string().trim().optional(),
	bkashNumber: z.string().trim().optional(),
	bkashAccountType: z.enum(["Personal", "Merchant", "Agent"]).optional(),
	bkashInstructions: z.string().trim().optional(),
	codNote: z.string().trim().optional(),
	announcementText: z.string().trim().optional(),
	announcementActive: z.boolean().optional(),
	footerText: z.string().trim().optional(),
	freeDeliveryThreshold: z.number().int().min(0).optional(),
	lowStockThreshold: z.number().int().min(1).optional(),
	metaTitle: z.string().trim().optional(),
	metaDescription: z.string().trim().optional(),
});

export const SettingValidation = {
	UpdateSiteSettingZodSchema,
};
