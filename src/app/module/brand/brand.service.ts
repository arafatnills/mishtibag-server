import httpStatus from "http-status";
import { Prisma } from "../../../generated/prisma/client";
import config from "../../config";
import { uploadToCloudinary } from "../../lib/cloudinary";
import { prisma } from "../../lib/prisma";
import type { RequestUser } from "../../middleware/checkAuth";
import { recordAuditLog } from "../../middleware/superAdmin.middleware";
import { AppError } from "../../utils/AppError";
import {
	type BrandAssetKind,
	validateRasterImageBuffer,
} from "../../utils/imageValidator";
import {
	buildTotpOtpAuthUri,
	generateBase32Secret,
	verifyTotpCode,
} from "../../utils/totp";
import { deriveThemePalette, evaluateThemeContrast } from "./brand.color";
import {
	type BrandButtonStyle,
	type BrandHeaderStyle,
	type BrandRadius,
	DEFAULT_BRAND_FEATURES,
	DEFAULT_SITE_BRAND,
	DEFAULT_SITE_SUSPENDED,
	DEFAULT_THEME_PALETTE,
	type IBrandFeatures,
	type IBrandThemeInput,
	type IPublicSiteConfig,
	type ISiteBrandPayload,
} from "./brand.defaults";

const MAX_VERSIONS_TO_KEEP = 20;
const CACHE_TTL_MS = 5000;

let cachedPublicConfig: { value: IPublicSiteConfig; expiresAt: number } | null =
	null;

export function invalidateBrandCache() {
	cachedPublicConfig = null;
}

