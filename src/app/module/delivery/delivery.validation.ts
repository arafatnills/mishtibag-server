import z from "zod";

export const CreateDeliveryZoneZodSchema = z.object({
	name: z.string().trim().min(2, "Zone name is required"),
	nameEn: z.string().trim().optional(),
	charge: z.number().int().min(0, "Delivery charge cannot be negative"),
	isDefault: z.boolean().optional(),
	isActive: z.boolean().optional(),
	sortOrder: z.number().int().optional(),
});

export const UpdateDeliveryZoneZodSchema =
	CreateDeliveryZoneZodSchema.partial();

export const UpdateDistrictDeliveryZodSchema = z.object({
	deliveryZoneId: z.string().uuid().nullable().optional(),
	deliveryChargeOverride: z.number().int().min(0).nullable().optional(),
});

export const DeliveryValidation = {
	CreateDeliveryZoneZodSchema,
	UpdateDeliveryZoneZodSchema,
	UpdateDistrictDeliveryZodSchema,
};
