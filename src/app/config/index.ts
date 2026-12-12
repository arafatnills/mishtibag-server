import crypto from "node:crypto";
import dotenv from "dotenv";
import path from "path";
import z from "zod";

// Only load local .env outside Vercel/production so deployed bundles never read a local .env
if (!process.env.VERCEL && process.env.NODE_ENV !== "production") {
	dotenv.config({ path: path.join(process.cwd(), ".env") });
}

// Validate env at startup so a missing variable fails fast instead of at first use
const EnvZodSchema = z.object({
	NODE_ENV: z
		.enum(["development", "production", "test"])
		.default("development"),
	PORT: z.string().default("5000"),
	DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
	BACKEND_URL: z.string().default("http://localhost:5000"),
	FRONTEND_URL: z.string().min(1, "FRONTEND_URL is required"),
	BCRYPT_SALT_ROUNDS: z.string().default("10"),
	JWT_ACCESS_SECRET: z.string().min(16, "JWT_ACCESS_SECRET is too short"),
	JWT_REFRESH_SECRET: z.string().min(16, "JWT_REFRESH_SECRET is too short"),
	JWT_ACCESS_EXPIRES_IN: z.string().default("1d"),
	JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
	ADMIN_NAME: z.string().min(1, "ADMIN_NAME is required"),
	ADMIN_EMAIL: z.email("ADMIN_EMAIL must be a valid email"),
	ADMIN_PASSWORD: z
		.string()
		.min(8, "ADMIN_PASSWORD must be at least 8 characters"),
	CLOUDINARY_CLOUD_NAME: z.string().default(""),
	CLOUDINARY_API_KEY: z.string().default(""),
	CLOUDINARY_API_SECRET: z.string().default(""),
	CLOUDINARY_FOLDER: z.string().default("mishtibag"),
	CLIENT_DEPLOY_HOOK_URL: z.string().default(""),
	WHATSAPP_ACCESS_TOKEN: z.string().default(""),
	WHATSAPP_PHONE_NUMBER_ID: z.string().default(""),
	WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().default(""),
	WHATSAPP_ADMIN_NUMBERS: z.string().default(""),
	WHATSAPP_TEMPLATE_NAME: z.string().default(""),
	WHATSAPP_NOTIFY_TEMPLATE_NAME: z.string().default(""),
	WHATSAPP_TEMPLATE_LANG: z.string().default("bn"),
	WHATSAPP_API_VERSION: z.string().default("v25.0"),
	META_PIXEL_ID: z.string().default(""),
	META_CAPI_ACCESS_TOKEN: z.string().default(""),
	META_TEST_EVENT_CODE: z.string().default(""),
	META_API_VERSION: z.string().default("v25.0"),

	TELEGRAM_BOT_TOKEN: z.string().default(""),
	TELEGRAM_CHAT_IDS: z.string().default(""),
	TELEGRAM_API_BASE: z
		.string()
		.default("https://api.telegram.org")
		.refine(
			(val) => {
				const trimmed = val.trim();
				if (!trimmed) return true;
				try {
					const parsed = new URL(trimmed);
					return parsed.protocol === "http:" || parsed.protocol === "https:";
				} catch {
					return false;
				}
			},
			{ message: "TELEGRAM_API_BASE must be a valid http/https URL" },
		),

	STEADFAST_BASE_URL: z
		.string()
		.default("https://portal.packzy.com/api/v1")
		.refine(
			(val) => {
				const trimmed = val.trim();
				if (!trimmed) return true;
				try {
					const parsed = new URL(trimmed);
					return parsed.protocol === "http:" || parsed.protocol === "https:";
				} catch {
					return false;
				}
			},
			{ message: "STEADFAST_BASE_URL must be a valid http/https URL" },
		),
	STEADFAST_API_KEY: z.string().default(""),
	STEADFAST_SECRET_KEY: z.string().default(""),
	STEADFAST_WEBHOOK_TOKEN: z.string().default(""),
	STEADFAST_TIMEOUT_MS: z.preprocess((val) => {
		if (val === undefined || val === null || val === "") return 15000;
		const num = Number(val);
		return Number.isNaN(num) ? 15000 : Math.floor(num);
	}, z.number().int().min(2000).max(60000).default(15000)),

	CRON_SECRET: z.string().default(""),
	BACKUP_HEARTBEAT_TOKEN: z.string().default(""),

	SUPER_ADMIN_JWT_SECRET: z.string().default(""),
	SUPER_ADMIN_REFRESH_SECRET: z.string().default(""),
	SUPER_ADMIN_ENCRYPTION_KEY: z.string().default(""),
	SUPER_ADMIN_ACCESS_EXPIRES_IN: z.string().default("15m"),
	SUPER_ADMIN_REFRESH_EXPIRES_IN: z.string().default("4h"),
});