function mergeBrandFields(raw: {
	shopName?: string | null;
	shopNameEn?: string | null;
	tagline?: string | null;
	taglineEn?: string | null;
	logoUrl?: string | null;
	logoAlt?: string | null;
	logoAltEn?: string | null;
	faviconUrl?: string | null;
	ogImageUrl?: string | null;
	phone?: string | null;
	whatsappNumber?: string | null;
	email?: string | null;
	address?: string | null;
	addressEn?: string | null;
	facebookUrl?: string | null;
	instagramUrl?: string | null;
	youtubeUrl?: string | null;
	tiktokUrl?: string | null;
	theme?: unknown;
	radius?: string | null;
	buttonStyle?: string | null;
	headerStyle?: string | null;
	features?: unknown;
}): ISiteBrandPayload {
	const themeRaw =
		raw.theme && typeof raw.theme === "object"
			? (raw.theme as Partial<IBrandThemeInput>)
			: {};
	const featuresRaw =
		raw.features && typeof raw.features === "object"
			? (raw.features as Partial<IBrandFeatures>)
			: {};

	const theme: IBrandThemeInput = {
		primary: themeRaw.primary || DEFAULT_THEME_PALETTE.primary,
		primaryHover: themeRaw.primaryHover || undefined,
		accent: themeRaw.accent || DEFAULT_THEME_PALETTE.accent,
		background: themeRaw.background || DEFAULT_THEME_PALETTE.background,
		surface: themeRaw.surface || DEFAULT_THEME_PALETTE.surface,
		border: themeRaw.border || DEFAULT_THEME_PALETTE.border,
		textColor: themeRaw.textColor || DEFAULT_THEME_PALETTE.textColor,
		mutedText: themeRaw.mutedText || DEFAULT_THEME_PALETTE.mutedText,
		danger: themeRaw.danger || DEFAULT_THEME_PALETTE.danger,
		success: themeRaw.success || DEFAULT_THEME_PALETTE.success,
	};

	const features: IBrandFeatures = {
		preOrder: featuresRaw.preOrder ?? DEFAULT_BRAND_FEATURES.preOrder,
		heroBanners: featuresRaw.heroBanners ?? DEFAULT_BRAND_FEATURES.heroBanners,
		coupons: featuresRaw.coupons ?? DEFAULT_BRAND_FEATURES.coupons,
		offers: featuresRaw.offers ?? DEFAULT_BRAND_FEATURES.offers,
		progressBar: featuresRaw.progressBar ?? DEFAULT_BRAND_FEATURES.progressBar,
		abandonedCart:
			featuresRaw.abandonedCart ?? DEFAULT_BRAND_FEATURES.abandonedCart,
		courierPanel:
			featuresRaw.courierPanel ?? DEFAULT_BRAND_FEATURES.courierPanel,
		whatsappAlerts:
			featuresRaw.whatsappAlerts ?? DEFAULT_BRAND_FEATURES.whatsappAlerts,
		telegramAlerts:
			featuresRaw.telegramAlerts ?? DEFAULT_BRAND_FEATURES.telegramAlerts,
		metaTracking:
			featuresRaw.metaTracking ?? DEFAULT_BRAND_FEATURES.metaTracking,
		reports: featuresRaw.reports ?? DEFAULT_BRAND_FEATURES.reports,
		manualOrders:
			featuresRaw.manualOrders ?? DEFAULT_BRAND_FEATURES.manualOrders,
		notifyMe: featuresRaw.notifyMe ?? DEFAULT_BRAND_FEATURES.notifyMe,
		recommendations:
			featuresRaw.recommendations ?? DEFAULT_BRAND_FEATURES.recommendations,
		productQa: featuresRaw.productQa ?? DEFAULT_BRAND_FEATURES.productQa,
		bulkPricing: featuresRaw.bulkPricing ?? DEFAULT_BRAND_FEATURES.bulkPricing,
		bundlesFlashSales:
			featuresRaw.bundlesFlashSales ??
			DEFAULT_BRAND_FEATURES.bundlesFlashSales,
		giftOption: featuresRaw.giftOption ?? DEFAULT_BRAND_FEATURES.giftOption,
		deliverySlots:
			featuresRaw.deliverySlots ?? DEFAULT_BRAND_FEATURES.deliverySlots,
		loyaltyReferral:
			featuresRaw.loyaltyReferral ?? DEFAULT_BRAND_FEATURES.loyaltyReferral,
	};

	const radius = (
		["sm", "md", "lg", "xl"].includes(raw.radius || "") ? raw.radius : "lg"
	) as BrandRadius;
	const buttonStyle = (
		["solid", "outline", "soft"].includes(raw.buttonStyle || "")
			? raw.buttonStyle
			: "solid"
	) as BrandButtonStyle;
	const headerStyle = (
		["white", "tinted"].includes(raw.headerStyle || "")
			? raw.headerStyle
			: "white"
	) as BrandHeaderStyle;

	return {
		shopName: raw.shopName ?? DEFAULT_SITE_BRAND.shopName,
		shopNameEn: raw.shopNameEn ?? DEFAULT_SITE_BRAND.shopNameEn,
		tagline: raw.tagline ?? DEFAULT_SITE_BRAND.tagline,
		taglineEn: raw.taglineEn ?? DEFAULT_SITE_BRAND.taglineEn,
		logoUrl: raw.logoUrl ?? DEFAULT_SITE_BRAND.logoUrl,
		logoAlt: raw.logoAlt ?? DEFAULT_SITE_BRAND.logoAlt,
		logoAltEn: raw.logoAltEn ?? DEFAULT_SITE_BRAND.logoAltEn,
		faviconUrl: raw.faviconUrl ?? DEFAULT_SITE_BRAND.faviconUrl,
		ogImageUrl: raw.ogImageUrl ?? DEFAULT_SITE_BRAND.ogImageUrl,
		phone: raw.phone ?? DEFAULT_SITE_BRAND.phone,
		whatsappNumber: raw.whatsappNumber ?? DEFAULT_SITE_BRAND.whatsappNumber,
		email: raw.email ?? DEFAULT_SITE_BRAND.email,
		address: raw.address ?? DEFAULT_SITE_BRAND.address,
		addressEn: raw.addressEn ?? DEFAULT_SITE_BRAND.addressEn,
		facebookUrl: raw.facebookUrl ?? DEFAULT_SITE_BRAND.facebookUrl,
		instagramUrl: raw.instagramUrl ?? DEFAULT_SITE_BRAND.instagramUrl,
		youtubeUrl: raw.youtubeUrl ?? DEFAULT_SITE_BRAND.youtubeUrl,
		tiktokUrl: raw.tiktokUrl ?? DEFAULT_SITE_BRAND.tiktokUrl,
		theme,
		radius,
		buttonStyle,
		headerStyle,
		features,
	};
}

