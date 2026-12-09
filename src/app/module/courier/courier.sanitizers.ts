import type { Prisma } from "../../../generated/prisma/client";

/**
 * Sanitizers & credential redaction for Steadfast Courier integration.
 * Steadfast silently replaces { } ; < > $ with spaces and truncates fields;
 * sanitizing cleanly on our side avoids mismatches and preserves payload clarity.
 */

const STEADFAST_DISALLOWED_CHARS = /[{};<>$]/g;

export function sanitizeSteadfastText(value: unknown, maxLen: number): string {
	const cleaned = String(value ?? "")
		.replace(/[\r\n\t]+/g, " ")
		// biome-ignore lint/suspicious/noControlCharactersInRegex: Explicitly removing control chars before sending to courier API
		.replace(/[\u0000-\u001F\u007F]/g, "")
		.replace(STEADFAST_DISALLOWED_CHARS, " ")
		.replace(/\s+/g, " ")
		.trim();

	if (maxLen > 0 && cleaned.length > maxLen) {
		return cleaned.slice(0, maxLen).trimEnd();
	}
	return cleaned;
}

export function normalizeSteadfastPhone(raw: string): string | null {
	const digits = String(raw ?? "").replace(/\D/g, "");
	if (/^01[3-9]\d{8}$/.test(digits)) {
		return digits;
	}
	if (/^8801[3-9]\d{8}$/.test(digits)) {
		return digits.slice(2);
	}
	return null;
}

export function scrubSteadfastCredentials(
	raw: unknown,
	secrets: { apiKey?: string; secretKey?: string; webhookToken?: string } = {},
): string {
	let text =
		raw instanceof Error
			? raw.message
			: typeof raw === "string"
				? raw
				: String(raw ?? "");

	const secretList = [
		secrets.apiKey,
		secrets.secretKey,
		secrets.webhookToken,
	].filter((s): s is string => typeof s === "string" && s.trim().length >= 4);

	for (const secret of secretList) {
		text = text.split(secret.trim()).join("[REDACTED]");
	}

	// Scrub accidental header dumps like Api-Key: xxx or Secret-Key: xxx
	text = text.replace(
		/(api[-_]?key|secret[-_]?key|authorization|webhook[-_]?token)\s*[:=]\s*[^\s,;]+/gi,
		"$1: [REDACTED]",
	);

	return text;
}

export function truncateJsonSafe(
	payload: unknown,
	maxBytes = 8192,
): Prisma.InputJsonValue | null {
	if (payload === null || payload === undefined) return null;
	try {
		const rawJson = JSON.stringify(payload, (key, val) => {
			if (
				/^(api[-_]?key|secret[-_]?key|authorization|webhook[-_]?token|password|access[-_]?token|token|secret)$/i.test(
					key,
				)
			) {
				return "[REDACTED]";
			}
			return val;
		});
		if (!rawJson) return null;
		if (Buffer.byteLength(rawJson, "utf8") <= maxBytes) {
			return JSON.parse(rawJson) as Prisma.InputJsonValue;
		}
		return {
			truncated: true,
			bytes: Buffer.byteLength(rawJson, "utf8"),
			preview: rawJson.slice(0, Math.max(512, maxBytes - 256)),
		};
	} catch {
		return {
			truncated: true,
			preview: sanitizeSteadfastText(payload, 1000),
		};
	}
}
