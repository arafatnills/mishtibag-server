import type { CookieOptions, Request, Response } from "express";
import httpStatus from "http-status";
import config from "../../config";
import { notFound } from "../../middleware/notFound";
import { recordAuditLog } from "../../middleware/superAdmin.middleware";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import type { BrandAssetKind } from "../../utils/imageValidator";
import { sendResponse } from "../../utils/sendResponse";
import { SuperAdminAuthServices } from "./brand.auth";
import { BrandServices } from "./brand.service";

function mustSuperActor(req: Request) {
	if (!req.user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
	}
	return req.user;
}

function getSuperRefreshCookieOptions(maxAgeMs: number): CookieOptions {
	return {
		httpOnly: true,
		secure: config.node_env !== "development",
		sameSite: config.node_env === "development" ? "lax" : "none",
		path: "/api/v1/super-admin/auth",
		maxAge: maxAgeMs,
	};
}

const getPublicSiteConfig = catchAsync(async (_req: Request, res: Response) => {
	try {
		const data = await BrandServices.getPublishedSiteConfig();
		res.setHeader("Cache-Control", "public, max-age=5, must-revalidate");
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Site configuration retrieved successfully",
			data,
		});
	} catch {
		const fallbackStatus = await BrandServices.getSiteStatusFailOpen();
		res.setHeader("Cache-Control", "no-store");
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Site configuration fallback retrieved",
			data: fallbackStatus,
		});
	}
});

const getPublicSiteStatus = catchAsync(async (_req: Request, res: Response) => {
	const data = await BrandServices.getSiteStatusFailOpen();
	res.setHeader("Cache-Control", "public, max-age=5, must-revalidate");
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Site status retrieved successfully",
		data,
	});
});

const superAdminLogin = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await SuperAdminAuthServices.login(req.body, req.ip);

	if ("requires2faEnrollment" in result && result.requires2faEnrollment) {
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Two-factor enrollment required",
			data: result,
		});
		return;
	}
	if ("requires2fa" in result && result.requires2fa) {
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Two-factor verification required",
			data: { requires2fa: true },
		});
		return;
	}

	res.cookie(
		"saRefreshToken",
		result.refreshToken,
		getSuperRefreshCookieOptions(1000 * 60 * 60 * 4),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Super admin authenticated",
		data: result,
	});
});

const superAdminRefresh = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const token = String(
		req.cookies?.saRefreshToken || req.body?.refreshToken || "",
	).trim();
	if (!token) {
		void recordAuditLog({
			actorRole: "ANONYMOUS",
			action: "SUPER_ADMIN_UNAUTHORIZED_ATTEMPT",
			resource: "super_admin_refresh",
			details: { reason: "missing_refresh_token" },
			ipAddress: req.ip,
		});
		return notFound(req, res);
	}

	const rotated = await SuperAdminAuthServices.refresh(token, req.ip);
	if (!rotated) {
		void recordAuditLog({
			actorRole: "UNKNOWN",
			action: "SUPER_ADMIN_UNAUTHORIZED_ATTEMPT",
			resource: "super_admin_refresh",
			details: { reason: "invalid_or_revoked_refresh_token" },
			ipAddress: req.ip,
		});
		return notFound(req, res);
	}

	res.cookie(
		"saRefreshToken",
		rotated.refreshToken,
		getSuperRefreshCookieOptions(1000 * 60 * 60 * 4),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Super admin session refreshed",
		data: rotated,
	});
});

const superAdminMe = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Super admin session active",
		data: mustSuperActor(req),
	});
});

const superAdminLogout = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	await SuperAdminAuthServices.logout(mustSuperActor(req), req.ip);
	res.clearCookie("saRefreshToken", {
		httpOnly: true,
		secure: config.node_env !== "development",
		sameSite: config.node_env === "development" ? "lax" : "none",
		path: "/api/v1/super-admin/auth",
	});
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Super admin signed out",
		data: null,
	});
});

const getSuperAdminBrand = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const data = await BrandServices.getSuperAdminBrandState(
		mustSuperActor(req).userId,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Super admin brand state retrieved successfully",
		data,
	});
});