async function ensureBrandRow() {
	return prisma.siteBrand.upsert({
		where: { id: 1 },
		update: {},
		create: {
			id: 1,
			version: 1,
			siteEnabled: true,
			shopName: DEFAULT_SITE_BRAND.shopName,
			shopNameEn: DEFAULT_SITE_BRAND.shopNameEn,
			tagline: DEFAULT_SITE_BRAND.tagline,
			taglineEn: DEFAULT_SITE_BRAND.taglineEn,
			logoUrl: DEFAULT_SITE_BRAND.logoUrl,
			logoAlt: DEFAULT_SITE_BRAND.logoAlt,
			logoAltEn: DEFAULT_SITE_BRAND.logoAltEn,
			faviconUrl: DEFAULT_SITE_BRAND.faviconUrl,
			ogImageUrl: DEFAULT_SITE_BRAND.ogImageUrl,
			phone: DEFAULT_SITE_BRAND.phone,
			whatsappNumber: DEFAULT_SITE_BRAND.whatsappNumber,
			email: DEFAULT_SITE_BRAND.email,
			address: DEFAULT_SITE_BRAND.address,
			addressEn: DEFAULT_SITE_BRAND.addressEn,
			facebookUrl: DEFAULT_SITE_BRAND.facebookUrl,
			instagramUrl: DEFAULT_SITE_BRAND.instagramUrl,
			youtubeUrl: DEFAULT_SITE_BRAND.youtubeUrl,
			tiktokUrl: DEFAULT_SITE_BRAND.tiktokUrl,
			theme: DEFAULT_THEME_PALETTE as object,
			radius: DEFAULT_SITE_BRAND.radius,
			buttonStyle: DEFAULT_SITE_BRAND.buttonStyle,
			headerStyle: DEFAULT_SITE_BRAND.headerStyle,
			features: DEFAULT_BRAND_FEATURES as object,
		},
	});
}

const getPublishedSiteConfig = async (): Promise<IPublicSiteConfig> => {
	const now = Date.now();
	if (cachedPublicConfig && cachedPublicConfig.expiresAt > now) {
		return cachedPublicConfig.value;
	}

	const row = await ensureBrandRow();
	const merged = mergeBrandFields(row);
	const derivedTheme = deriveThemePalette(merged.theme);
	const value: IPublicSiteConfig = {
		...merged,
		theme: {
			...merged.theme,
			primaryHover: derivedTheme.primaryHover,
		},
		derivedTheme,
		version: row.version,
		siteEnabled: row.siteEnabled,
		suspendedTitle: row.suspendedTitle || DEFAULT_SITE_SUSPENDED.title,
		suspendedTitleEn: row.suspendedTitleEn || DEFAULT_SITE_SUSPENDED.titleEn,
		suspendedMessage: row.suspendedMessage || DEFAULT_SITE_SUSPENDED.message,
		suspendedMessageEn:
			row.suspendedMessageEn || DEFAULT_SITE_SUSPENDED.messageEn,
		suspendedUpdatedAt: row.suspendedUpdatedAt?.toISOString() ?? null,
		publishedAt: row.publishedAt.toISOString(),
	};
	cachedPublicConfig = { value, expiresAt: now + CACHE_TTL_MS };
	return value;
};

export interface IPublicSiteStatus {
	mode: "LIVE" | "SUSPENDED";
	suspended: boolean;
	title: string;
	titleEn: string;
	message: string;
	messageEn: string;
	contactPhone: string;
	contactWhatsapp: string;
	shopName: string;
	shopNameEn: string;
	updatedAt: string;
}

