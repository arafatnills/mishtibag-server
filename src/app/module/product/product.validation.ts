import z from "zod";
import { AvailabilityStatus, UnitType } from "../../../generated/prisma/enums";
import {
	coercedInt,
	nullableDate,
	nullableInt,
	nullableString,
	optionalArray,
	optionalBoolean,
	optionalEmptyString,
	optionalInt,
	optionalNumber,
	optionalString,
	optionalUuid,
} from "../../utils/zodHelpers";

export const VariantInputZodSchema = z.object({
	id: optionalUuid("Invalid variant id"),
	nameBn: z.string().trim().min(1, "Variant Bangla name is required"),
	nameEn: nullableString(),
	sku: nullableString(),
	price: coercedInt(z.number().min(1, "Variant price must be positive")),
	salePrice: nullableInt(z.number().min(1, "Sale price must be positive")),
	stock: optionalInt(z.number().min(0, "Stock cannot be negative")).default(0),
	lowStockThreshold: nullableInt(
		z.number().int().min(1, "Low stock threshold must be positive"),
	),
	isActive: optionalBoolean(),
	sortOrder: optionalInt(),
});

const BaseProductShape = {
	nameBn: z.string().trim().min(1, "Product Bangla name is required"),
	nameEn: z.string().trim().min(1, "Product English name is required"),
	slug: optionalString(),
	shortDescription: nullableString(),
	description: optionalEmptyString().default(""),
	origin: nullableString(),
	unitType: z.enum(UnitType).default(UnitType.KG),
	unitValue: optionalNumber(z.number().positive()).default(1),
	basePrice: coercedInt(z.number().min(1, "Base price must be at least 1 BDT")),
	salePrice: nullableInt(z.number().min(1, "Sale price must be positive")),
	stock: optionalInt(z.number().min(0, "Stock cannot be negative")).default(0),
	lowStockThreshold: nullableInt(
		z.number().int().min(1, "Low stock threshold must be positive"),
	),
	isActive: optionalBoolean(),
	isFeatured: optionalBoolean(),
	sortOrder: optionalInt(),
	availabilityStatus: z.enum(AvailabilityStatus).optional(),
	expectedDeliveryFrom: nullableDate(),
	expectedDeliveryTo: nullableDate(),
	preOrderLimit: nullableInt(
		z.number().int().min(1, "Pre-order limit must be a positive integer"),
	),
	preOrderNote: nullableString(),
	preOrderNoteEn: nullableString(),
	seasonEndsAt: nullableDate(),
	metaTitle: nullableString(),
	metaDescription: nullableString(),
	categoryId: z.string().uuid("Valid categoryId is required"),
	imageUrls: optionalArray(z.string().trim()),
	variants: optionalArray(VariantInputZodSchema),
};

function validateDeliveryDateWindow(
	data: {
		expectedDeliveryFrom?: Date | null;
		expectedDeliveryTo?: Date | null;
	},
	ctx: z.RefinementCtx,
) {
	if (
		data.expectedDeliveryFrom &&
		data.expectedDeliveryTo &&
		data.expectedDeliveryFrom > data.expectedDeliveryTo
	) {
		ctx.addIssue({
			code: "custom",
			path: ["expectedDeliveryFrom"],
			message: "Expected delivery start date must be on or before end date",
		});
	}
}

export const CreateProductZodSchema = z
	.object({
		...BaseProductShape,
		availabilityStatus: z
			.enum(AvailabilityStatus)
			.default(AvailabilityStatus.AVAILABLE),
	})
	.superRefine(validateDeliveryDateWindow);

export const UpdateProductZodSchema = z
	.object(BaseProductShape)
	.partial()
	.superRefine(validateDeliveryDateWindow);

export const ProductValidation = {
	VariantInputZodSchema,
	CreateProductZodSchema,
	UpdateProductZodSchema,
};
