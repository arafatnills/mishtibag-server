import z from "zod";
import {
	coercedInt,
	nullableString,
	nullableUuid,
	optionalBoolean,
} from "../../utils/zodHelpers";

export const CreateBulkTierZodSchema = z.object({
	productId: z.string().uuid("Valid productId is required"),
	variantId: nullableUuid("Invalid variantId"),
	minQty: coercedInt(
		z
			.number()
			.int()
			.min(2, "Minimum quantity for a bulk tier must be at least 2")
			.max(100000),
	),
	unitPrice: coercedInt(
		z.number().int().min(1, "Unit price must be at least 1 BDT"),
	),
	labelBn: nullableString(z.string().trim().max(80)),
	labelEn: nullableString(z.string().trim().max(80)),
	isActive: optionalBoolean().default(true),
});

export const UpdateBulkTierZodSchema = z.object({
	minQty: coercedInt(
		z.number().int().min(2).max(100000),
	).optional(),
	unitPrice: coercedInt(z.number().int().min(1)).optional(),
	labelBn: nullableString(z.string().trim().max(80)),
	labelEn: nullableString(z.string().trim().max(80)),
	isActive: optionalBoolean().optional(),
});

export const ValidateBulkCartZodSchema = z.object({
	items: z
		.array(
			z.object({
				productId: z.string().uuid("Valid productId is required"),
				variantId: nullableUuid("Invalid variantId"),
				quantity: coercedInt(z.number().int().min(1).max(500)),
			}),
		)
		.max(50),
});

export const AdminBulkTierListQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	productId: z.string().uuid().optional(),
	search: z.string().trim().max(120).optional(),
	isActive: z.enum(["true", "false"]).optional(),
});

export const BulkPricingValidation = {
	CreateBulkTierZodSchema,
	UpdateBulkTierZodSchema,
	ValidateBulkCartZodSchema,
	AdminBulkTierListQueryZodSchema,
};
