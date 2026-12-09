import z from "zod";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";
import { optionalBoolean, optionalString } from "../../utils/zodHelpers";

export const BookOrderCourierZodSchema = z.object({
	confirmUnverifiedPayment: optionalBoolean(),
	note: optionalString(z.string().max(480)),
});

export const BulkBookCourierZodSchema = z.object({
	orderIds: z
		.array(z.string().uuid("Invalid order ID"))
		.min(1, "Select at least 1 order")
		.max(100, "Maximum 100 orders allowed per bulk booking"),
	confirmUnverifiedPayment: optionalBoolean(),
});

export const UpdateCourierSettingsZodSchema = z.object({
	courierEnabled: z.boolean(),
});

export const CourierPaymentsQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
});

export const CustomerRiskQueryZodSchema = z.object({
	phone: z
		.string()
		.trim()
		.transform(normalizeBdPhone)
		.refine((val) => BD_PHONE_REGEX.test(val), {
			message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)",
		}),
	refresh: z.enum(["true", "false"]).optional(),
});

export const PickupRequestZodSchema = z.object({
	confirm: z.literal(true, {
		message: "Confirmation is required to submit a pickup request",
	}),
	note: optionalString(z.string().max(300)),
});

export const ReturnRequestZodSchema = z.object({
	confirm: z.literal(true, {
		message: "Confirmation is required to submit a return request",
	}),
	reason: optionalString(z.string().max(300)),
});

export const CourierLogsQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(20),
	processingStatus: z.enum(["PROCESSED", "IGNORED", "FAILED"]).optional(),
});

export const CourierValidation = {
	BookOrderCourierZodSchema,
	BulkBookCourierZodSchema,
	UpdateCourierSettingsZodSchema,
	CourierPaymentsQueryZodSchema,
	CourierLogsQueryZodSchema,
	CustomerRiskQueryZodSchema,
	PickupRequestZodSchema,
	ReturnRequestZodSchema,
};