const getSiteStatusFailOpen = async (): Promise<IPublicSiteStatus> => {
	try {
		const cfg = await getPublishedSiteConfig();
		const suspended = !cfg.siteEnabled;
		return {
			mode: suspended ? "SUSPENDED" : "LIVE",
			suspended,
			title: cfg.suspendedTitle || DEFAULT_SITE_SUSPENDED.title,
			titleEn: cfg.suspendedTitleEn || DEFAULT_SITE_SUSPENDED.titleEn,
			message: cfg.suspendedMessage || DEFAULT_SITE_SUSPENDED.message,
			messageEn: cfg.suspendedMessageEn || DEFAULT_SITE_SUSPENDED.messageEn,
			contactPhone: cfg.phone || DEFAULT_SITE_BRAND.phone,
			contactWhatsapp: cfg.whatsappNumber || DEFAULT_SITE_BRAND.whatsappNumber,
			shopName: cfg.shopName || DEFAULT_SITE_BRAND.shopName,
			shopNameEn: cfg.shopNameEn || DEFAULT_SITE_BRAND.shopNameEn,
			updatedAt: cfg.suspendedUpdatedAt || cfg.publishedAt,
		};
	} catch (err) {
		// Fail open so transient DB hiccups never trap visitors on a false suspension screen
		const safeMsg = err instanceof Error ? err.message : "unknown_error";
		console.warn("[siteStatus] fail-open on DB read error:", safeMsg);
		return {
			mode: "LIVE",
			suspended: false,
			title: DEFAULT_SITE_SUSPENDED.title,
			titleEn: DEFAULT_SITE_SUSPENDED.titleEn,
			message: DEFAULT_SITE_SUSPENDED.message,
			messageEn: DEFAULT_SITE_SUSPENDED.messageEn,
			contactPhone: DEFAULT_SITE_BRAND.phone,
			contactWhatsapp: DEFAULT_SITE_BRAND.whatsappNumber,
			shopName: DEFAULT_SITE_BRAND.shopName,
			shopNameEn: DEFAULT_SITE_BRAND.shopNameEn,
			updatedAt: new Date().toISOString(),
		};
	}
};

async function pruneOldVersions() {
	const keep = await prisma.siteBrandVersion.findMany({
		orderBy: [{ createdAt: "desc" }, { version: "desc" }],
		skip: MAX_VERSIONS_TO_KEEP,
		select: { id: true },
	});
	if (keep.length > 0) {
		await prisma.siteBrandVersion.deleteMany({
			where: { id: { in: keep.map((k) => k.id) } },
		});
	}
}

const getSuperAdminBrandState = async (userId: string) => {
	const [row, versions, user] = await Promise.all([
		ensureBrandRow(),
		prisma.siteBrandVersion.findMany({
			orderBy: [{ createdAt: "desc" }, { version: "desc" }],
			take: MAX_VERSIONS_TO_KEEP,
		}),
		prisma.user.findUnique({
			where: { id: userId },
			select: { twoFactorEnabled: true },
		}),
	]);

	const published = mergeBrandFields(row);
	const derived = deriveThemePalette(published.theme);
	const draft = row.draftConfig
		? mergeBrandFields(row.draftConfig as Partial<ISiteBrandPayload>)
		: null;

	return {
		published: {
			...published,
			theme: { ...published.theme, primaryHover: derived.primaryHover },
			derivedTheme: derived,
			version: row.version,
			siteEnabled: row.siteEnabled,
			suspendedTitle: row.suspendedTitle || DEFAULT_SITE_SUSPENDED.title,
			suspendedTitleEn: row.suspendedTitleEn || DEFAULT_SITE_SUSPENDED.titleEn,
			suspendedMessage: row.suspendedMessage || DEFAULT_SITE_SUSPENDED.message,
			suspendedMessageEn:
				row.suspendedMessageEn || DEFAULT_SITE_SUSPENDED.messageEn,
			suspendedUpdatedAt: row.suspendedUpdatedAt?.toISOString() ?? null,
			publishedAt: row.publishedAt.toISOString(),
		},
		siteMode: {
			mode: row.siteEnabled ? ("LIVE" as const) : ("SUSPENDED" as const),
			title: row.suspendedTitle || DEFAULT_SITE_SUSPENDED.title,
			titleEn: row.suspendedTitleEn || DEFAULT_SITE_SUSPENDED.titleEn,
			message: row.suspendedMessage || DEFAULT_SITE_SUSPENDED.message,
			messageEn: row.suspendedMessageEn || DEFAULT_SITE_SUSPENDED.messageEn,
			internalReason: row.suspendedReason || "",
			updatedAt: row.suspendedUpdatedAt?.toISOString() ?? null,
		},
		draft,
		versions,
		contrast: evaluateThemeContrast((draft ?? published).theme),
		twoFactorEnabled: Boolean(user?.twoFactorEnabled),
		rebuildHookConfigured: Boolean(config.client_deploy_hook_url),
	};
};

