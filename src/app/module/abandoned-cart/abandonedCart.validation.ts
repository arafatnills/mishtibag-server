import z from "zod";
import { AbandonedCartStatus } from "../../../generated/prisma/enums";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";

const optionalTrimmed = (maxLen: number) =>
	z.preprocess((val) => {
		if (val === null || val === undefined) return undefined;
		const s = String(val).trim();
		return s === "" ? undefined : s;
	}, z.string().max(maxLen).optional());

const nullableTrimmed = (maxLen: number) =>
	z.preprocess((val) => {
		if (val === undefined) return undefined;
		if (val === null) return null;
		const s = String(val).trim();
		return s === "" ? null : s;
	}, z.string().max(maxLen).nullable().optional());

export const UpsertAbandonedCartZodSchema = z.object({
	clientToken: z
		.string()
		.trim()
		.min(8, "Invalid clientToken")
		.max(80, "Invalid clientToken"),
	phone: z
		.string()
		.trim()
		.transform(normalizeBdPhone)
		.refine((val) => BD_PHONE_REGEX.test(val), {
			message: "Invalid Bangladeshi mobile number (expected 01XXXXXXXXX)",
		}),
	name: optionalTrimmed(100),
	districtName: optionalTrimmed(80),
	thanaName: optionalTrimmed(80),
	language: z.enum(["bn", "en"]).default("bn"),
	utmSource: optionalTrimmed(120),
	items: z
		.array(
			z.object({
				productId: z.string().uuid("Invalid productId"),
				variantId: z.string().uuid().nullable().optional(),
				quantity: z.number().int().min(1).max(500),
			}),
		)
		.max(30, "Too many cart items"),
});

export const AbandonedCartQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	search: z.string().trim().max(100).optional(),
	status: z.enum(AbandonedCartStatus).optional(),
	dateFrom: z.string().trim().max(40).optional(),
	dateTo: z.string().trim().max(40).optional(),
	minTotal: z.preprocess(
		(v) => (v === "" || v === undefined || v === null ? undefined : v),
		z.coerce.number().int().min(0).optional(),
	),
	sortBy: z
		.enum(["lastActivityAt", "subtotal", "createdAt"])
		.default("lastActivityAt"),
	sortOrder: z.enum(["asc", "desc"]).default("desc"),
	includeInProgress: z.preprocess(
		(v) => v === "true" || v === true,
		z.boolean().optional(),
	),
});

export const UpdateAbandonedCartZodSchema = z
	.object({
		status: z.enum(["ACTIVE", "CONTACTED", "EXPIRED"]).optional(),
		adminNote: nullableTrimmed(500),
	})
	.refine((data) => data.status !== undefined || data.adminNote !== undefined, {
		message: "At least one update field is required",
	});

export const BulkDeleteAbandonedCartZodSchema = z.object({
	confirm: z.literal(true),
	mode: z.enum(["expired", "filtered"]).default("expired"),
	status: z.enum(AbandonedCartStatus).optional(),
	search: z.string().trim().max(100).optional(),
	dateFrom: z.string().trim().max(40).optional(),
	dateTo: z.string().trim().max(40).optional(),
	minTotal: z.coerce.number().int().min(0).optional(),
});

export const AbandonedCartValidation = {
	UpsertAbandonedCartZodSchema,
	AbandonedCartQueryZodSchema,
	UpdateAbandonedCartZodSchema,
	BulkDeleteAbandonedCartZodSchema,
};