/**
 * Normalizes a phone number to international format without leading `+`.
 * Supports BD formats (`01XXXXXXXXX`, `+8801XXXXXXXXX`, `8801XXXXXXXXX` -> `8801XXXXXXXXX`)
 * and general international numbers (10-15 digits, no leading 0). Returns null if invalid.
 */
export function normalizeWhatsAppNumber(raw: string): string | null {
	const trimmed = raw.trim().replace(/[\s()-]/g, "");
	if (!trimmed) return null;

	const withoutPlus = trimmed.startsWith("+") ? trimmed.slice(1) : trimmed;
	if (!/^\d+$/.test(withoutPlus)) return null;

	if (/^01[3-9]\d{8}$/.test(withoutPlus)) {
		return `88${withoutPlus}`;
	}
	if (/^8801[3-9]\d{8}$/.test(withoutPlus)) {
		return withoutPlus;
	}
	if (/^[1-9]\d{9,14}$/.test(withoutPlus) && !withoutPlus.startsWith("880")) {
		return withoutPlus;
	}
	return null;
}

export function parseWhatsAppAdminNumbers(raw: string): string[] {
	if (!raw) return [];
	const seen = new Set<string>();
	const result: string[] = [];
	for (const part of raw.split(",")) {
		const normalized = normalizeWhatsAppNumber(part);
		if (normalized && !seen.has(normalized)) {
			seen.add(normalized);
			result.push(normalized);
		}
	}
	return result;
}

const TELEGRAM_CHAT_ID_REGEX = /^-?[1-9]\d{3,19}$/;

/**
 * Validates and normalizes a Telegram chat ID (positive user ID or negative group/channel ID).
 * Rejects malformed strings, leading zeroes, and non-numeric values. Returns null if invalid.
 */
export function normalizeTelegramChatId(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	return TELEGRAM_CHAT_ID_REGEX.test(trimmed) ? trimmed : null;
}

export function parseTelegramChatIds(raw: string): string[] {
	if (!raw) return [];
	const seen = new Set<string>();
	const result: string[] = [];
	for (const part of raw.split(",")) {
		const normalized = normalizeTelegramChatId(part);
		if (normalized && !seen.has(normalized)) {
			seen.add(normalized);
			result.push(normalized);
		}
	}
	return result;
}

const parsedEnv = EnvZodSchema.safeParse(process.env);

if (!parsedEnv.success) {
	console.error("Invalid environment variables:");
	for (const issue of parsedEnv.error.issues) {
		console.error(` - ${issue.path.join(".")}: ${issue.message}`);
	}
	throw new Error("Invalid environment variables. Check your .env file.");
}

const env = parsedEnv.data;

const frontendOrigins = env.FRONTEND_URL.split(",")
	.map((origin) => origin.trim().replace(/\/+$/, ""))
	.filter(Boolean);

const primaryClientUrl =
	frontendOrigins.find((origin) => origin.startsWith("https://")) ??
	frontendOrigins[0] ??
	"https://mishtibag-client.vercel.app";