const saveOrPublishBrand = async (
	payload: ISiteBrandPayload & { mode: "draft" | "publish"; note?: string },
	actor: RequestUser,
	ipAddress?: string,
) => {
	const contrast = evaluateThemeContrast(payload.theme);
	if (!contrast.valid) {
		const summary = contrast.failures
			.map(
				(f) =>
					`${f.label} (${f.ratio}:1 < 4.5:1 — try ${f.suggestedFix || "darker/lighter shade"})`,
			)
			.join("; ");
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`WCAG AA contrast check failed: ${summary}`,
		);
	}

	const derived = deriveThemePalette(payload.theme);
	const normalizedConfig: ISiteBrandPayload = {
		shopName: payload.shopName,
		shopNameEn: payload.shopNameEn,
		tagline: payload.tagline,
		taglineEn: payload.taglineEn,
		logoUrl: payload.logoUrl,
		logoAlt: payload.logoAlt,
		logoAltEn: payload.logoAltEn,
		faviconUrl: payload.faviconUrl,
		ogImageUrl: payload.ogImageUrl,
		phone: payload.phone,
		whatsappNumber: payload.whatsappNumber,
		email: payload.email,
		address: payload.address,
		addressEn: payload.addressEn,
		facebookUrl: payload.facebookUrl,
		instagramUrl: payload.instagramUrl,
		youtubeUrl: payload.youtubeUrl,
		tiktokUrl: payload.tiktokUrl,
		theme: {
			...payload.theme,
			primaryHover: derived.primaryHover,
		},
		radius: payload.radius,
		buttonStyle: payload.buttonStyle,
		headerStyle: payload.headerStyle,
		features: payload.features,
	};

	const current = await ensureBrandRow();

	if (payload.mode === "draft") {
		await prisma.siteBrand.update({
			where: { id: 1 },
			data: {
				draftConfig: normalizedConfig as object,
				updatedById: actor.userId,
			},
		});
		await recordAuditLog({
			actorId: actor.userId,
			actorEmail: actor.email,
			actorRole: actor.role,
			action: "BRAND_SAVE_DRAFT",
			resource: "site_brand",
			details: { note: payload.note ?? null },
			ipAddress,
		});
		return {
			mode: "draft" as const,
			...(await getSuperAdminBrandState(actor.userId)),
		};
	}

	const nextVersion = current.version + 1;
	const now = new Date();

	await prisma.$transaction(async (tx) => {
		await tx.siteBrand.update({
			where: { id: 1 },
			data: {
				version: nextVersion,
				shopName: normalizedConfig.shopName,
				shopNameEn: normalizedConfig.shopNameEn,
				tagline: normalizedConfig.tagline,
				taglineEn: normalizedConfig.taglineEn,
				logoUrl: normalizedConfig.logoUrl,
				logoAlt: normalizedConfig.logoAlt,
				logoAltEn: normalizedConfig.logoAltEn,
				faviconUrl: normalizedConfig.faviconUrl,
				ogImageUrl: normalizedConfig.ogImageUrl,
				phone: normalizedConfig.phone,
				whatsappNumber: normalizedConfig.whatsappNumber,
				email: normalizedConfig.email,
				address: normalizedConfig.address,
				addressEn: normalizedConfig.addressEn,
				facebookUrl: normalizedConfig.facebookUrl,
				instagramUrl: normalizedConfig.instagramUrl,
				youtubeUrl: normalizedConfig.youtubeUrl,
				tiktokUrl: normalizedConfig.tiktokUrl,
				theme: normalizedConfig.theme as object,
				radius: normalizedConfig.radius,
				buttonStyle: normalizedConfig.buttonStyle,
				headerStyle: normalizedConfig.headerStyle,
				features: normalizedConfig.features as object,
				draftConfig: Prisma.DbNull,
				updatedById: actor.userId,
				publishedAt: now,
			},
		});

		await tx.siteBrandVersion.create({
			data: {
				version: nextVersion,
				snapshot: normalizedConfig as object,
				action: "PUBLISH",
				note: payload.note ?? null,
				createdById: actor.userId,
				createdByEmail: actor.email,
			},
		});
	});

	await pruneOldVersions();
	invalidateBrandCache();

	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: actor.role,
		action: "BRAND_PUBLISH",
		resource: "site_brand",
		details: { version: nextVersion, note: payload.note ?? null },
		ipAddress,
	});

	return {
		mode: "publish" as const,
		...(await getSuperAdminBrandState(actor.userId)),
	};
};

