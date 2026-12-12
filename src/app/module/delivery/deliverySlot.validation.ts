import z from "zod";
import {
	coercedInt,
	nullableInt,
	nullableString,
	optionalBoolean,
} from "../../utils/zodHelpers";

const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const CreateDeliverySlotZodSchema = z.object({
	nameBn: z.string().trim().min(2).max(80),
	nameEn: z.string().trim().min(2).max(80),
	startTime: z.string().trim().regex(TIME_HHMM_REGEX, "Format: HH:MM"),
	endTime: z.string().trim().regex(TIME_HHMM_REGEX, "Format: HH:MM"),
	maxCapacity: nullableInt(z.number().int().min(1).max(10000)),
	sortOrder: coercedInt(z.number().int().min(0)).default(0),
	isActive: optionalBoolean().default(true),
});

export const UpdateDeliverySlotZodSchema = z.object({
	nameBn: z.string().trim().min(2).max(80).optional(),
	nameEn: z.string().trim().min(2).max(80).optional(),
	startTime: z.string().trim().regex(TIME_HHMM_REGEX, "Format: HH:MM").optional(),
	endTime: z.string().trim().regex(TIME_HHMM_REGEX, "Format: HH:MM").optional(),
	maxCapacity: nullableInt(z.number().int().min(1).max(10000)),
	sortOrder: coercedInt(z.number().int().min(0)).optional(),
	isActive: optionalBoolean().optional(),
});

export const CreateBlackoutDateZodSchema = z.object({
	date: z.string().trim().regex(DATE_KEY_REGEX, "Format: YYYY-MM-DD"),
	reasonBn: nullableString(z.string().trim().max(150)),
	reasonEn: nullableString(z.string().trim().max(150)),
});

export const UpdateDeliverySlotSettingsZodSchema = z.object({
	deliverySlotRequired: z.boolean().optional(),
	deliveryMinLeadDays: coercedInt(z.number().int().min(0).max(30)).optional(),
	deliveryMaxAdvanceDays: coercedInt(z.number().int().min(1).max(90)).optional(),
	deliveryCutoffTime: z
		.string()
		.trim()
		.regex(TIME_HHMM_REGEX, "Format: HH:MM")
		.optional(),
	deliveryAllowedWeekdays: z
		.string()
		.trim()
		.regex(/^[0-6](,[0-6])*$/, "Comma-separated 0..6")
		.optional(),
});

export const PublicDeliverySlotsQueryZodSchema = z.object({
	isPreOrder: z.enum(["true", "false"]).optional(),
	preOrderFrom: z.string().trim().optional(),
	preOrderTo: z.string().trim().optional(),
});

export const DeliverySlotValidation = {
	CreateDeliverySlotZodSchema,
	UpdateDeliverySlotZodSchema,
	CreateBlackoutDateZodSchema,
	UpdateDeliverySlotSettingsZodSchema,
	PublicDeliverySlotsQueryZodSchema,
};
