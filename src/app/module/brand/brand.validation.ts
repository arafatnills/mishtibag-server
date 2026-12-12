import z from "zod";
import { HEX_COLOR_RE, isValidHexColor, normalizeHex } from "./brand.color";

function stripHtmlAndControl(val: string): string {
	return (
		val
			.replace(/<[^>]*>/g, "")
			// biome-ignore lint/suspicious/noControlCharactersInRegex: Strip control bytes cleanly
			.replace(/[\u0000-\u001F\u007F]/g, "")
			.trim()
	);
}

function sanitizeSafeText(maxLen: number) {
	return z
		.string()
		.trim()
		.transform(stripHtmlAndControl)
		.refine((val) => val.length <= maxLen, `Must be <= ${maxLen} characters`)
		.refine(
			(val) => !/<\s*script|javascript:|onerror=|onload=/i.test(val),
			"Unsafe text content rejected",
		);
}

function safeAssetUrlSchema() {
	return z
		.string()
		.trim()
		.max(500)
		.refine((val) => {
			if (!val) return false;
			if (/\.svg(\?|$)/i.test(val) || /^data:/i.test(val)) return false;
			if (val.startsWith("/") && !val.startsWith("//")) {
				return !/[<>"'\s]/.test(val);
			}
			try {
				const u = new URL(val);
				return u.protocol === "https:";
			} catch {
				return false;
			}
		}, "Asset URL must be a safe internal path or https:// URL (SVG/data URIs rejected)");
}

function optionalSocialUrlSchema() {
	return z
		.string()
		.trim()
		.max(300)
		.refine((val) => {
			if (!val) return true;
			try {
				const u = new URL(val);
				return u.protocol === "https:" || u.protocol === "http:";
			} catch {
				return false;
			}
		}, "Invalid social URL");
}

function hexColorSchema(fieldName: string) {
	return z
		.string()
		.trim()
		.refine((v) => isValidHexColor(v) && HEX_COLOR_RE.test(v), {
			message: `${fieldName} must be a valid #RRGGBB hex color`,
		})
		.transform(normalizeHex);
}

export const BrandThemeZodSchema = z.object({
	primary: hexColorSchema("primary"),
	primaryHover: z
		.string()
		.trim()
		.optional()
		.refine(
			(v) => !v || isValidHexColor(v),
			"primaryHover must be a valid #RRGGBB hex color",
		)
		.transform((v) => (v ? normalizeHex(v) : undefined)),
	accent: hexColorSchema("accent"),
	background: hexColorSchema("background"),
	surface: hexColorSchema("surface"),
	border: hexColorSchema("border"),
	textColor: hexColorSchema("textColor"),
	mutedText: hexColorSchema("mutedText"),
	danger: hexColorSchema("danger"),
	success: hexColorSchema("success"),
});

export const BrandFeaturesZodSchema = z.object({
	preOrder: z.boolean(),
	heroBanners: z.boolean(),
	coupons: z.boolean(),
	offers: z.boolean(),
	progressBar: z.boolean(),
	abandonedCart: z.boolean(),
	courierPanel: z.boolean(),
	whatsappAlerts: z.boolean(),
	telegramAlerts: z.boolean(),
	metaTracking: z.boolean(),
	reports: z.boolean(),
	manualOrders: z.boolean(),
	notifyMe: z.boolean().default(false),
	recommendations: z.boolean().default(false),
	productQa: z.boolean().default(false),
	bulkPricing: z.boolean().default(false),
	bundlesFlashSales: z.boolean().default(false),
	giftOption: z.boolean().default(false),
	deliverySlots: z.boolean().default(false),
	loyaltyReferral: z.boolean().default(false),
});

export const UpdateBrandConfigZodSchema = z
	.object({
		mode: z.enum(["draft", "publish"]).default("publish"),
		note: sanitizeSafeText(200).optional(),
		shopName: sanitizeSafeText(60).refine(
			(v) => v.length >= 1,
			"Shop name (Bn) required",
		),
		shopNameEn: sanitizeSafeText(60).refine(
			(v) => v.length >= 1,
			"Shop name (En) required",
		),
		tagline: sanitizeSafeText(140),
		taglineEn: sanitizeSafeText(140),
		logoUrl: safeAssetUrlSchema(),
		logoAlt: sanitizeSafeText(120).refine(
			(v) => v.length >= 1,
			"Logo alt text (Bn) is required",
		),
		logoAltEn: sanitizeSafeText(120).refine(
			(v) => v.length >= 1,
			"Logo alt text (En) is required",
		),
		faviconUrl: safeAssetUrlSchema(),
		ogImageUrl: safeAssetUrlSchema(),
		phone: sanitizeSafeText(30).refine(
			(v) => v.length >= 6,
			"Phone number is required",
		),
		whatsappNumber: sanitizeSafeText(30).refine(
			(v) => v.length >= 6,
			"WhatsApp number is required",
		),
		email: z.email("Valid email is required").trim().max(120),
		address: sanitizeSafeText(240),
		addressEn: sanitizeSafeText(240),
		facebookUrl: optionalSocialUrlSchema(),
		instagramUrl: optionalSocialUrlSchema(),
		youtubeUrl: optionalSocialUrlSchema(),
		tiktokUrl: optionalSocialUrlSchema(),
		theme: BrandThemeZodSchema,
		radius: z.enum(["sm", "md", "lg", "xl"]),
		buttonStyle: z.enum(["solid", "outline", "soft"]),
		headerStyle: z.enum(["white", "tinted"]),
		features: BrandFeaturesZodSchema,
	})
	.strict();

export const ToggleSiteEnabledZodSchema = z.object({
	siteEnabled: z.boolean(),
});

export const SetSiteModeZodSchema = z
	.object({
		mode: z.enum(["LIVE", "SUSPENDED"]),
		confirmText: z.string().trim().optional(),
		title: sanitizeSafeText(120).optional(),
		titleEn: sanitizeSafeText(120).optional(),
		message: sanitizeSafeText(600).optional(),
		messageEn: sanitizeSafeText(600).optional(),
		internalReason: sanitizeSafeText(300).optional(),
	})
	.refine((val) => val.mode === "LIVE" || val.confirmText === "SUSPEND", {
		path: ["confirmText"],
		message: 'Type "SUSPEND" to confirm taking the site offline',
	});

export const SuperAdminLoginZodSchema = z.object({
	email: z.email("Valid email is required").trim().toLowerCase(),
	password: z.string().min(1, "Password is required").max(200),
	totpCode: z.string().trim().optional(),
	recoveryCode: z.string().trim().optional(),
});

export const SuperAdminChangePasswordZodSchema = z.object({
	currentPassword: z.string().min(1, "Current password is required"),
	newPassword: z
		.string()
		.min(12, "Password must be at least 12 characters")
		.regex(/[a-z]/, "Password must include a lowercase letter")
		.regex(/[A-Z]/, "Password must include an uppercase letter")
		.regex(/[0-9]/, "Password must include a number")
		.regex(/[^A-Za-z0-9]/, "Password must include a special character"),
});

export const ResetDefaultsZodSchema = z.object({
	confirm: z.literal(true, {
		error: "Explicit confirmation is required to reset defaults",
	}),
});

export const Verify2FAZodSchema = z.object({
	code: z
		.string()
		.trim()
		.regex(/^\d{6}$/, "Enter a valid 6-digit TOTP code"),
});

export const BrandValidation = {
	UpdateBrandConfigZodSchema,
	ToggleSiteEnabledZodSchema,
	SetSiteModeZodSchema,
	SuperAdminLoginZodSchema,
	SuperAdminChangePasswordZodSchema,
	ResetDefaultsZodSchema,
	Verify2FAZodSchema,
};