const updateBrand = catchAsync(async (req: Request, res: Response) => {
	const data = await BrandServices.saveOrPublishBrand(
		req.body,
		mustSuperActor(req),
		req.ip,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message:
			req.body.mode === "draft"
				? "Brand draft saved successfully"
				: "Brand & theme published successfully",
		data,
	});
});

const listVersions = catchAsync(async (_req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const data = await BrandServices.listVersions();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Brand version history retrieved successfully",
		data,
	});
});

const restoreVersion = catchAsync(async (req: Request, res: Response) => {
	const data = await BrandServices.restoreVersion(
		String(req.params.id),
		mustSuperActor(req),
		req.ip,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Brand version restored and published",
		data,
	});
});

const resetDefaults = catchAsync(async (req: Request, res: Response) => {
	const data = await BrandServices.resetToDefaults(mustSuperActor(req), req.ip);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Brand & theme reset to Mishtibag defaults",
		data,
	});
});

const setSiteMode = catchAsync(async (req: Request, res: Response) => {
	const data = await BrandServices.setSiteMode(
		req.body,
		mustSuperActor(req),
		req.ip,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message:
			data.mode === "LIVE"
				? "Site mode set to LIVE"
				: "Site mode set to SUSPENDED",
		data,
	});
});

const toggleSiteEnabled = catchAsync(async (req: Request, res: Response) => {
	const data = await BrandServices.toggleSiteEnabled(
		req.body.siteEnabled,
		mustSuperActor(req),
		req.ip,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: data.siteEnabled
			? "Site enabled"
			: "Site put into maintenance mode",
		data,
	});
});

const uploadAsset = catchAsync(async (req: Request, res: Response) => {
	const rawKind = String(req.body?.kind || req.query?.kind || "logo");
	const kind: BrandAssetKind =
		rawKind === "favicon" || rawKind === "ogImage" ? rawKind : "logo";
	const data = await BrandServices.uploadBrandAsset(
		req.file,
		kind,
		mustSuperActor(req),
		req.ip,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Brand asset uploaded successfully",
		data,
	});
});

const triggerRebuild = catchAsync(async (req: Request, res: Response) => {
	const data = await BrandServices.triggerRebuild(mustSuperActor(req), req.ip);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Site rebuild hook triggered",
		data,
	});
});

const getAuditLogs = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const page = Number(req.query.page) || 1;
	const limit = Number(req.query.limit) || 20;
	const result = await BrandServices.getAuditLogs(page, limit);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Audit logs retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const setup2FA = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const data = await SuperAdminAuthServices.setup2FA(
		mustSuperActor(req),
		req.ip,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "2FA secret generated",
		data,
	});
});

const enable2FA = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const data = await SuperAdminAuthServices.enable2FA(
		mustSuperActor(req),
		req.body.code,
		req.ip,
	);
	res.cookie(
		"saRefreshToken",
		data.refreshToken,
		getSuperRefreshCookieOptions(1000 * 60 * 60 * 4),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "2FA enabled",
		data,
	});
});

const regenerateRecoveryCodes = catchAsync(
	async (req: Request, res: Response) => {
		res.setHeader("Cache-Control", "no-store");
		const data = await SuperAdminAuthServices.regenerateRecoveryCodes(
			mustSuperActor(req),
			req.body.code,
			req.ip,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Recovery codes regenerated",
			data,
		});
	},
);

const changePassword = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const data = await SuperAdminAuthServices.changePassword(
		mustSuperActor(req),
		req.body,
		req.ip,
	);
	res.cookie(
		"saRefreshToken",
		data.refreshToken,
		getSuperRefreshCookieOptions(1000 * 60 * 60 * 4),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Super admin password updated",
		data,
	});
});

export const BrandController = {
	getPublicSiteConfig,
	getPublicSiteStatus,
	superAdminLogin,
	superAdminRefresh,
	superAdminMe,
	superAdminLogout,
	getSuperAdminBrand,
	updateBrand,
	listVersions,
	restoreVersion,
	resetDefaults,
	setSiteMode,
	toggleSiteEnabled,
	uploadAsset,
	triggerRebuild,
	getAuditLogs,
	setup2FA,
	enable2FA,
	regenerateRecoveryCodes,
	changePassword,
};