export default {
	node_env: env.NODE_ENV,
	port: env.PORT,
	database_url: env.DATABASE_URL,
	backend_url: env.BACKEND_URL,
	// Comma separated list of allowed origins (trimmed, trailing slashes stripped)
	frontend_url: frontendOrigins,
	primary_client_url: primaryClientUrl,
	bcrypt_salt_rounds: env.BCRYPT_SALT_ROUNDS,
	jwt_access_secret: env.JWT_ACCESS_SECRET,
	jwt_refresh_secret: env.JWT_REFRESH_SECRET,
	jwt_access_expires_in: env.JWT_ACCESS_EXPIRES_IN,
	jwt_refresh_expires_in: env.JWT_REFRESH_EXPIRES_IN,
	admin_name: env.ADMIN_NAME,
	admin_email: env.ADMIN_EMAIL,
	admin_password: env.ADMIN_PASSWORD,

	cloudinary_cloud_name: env.CLOUDINARY_CLOUD_NAME,
	cloudinary_api_key: env.CLOUDINARY_API_KEY,
	cloudinary_api_secret: env.CLOUDINARY_API_SECRET,
	cloudinary_folder: env.CLOUDINARY_FOLDER,

	client_deploy_hook_url: env.CLIENT_DEPLOY_HOOK_URL,

	whatsapp: {
		accessToken: env.WHATSAPP_ACCESS_TOKEN.trim(),
		phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID.trim(),
		businessAccountId: env.WHATSAPP_BUSINESS_ACCOUNT_ID.trim(),
		adminNumbers: parseWhatsAppAdminNumbers(env.WHATSAPP_ADMIN_NUMBERS),
		templateName: env.WHATSAPP_TEMPLATE_NAME.trim(),
		notifyTemplateName: env.WHATSAPP_NOTIFY_TEMPLATE_NAME.trim(),
		templateLang: env.WHATSAPP_TEMPLATE_LANG.trim() || "bn",
		apiVersion: env.WHATSAPP_API_VERSION.trim() || "v25.0",
	},

	meta: {
		pixelId: env.META_PIXEL_ID.trim(),
		accessToken: env.META_CAPI_ACCESS_TOKEN.trim(),
		testEventCode: env.META_TEST_EVENT_CODE.trim(),
		apiVersion: env.META_API_VERSION.trim() || "v25.0",
	},

	telegram: {
		botToken: env.TELEGRAM_BOT_TOKEN.trim(),
		chatIds: parseTelegramChatIds(env.TELEGRAM_CHAT_IDS),
		apiBase: (
			env.TELEGRAM_API_BASE.trim() || "https://api.telegram.org"
		).replace(/\/+$/, ""),
	},

	steadfast: {
		baseUrl: (
			env.STEADFAST_BASE_URL.trim() || "https://portal.packzy.com/api/v1"
		).replace(/\/+$/, ""),
		apiKey: env.STEADFAST_API_KEY.trim(),
		secretKey: env.STEADFAST_SECRET_KEY.trim(),
		webhookToken: env.STEADFAST_WEBHOOK_TOKEN.trim(),
		timeoutMs: env.STEADFAST_TIMEOUT_MS,
	},

	cron: {
		secret: env.CRON_SECRET.trim(),
	},

	backup: {
		heartbeatToken: env.BACKUP_HEARTBEAT_TOKEN.trim(),
	},

	super_admin: {
		jwt_access_secret:
			env.SUPER_ADMIN_JWT_SECRET.trim().length >= 16 &&
			env.SUPER_ADMIN_JWT_SECRET.trim() !== env.JWT_ACCESS_SECRET
				? env.SUPER_ADMIN_JWT_SECRET.trim()
				: crypto
						.createHmac("sha256", env.JWT_ACCESS_SECRET)
						.update("mishtibag-super-admin-access-v1")
						.digest("hex"),
		jwt_refresh_secret:
			env.SUPER_ADMIN_REFRESH_SECRET.trim().length >= 16 &&
			env.SUPER_ADMIN_REFRESH_SECRET.trim() !== env.JWT_REFRESH_SECRET
				? env.SUPER_ADMIN_REFRESH_SECRET.trim()
				: crypto
						.createHmac(
							"sha256",
							`${env.JWT_REFRESH_SECRET}:${env.SUPER_ADMIN_JWT_SECRET}`,
						)
						.update("mishtibag-super-admin-refresh-v1")
						.digest("hex"),
		encryption_key: crypto
			.createHash("sha256")
			.update(
				env.SUPER_ADMIN_ENCRYPTION_KEY.trim() ||
					`${env.JWT_ACCESS_SECRET}:totp-encryption-v1`,
				"utf8",
			)
			.digest(),
		access_expires_in: env.SUPER_ADMIN_ACCESS_EXPIRES_IN.trim() || "15m",
		refresh_expires_in: env.SUPER_ADMIN_REFRESH_EXPIRES_IN.trim() || "4h",
	},
};
