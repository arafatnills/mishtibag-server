import z from "zod";
import {
	nullableString,
	optionalBoolean,
	optionalEmptyString,
	optionalInt,
	optionalString,
} from "../../utils/zodHelpers";

export const UpdateSiteSettingZodSchema = z.object({
	shopName: optionalString(z.string().min(1)),
	shopNameEn: nullableString(),
	tagline: optionalEmptyString(),
	taglineEn: nullableString(),
	logoUrl: optionalEmptyString(),
	phone: optionalEmptyString(),
	whatsapp: optionalEmptyString(),
	email: optionalEmptyString(),
	address: optionalEmptyString(),
	addressEn: nullableString(),
	facebookUrl: optionalEmptyString(),
	youtubeUrl: optionalEmptyString(),
	bkashNumber: optionalEmptyString(),
	bkashAccountType: z.preprocess(
		(val) => (val === null || val === "" ? undefined : val),
		z.enum(["Personal", "Merchant", "Agent"]).optional(),
	),
	bkashInstructions: optionalEmptyString(),
	bkashInstructionsEn: nullableString(),
	codNote: optionalEmptyString(),
	codNoteEn: nullableString(),
	announcementText: optionalEmptyString(),
	announcementTextEn: nullableString(),
	announcementActive: optionalBoolean(),
	footerText: optionalEmptyString(),
	footerTextEn: nullableString(),
	freeDeliveryThreshold: optionalInt(z.number().min(0)),
	lowStockThreshold: optionalInt(z.number().min(1)),
	bannerAutoplayEnabled: optionalBoolean(),
	bannerAutoplaySeconds: optionalInt(z.number().min(2).max(10)),
	metaTitle: optionalEmptyString(),
	metaDescription: optionalEmptyString(),
	notifyAllowOutOfStock: optionalBoolean(),
	notifyTemplateBn: optionalString(z.string().min(1).max(600)),
	notifyTemplateEn: optionalString(z.string().min(1).max(600)),
	giftWrapEnabled: optionalBoolean(),
	giftWrapFee: optionalInt(z.number().min(0).max(5000)),
	giftWrapLabelBn: optionalString(z.string().min(1).max(80)),
	giftWrapLabelEn: optionalString(z.string().min(1).max(80)),
});

export const SettingValidation = {
	UpdateSiteSettingZodSchema,
};