const listVersions = async () => {
	return prisma.siteBrandVersion.findMany({
		orderBy: [{ createdAt: "desc" }, { version: "desc" }],
		take: MAX_VERSIONS_TO_KEEP,
	});
};

const restoreVersion = async (
	versionId: string,
	actor: RequestUser,
	ipAddress?: string,
) => {
	const ver = await prisma.siteBrandVersion.findUnique({
		where: { id: versionId },
	});
	if (!ver) {
		throw new AppError(httpStatus.NOT_FOUND, "Brand version not found");
	}
	const snap = mergeBrandFields(ver.snapshot as Partial<ISiteBrandPayload>);
	const result = await saveOrPublishBrand(
		{
			...snap,
			mode: "publish",
			note: `Restored from v${ver.version}`,
		},
		actor,
		ipAddress,
	);
	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: actor.role,
		action: "BRAND_RESTORE_VERSION",
		resource: "site_brand",
		details: { restoredFromVersionId: ver.id, restoredVersion: ver.version },
		ipAddress,
	});
	return result;
};

const resetToDefaults = async (actor: RequestUser, ipAddress?: string) => {
	const current = await ensureBrandRow();
	const nextVersion = current.version + 1;
	const now = new Date();

	await prisma.$transaction(async (tx) => {
		await tx.siteBrand.update({
			where: { id: 1 },
			data: {
				version: nextVersion,
				shopName: DEFAULT_SITE_BRAND.shopName,
				shopNameEn: DEFAULT_SITE_BRAND.shopNameEn,
				tagline: DEFAULT_SITE_BRAND.tagline,
				taglineEn: DEFAULT_SITE_BRAND.taglineEn,
				logoUrl: DEFAULT_SITE_BRAND.logoUrl,
				logoAlt: DEFAULT_SITE_BRAND.logoAlt,
				logoAltEn: DEFAULT_SITE_BRAND.logoAltEn,
				faviconUrl: DEFAULT_SITE_BRAND.faviconUrl,
				ogImageUrl: DEFAULT_SITE_BRAND.ogImageUrl,
				phone: DEFAULT_SITE_BRAND.phone,
				whatsappNumber: DEFAULT_SITE_BRAND.whatsappNumber,
				email: DEFAULT_SITE_BRAND.email,
				address: DEFAULT_SITE_BRAND.address,
				addressEn: DEFAULT_SITE_BRAND.addressEn,
				facebookUrl: DEFAULT_SITE_BRAND.facebookUrl,
				instagramUrl: DEFAULT_SITE_BRAND.instagramUrl,
				youtubeUrl: DEFAULT_SITE_BRAND.youtubeUrl,
				tiktokUrl: DEFAULT_SITE_BRAND.tiktokUrl,
				theme: DEFAULT_THEME_PALETTE as object,
				radius: DEFAULT_SITE_BRAND.radius,
				buttonStyle: DEFAULT_SITE_BRAND.buttonStyle,
				headerStyle: DEFAULT_SITE_BRAND.headerStyle,
				features: DEFAULT_BRAND_FEATURES as object,
				draftConfig: Prisma.DbNull,
				updatedById: actor.userId,
				publishedAt: now,
			},
		});
		await tx.siteBrandVersion.create({
			data: {
				version: nextVersion,
				snapshot: DEFAULT_SITE_BRAND as object,
				action: "RESET",
				note: "Reset to Mishtibag default theme and features",
				createdById: actor.userId,
				createdByEmail: actor.email,
			},
		});
	});

	await pruneOldVersions();
	invalidateBrandCache();

	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: actor.role,
		action: "BRAND_RESET_DEFAULTS",
		resource: "site_brand",
		details: { version: nextVersion },
		ipAddress,
	});

	return getSuperAdminBrandState(actor.userId);
};

