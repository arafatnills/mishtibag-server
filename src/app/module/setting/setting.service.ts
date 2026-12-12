import httpStatus from "http-status";
import config from "../../config";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { BrandServices } from "../brand/brand.service";
import type { IUpdateSiteSettingPayload } from "./setting.interface";

const PUBLIC_SITE_SETTING_SELECT = {
	id: true,
	shopName: true,
	shopNameEn: true,
	tagline: true,
	taglineEn: true,
	logoUrl: true,
	phone: true,
	whatsapp: true,
	email: true,
	address: true,
	addressEn: true,
	facebookUrl: true,
	youtubeUrl: true,
	bkashNumber: true,
	bkashAccountType: true,
	bkashInstructions: true,
	bkashInstructionsEn: true,
	codNote: true,
	codNoteEn: true,
	announcementText: true,
	announcementTextEn: true,
	announcementActive: true,
	footerText: true,
	footerTextEn: true,
	freeDeliveryThreshold: true,
	lowStockThreshold: true,
	metaTitle: true,
	metaDescription: true,
	metaTrackingEnabled: true,
	bannerAutoplayEnabled: true,
	bannerAutoplaySeconds: true,
	courierEnabled: true,
	notifyAllowOutOfStock: true,
	updatedAt: true,
} as const;

const attachFeatureSettingExtras = async () => {
	const siteConfig = await BrandServices.getPublishedSiteConfig().catch(
		() => null,
	);
	const giftDefaults = {
		giftWrapEnabled: false,
		giftWrapFee: 50,
		giftWrapLabelBn: "গিফট র‍্যাপিং",
		giftWrapLabelEn: "Gift Wrapping",
	};
	if (!siteConfig?.features.giftOption) {
		return giftDefaults;
	}
	const extra = await prisma.siteSetting
		.findUnique({
			where: { id: 1 },
			select: {
				giftWrapEnabled: true,
				giftWrapFee: true,
				giftWrapLabelBn: true,
				giftWrapLabelEn: true,
			},
		})
		.catch(() => null);
	return extra ?? giftDefaults;
};

const getSiteSetting = async () => {
	const [base, extra] = await Promise.all([
		prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
			select: PUBLIC_SITE_SETTING_SELECT,
		}),
		attachFeatureSettingExtras(),
	]);
	return { ...base, ...extra };
};

const updateSiteSetting = async (payload: IUpdateSiteSettingPayload) => {
	const updated = await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: payload,
		create: { id: 1, ...payload },
		select: PUBLIC_SITE_SETTING_SELECT,
	});
	const extra = await attachFeatureSettingExtras();
	return { ...updated, ...extra };
};

const triggerRebuild = async () => {
	if (!config.client_deploy_hook_url) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"CLIENT_DEPLOY_HOOK_URL is not configured in environment variables",
		);
	}

	const response = await fetch(config.client_deploy_hook_url, {
		method: "POST",
	});

	if (!response.ok) {
		throw new AppError(
			httpStatus.BAD_GATEWAY,
			"Failed to trigger Vercel rebuild hook",
		);
	}

	return { triggered: true, triggeredAt: new Date().toISOString() };
};

export const SettingServices = {
	getSiteSetting,
	updateSiteSetting,
	triggerRebuild,
};
