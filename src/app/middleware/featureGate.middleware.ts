import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import type { JwtPayload } from "jsonwebtoken";
import { Role } from "../../generated/prisma/enums";
import config from "../config";
import type { FeatureKey } from "../module/brand/brand.defaults";
import { BrandServices } from "../module/brand/brand.service";
import { jwtUtils } from "../utils/jwt";
import { extractBearerOrCookieToken } from "./superAdmin.middleware";

export const requireFeature = (feature: FeatureKey) => {
	return async (_req: Request, res: Response, next: NextFunction) => {
		try {
			const siteConfig = await BrandServices.getPublishedSiteConfig();
			if (!siteConfig.features[feature]) {
				res.status(httpStatus.FORBIDDEN).json({
					success: false,
					errorCode: "FEATURE_DISABLED",
					feature,
					message: `Feature '${feature}' is currently disabled`,
				});
				return;
			}
			return next();
		} catch (err) {
			return next(err);
		}
	};
};

function hasValidShopAdminToken(req: Request): boolean {
	const token = extractBearerOrCookieToken(req, "accessToken");
	if (!token) return false;
	const verified = jwtUtils.verifyToken(token, config.jwt_access_secret);
	if (!verified.success) return false;
	const payload = verified.data as JwtPayload;
	return payload.role === Role.ADMIN && Boolean(payload.userId);
}

/**
 * Customer site gate:
 * - Uses fail-open status read (<= 5s cache).
 * - When SUSPENDED, allows valid authenticated Shop ADMIN requests through
 *   (needed for shared routes like /products, /categories, /settings, /banners, /locations).
 * - Blocks anonymous, CUSTOMER, or invalid callers with HTTP 503 { code: "SITE_SUSPENDED", title, message }.
 */
export const siteOffGate = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		if (req.method === "OPTIONS") {
			return next();
		}
		const status = await BrandServices.getSiteStatusFailOpen();
		if (!status.suspended) {
			return next();
		}
		if (hasValidShopAdminToken(req)) {
			return next();
		}
		res.status(httpStatus.SERVICE_UNAVAILABLE).json({
			success: false,
			code: "SITE_SUSPENDED",
			errorCode: "SITE_SUSPENDED",
			title: status.title,
			titleEn: status.titleEn,
			message: status.message,
			messageEn: status.messageEn,
		});
		return;
	} catch {
		// Fail open on unexpected error
		return next();
	}
};
