import httpStatus from "http-status";
import config from "../../config";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import type { IUpdateSiteSettingPayload } from "./setting.interface";

const getSiteSetting = async () => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
	});
};

const updateSiteSetting = async (payload: IUpdateSiteSettingPayload) => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: payload,
		create: { id: 1, ...payload },
	});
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