const setSiteMode = async (
	payload: {
		mode: "LIVE" | "SUSPENDED";
		confirmText?: string;
		title?: string;
		titleEn?: string;
		message?: string;
		messageEn?: string;
		internalReason?: string;
	},
	actor: RequestUser,
	ipAddress?: string,
) => {
	const siteEnabled = payload.mode === "LIVE";
	if (!siteEnabled && payload.confirmText?.trim() !== "SUSPEND") {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			'Type "SUSPEND" to confirm switching the storefront offline',
		);
	}

	const existing = await ensureBrandRow();
	const nextData = {
		siteEnabled,
		suspendedTitle: payload.title ?? existing.suspendedTitle,
		suspendedTitleEn: payload.titleEn ?? existing.suspendedTitleEn,
		suspendedMessage: payload.message ?? existing.suspendedMessage,
		suspendedMessageEn: payload.messageEn ?? existing.suspendedMessageEn,
		suspendedReason: payload.internalReason ?? existing.suspendedReason,
		suspendedUpdatedAt: new Date(),
		updatedById: actor.userId,
	};

	const updated = await prisma.siteBrand.update({
		where: { id: 1 },
		data: nextData,
	});
	invalidateBrandCache();

	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: actor.role,
		action: siteEnabled ? "SITE_MODE_LIVE" : "SITE_MODE_SUSPENDED",
		resource: "site_mode",
		details: {
			mode: payload.mode,
			internalReason: payload.internalReason ?? null,
		},
		ipAddress,
	});

	return {
		mode: payload.mode,
		siteEnabled: updated.siteEnabled,
		title: updated.suspendedTitle,
		titleEn: updated.suspendedTitleEn,
		message: updated.suspendedMessage,
		messageEn: updated.suspendedMessageEn,
		internalReason: updated.suspendedReason,
		updatedAt: updated.suspendedUpdatedAt?.toISOString() ?? null,
	};
};

const toggleSiteEnabled = async (
	siteEnabled: boolean,
	actor: RequestUser,
	ipAddress?: string,
) => {
	return setSiteMode(
		{
			mode: siteEnabled ? "LIVE" : "SUSPENDED",
			confirmText: siteEnabled ? undefined : "SUSPEND",
		},
		actor,
		ipAddress,
	);
};

const uploadBrandAsset = async (
	file: Express.Multer.File | undefined,
	kind: BrandAssetKind,
	actor: RequestUser,
	ipAddress?: string,
) => {
	if (!file) {
		throw new AppError(httpStatus.BAD_REQUEST, "Image file is required");
	}
	const checked = validateRasterImageBuffer(file.buffer, kind);
	if (!checked.ok) {
		throw new AppError(httpStatus.BAD_REQUEST, checked.reason);
	}
	const uploaded = await uploadToCloudinary(file.buffer, "brand");
	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: actor.role,
		action: "BRAND_ASSET_UPLOAD",
		resource: kind,
		details: { ...checked.info, url: uploaded.url },
		ipAddress,
	});
	return {
		url: uploaded.url,
		publicId: uploaded.publicId,
		...checked.info,
	};
};

