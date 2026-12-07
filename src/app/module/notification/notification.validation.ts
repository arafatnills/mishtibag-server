import z from "zod";
import { normalizeWhatsAppNumber } from "../../config";
import { optionalBoolean } from "../../utils/zodHelpers";

const ExtraNumbersSchema = z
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
			const clean = normalizeWhatsAppNumber(trimmed);
			if (!clean) {
				ctx.addIssue({
					code: "custom",
					message: `Invalid WhatsApp number: ${trimmed}. Use 01XXXXXXXXX or 8801XXXXXXXXX.`,
				});
				return z.NEVER;
			}
			if (!seen.has(clean)) {
				seen.add(clean);
				normalized.push(clean);
			}
		}

		if (normalized.length > 5) {
			ctx.addIssue({
				code: "custom",
				message: "Maximum 5 extra admin numbers allowed.",
			});
			return z.NEVER;
		}

		return normalized;
	})
	.optional();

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

export const NotificationValidation = {
	UpdateWhatsAppSettingsZodSchema,
};
