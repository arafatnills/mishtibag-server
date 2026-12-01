import z from "zod";
import { UnitType } from "../../../generated/prisma/enums";

export const VariantInputZodSchema = z.object({
	id: z.string().uuid().optional(),
	nameBn: z.string().trim().min(1, "Variant Bangla name is required"),
	nameEn: z.string().trim().optional(),
	sku: z.string().trim().optional(),
	price: z.number().int().min(1, "Variant price must be positive"),
	salePrice: z.number().int().min(1).nullable().optional(),
	stock: z.number().int().min(0, "Stock cannot be negative").default(0),
	isActive: z.boolean().optional(),
	sortOrder: z.number().int().optional(),
});

export const CreateProductZodSchema = z.object({
	nameBn: z.string().trim().min(1, "Product Bangla name is required"),
	nameEn: z.string().trim().min(1, "Product English name is required"),
	slug: z.string().trim().optional(),
	shortDescription: z.string().trim().optional(),
	description: z.string().optional(),
	origin: z.string().trim().optional(),
	unitType: z.enum(UnitType).default(UnitType.KG),
	unitValue: z.number().positive().default(1),
	basePrice: z.number().int().min(1, "Base price must be at least 1 BDT"),
	salePrice: z.number().int().min(1).nullable().optional(),
	stock: z.number().int().min(0).default(0),
	isActive: z.boolean().optional(),
	isFeatured: z.boolean().optional(),
	sortOrder: z.number().int().optional(),
	metaTitle: z.string().trim().optional(),
	metaDescription: z.string().trim().optional(),
	categoryId: z.string().uuid("Valid categoryId is required"),
	imageUrls: z.array(z.string().trim()).optional(),
	variants: z.array(VariantInputZodSchema).optional(),
});

export const UpdateProductZodSchema = CreateProductZodSchema.partial();

export const ProductValidation = {
	VariantInputZodSchema,
	CreateProductZodSchema,
	UpdateProductZodSchema,
};
