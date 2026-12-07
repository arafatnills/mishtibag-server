import z from "zod";
import { UnitType } from "../../../generated/prisma/enums";
import {
	coercedInt,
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
	isActive: optionalBoolean(),
	sortOrder: optionalInt(),
});

export const CreateProductZodSchema = z.object({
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
	isActive: optionalBoolean(),
	isFeatured: optionalBoolean(),
	sortOrder: optionalInt(),
	metaTitle: nullableString(),
	metaDescription: nullableString(),
	categoryId: z.string().uuid("Valid categoryId is required"),
	imageUrls: optionalArray(z.string().trim()),
	variants: optionalArray(VariantInputZodSchema),
});

export const UpdateProductZodSchema = CreateProductZodSchema.partial();

export const ProductValidation = {
	VariantInputZodSchema,
	CreateProductZodSchema,
	UpdateProductZodSchema,
};