const triggerRebuild = async (actor: RequestUser, ipAddress?: string) => {
	if (!config.client_deploy_hook_url) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"CLIENT_DEPLOY_HOOK_URL is not configured in server environment",
		);
	}
	const resp = await fetch(config.client_deploy_hook_url, { method: "POST" });
	if (!resp.ok) {
		throw new AppError(
			httpStatus.BAD_GATEWAY,
			"Failed to trigger static site rebuild hook",
		);
	}
	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: actor.role,
		action: "BRAND_REBUILD_TRIGGERED",
		resource: "deployment",
		ipAddress,
	});
	return { triggered: true, triggeredAt: new Date().toISOString() };
};

const getAuditLogs = async (page = 1, limit = 20) => {
	const safePage = Math.max(1, page);
	const safeLimit = Math.min(50, Math.max(1, limit));
	const skip = (safePage - 1) * safeLimit;

	const [data, total] = await Promise.all([
		prisma.auditLog.findMany({
			orderBy: { createdAt: "desc" },
			skip,
			take: safeLimit,
		}),
		prisma.auditLog.count(),
	]);

	return {
		data,
		meta: {
			page: safePage,
			limit: safeLimit,
			total,
			totalPages: Math.ceil(total / safeLimit),
		},
	};
};

const setupTwoFactor = async (actor: RequestUser) => {
	const secret = generateBase32Secret();
	await prisma.user.update({
		where: { id: actor.userId },
		data: { twoFactorSecret: secret },
	});
	const pub = await getPublishedSiteConfig();
	return {
		secret,
		otpAuthUri: buildTotpOtpAuthUri(
			pub.shopNameEn || "Mishtibag",
			actor.email,
			secret,
		),
	};
};

const enableTwoFactor = async (
	actor: RequestUser,
	code: string,
	ipAddress?: string,
) => {
	const user = await prisma.user.findUnique({
		where: { id: actor.userId },
		select: { twoFactorSecret: true },
	});
	if (!user?.twoFactorSecret) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"2FA setup must be initiated first",
		);
	}
	if (!verifyTotpCode(user.twoFactorSecret, code)) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid 6-digit TOTP code");
	}
	await prisma.user.update({
		where: { id: actor.userId },
		data: { twoFactorEnabled: true },
	});
	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: actor.role,
		action: "SUPER_ADMIN_2FA_ENABLED",
		resource: "auth",
		ipAddress,
	});
	return { twoFactorEnabled: true };
};

const disableTwoFactor = async (
	actor: RequestUser,
	code: string,
	ipAddress?: string,
) => {
	const user = await prisma.user.findUnique({
		where: { id: actor.userId },
		select: { twoFactorSecret: true, twoFactorEnabled: true },
	});
	if (
		user?.twoFactorEnabled &&
		user.twoFactorSecret &&
		!verifyTotpCode(user.twoFactorSecret, code)
	) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid 6-digit TOTP code");
	}
	await prisma.user.update({
		where: { id: actor.userId },
		data: { twoFactorEnabled: false, twoFactorSecret: null },
	});
	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: actor.role,
		action: "SUPER_ADMIN_2FA_DISABLED",
		resource: "auth",
		ipAddress,
	});
	return { twoFactorEnabled: false };
};

export const BrandServices = {
	getPublishedSiteConfig,
	getSiteStatusFailOpen,
	getSuperAdminBrandState,
	saveOrPublishBrand,
	listVersions,
	restoreVersion,
	resetToDefaults,
	setSiteMode,
	toggleSiteEnabled,
	uploadBrandAsset,
	triggerRebuild,
	getAuditLogs,
	setupTwoFactor,
	enableTwoFactor,
	disableTwoFactor,
};
