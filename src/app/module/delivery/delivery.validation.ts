import z from "zod";
import {
	coercedInt,
	nullableInt,
	nullableString,
	nullableUuid,
	optionalBoolean,
	optionalInt,
} from "../../utils/zodHelpers";

export const CreateDeliveryZoneZodSchema = z.object({
	name: z.string().trim().min(2, "Zone name is required"),
	nameEn: nullableString(),
	charge: coercedInt(z.number().min(0, "Delivery charge cannot be negative")),
	isDefault: optionalBoolean(),
	isActive: optionalBoolean(),
	sortOrder: optionalInt(),
});

export const UpdateDeliveryZoneZodSchema =
	CreateDeliveryZoneZodSchema.partial();

export const UpdateDistrictDeliveryZodSchema = z.object({
	deliveryZoneId: nullableUuid("Invalid deliveryZoneId"),
	deliveryChargeOverride: nullableInt(z.number().min(0)),
});

export const DeliveryValidation = {
	CreateDeliveryZoneZodSchema,
	UpdateDeliveryZoneZodSchema,
	UpdateDistrictDeliveryZodSchema,
};
