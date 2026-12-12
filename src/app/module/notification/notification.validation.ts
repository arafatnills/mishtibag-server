import z from "zod";
import { normalizeTelegramChatId, normalizeWhatsAppNumber } from "../../config";
import { optionalBoolean, optionalInt } from "../../utils/zodHelpers";
import { ALL_SUMMARY_SECTIONS } from "./summary.service";

function createNormalizedListSchema(
	normalizer: (raw: string) => string | null,
	invalidMessage: (raw: string) => string,
	maxMessage: string,
	maxCount = 5,
) {
	return z
		.union([z.array(z.string()), z.string()])
		.transform((val, ctx) => {
			const rawList = Array.isArray(val)
				? val
				: val
						.split(",")
						.map((s) => s.trim())
						.filter(Boolean);

			const normalized: string[] = [];
			const seen = new Set<string>();

			for (const raw of rawList) {
				const trimmed = raw.trim();
				if (!trimmed) continue;
				const clean = normalizer(trimmed);
				if (!clean) {
					ctx.addIssue({
						code: "custom",
						message: invalidMessage(trimmed),
					});
					return z.NEVER;
				}
				if (!seen.has(clean)) {
					seen.add(clean);
					normalized.push(clean);
				}
			}

			if (normalized.length > maxCount) {
				ctx.addIssue({
					code: "custom",
					message: maxMessage,
				});
				return z.NEVER;
			}

			return normalized;
		})
		.optional();
}

const ExtraNumbersSchema = createNormalizedListSchema(
	normalizeWhatsAppNumber,
	(trimmed) =>
		`Invalid WhatsApp number: ${trimmed}. Use 01XXXXXXXXX or 8801XXXXXXXXX.`,
	"Maximum 5 extra admin numbers allowed.",
);

const ExtraChatIdsSchema = createNormalizedListSchema(
	normalizeTelegramChatId,
	(trimmed) =>
		`Invalid Telegram chat ID: ${trimmed}. Use numeric chat ID (e.g. 123456789 or -1001234567890).`,
	"Maximum 5 extra Telegram chat IDs allowed.",
);

export const UpdateWhatsAppSettingsZodSchema = z
	.object({
		whatsappAlertsEnabled: optionalBoolean(),
		whatsappExtraNumbers: ExtraNumbersSchema,
	})
	.refine(
		(data) =>
			data.whatsappAlertsEnabled !== undefined ||
			data.whatsappExtraNumbers !== undefined,
		{
			message: "At least one setting field must be provided.",
		},
	);

export const UpdateTelegramSettingsZodSchema = z
	.object({
		telegramAlertsEnabled: optionalBoolean(),
		telegramExtraChatIds: ExtraChatIdsSchema,
	})
	.refine(
		(data) =>
			data.telegramAlertsEnabled !== undefined ||
			data.telegramExtraChatIds !== undefined,
		{
			message: "At least one setting field must be provided.",
		},
	);

export const UpdateSummarySettingsZodSchema = z
	.object({
		dailySummaryEnabled: optionalBoolean(),
		lowStockAlertsEnabled: optionalBoolean(),
		defaultLowStockThreshold: optionalInt(z.number().int().min(1).max(1000)),
		dailySummaryIncludeSections: z
			.array(z.enum(ALL_SUMMARY_SECTIONS))
			.min(1)
			.optional(),
	})
	.refine(
		(data) =>
			data.dailySummaryEnabled !== undefined ||
			data.lowStockAlertsEnabled !== undefined ||
			data.defaultLowStockThreshold !== undefined ||
			data.dailySummaryIncludeSections !== undefined,
		{
			message: "At least one summary setting field must be provided.",
		},
	);

export const SendDailySummaryNowZodSchema = z.object({
	date: z
		.string()
		.trim()
		.regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
		.optional(),
});

export const NotificationValidation = {
	UpdateWhatsAppSettingsZodSchema,
	UpdateTelegramSettingsZodSchema,
	UpdateSummarySettingsZodSchema,
	SendDailySummaryNowZodSchema,
};
