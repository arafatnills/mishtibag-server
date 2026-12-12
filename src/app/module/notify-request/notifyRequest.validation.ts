import z from "zod";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";

export const CreateNotifyRequestZodSchema = z.object({
	productId: z.string().uuid("Invalid productId"),
	variantId: z.string().uuid("Invalid variantId").nullable().optional(),
	phone: z
		.string()
		.trim()
		.transform(normalizeBdPhone)
		.refine((val) => BD_PHONE_REGEX.test(val), {
			message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন 017XXXXXXXX)",
		}),
	name: z.preprocess(
		(val) => (typeof val === "string" ? val.trim() || undefined : val),
		z.string().max(80, "Name is too long").nullable().optional(),
	),
	channel: z.enum(["WHATSAPP", "CALL", "SMS"]).default("WHATSAPP"),
	language: z.enum(["bn", "en"]).default("bn"),
});

export const NotifyProductCustomersZodSchema = z.object({
	variantId: z.string().uuid("Invalid variantId").nullable().optional(),
	sendWhatsapp: z.boolean().default(true),
});

export const UpdateNotifyRequestStatusZodSchema = z.object({
	status: z.enum(["PENDING", "NOTIFIED", "CANCELLED"]),
});

export const UpdateNotifySettingsZodSchema = z.object({
	notifyAllowOutOfStock: z.boolean().optional(),
	notifyTemplateBn: z.string().trim().min(5).max(600).optional(),
	notifyTemplateEn: z.string().trim().min(5).max(600).optional(),
});

export const AdminNotifyListQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	productId: z.string().uuid().optional(),
	status: z.enum(["PENDING", "NOTIFIED", "CANCELLED"]).optional(),
	channel: z.enum(["WHATSAPP", "CALL", "SMS"]).optional(),
	search: z.string().trim().max(80).optional(),
	dateFrom: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.optional(),
	dateTo: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.optional(),
});

export const AdminNotifySummaryQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	status: z.enum(["PENDING", "ALL"]).default("PENDING"),
	search: z.string().trim().max(80).optional(),
});

export const NotifyRequestValidation = {
	CreateNotifyRequestZodSchema,
	NotifyProductCustomersZodSchema,
	UpdateNotifyRequestStatusZodSchema,
	UpdateNotifySettingsZodSchema,
	AdminNotifyListQueryZodSchema,
	AdminNotifySummaryQueryZodSchema,
};
