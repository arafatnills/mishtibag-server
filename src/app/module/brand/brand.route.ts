import { Router } from "express";
import { upload } from "../../lib/multer";
import { notFound } from "../../middleware/notFound";
import {
	requireSuperAdmin,
	requireSuperAdminEnrollment,
} from "../../middleware/superAdmin.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	publicConfigRateLimit,
	publicStatusRateLimit,
	superAdminActionRateLimit,
	superAdminLoginRateLimit,
} from "../../ratelimit/rateLimit";
import { BrandController } from "./brand.controller";
import { BrandValidation } from "./brand.validation";

const publicSiteRouter = Router();
publicSiteRouter.get(
	"/config",
	publicConfigRateLimit,
	BrandController.getPublicSiteConfig,
);
publicSiteRouter.get(
	"/status",
	publicStatusRateLimit,
	BrandController.getPublicSiteStatus,
);

const superAdminRouter = Router();

// Isolated Super Admin auth routes
superAdminRouter.post(
	"/auth/login",
	superAdminLoginRateLimit,
	validateRequest(BrandValidation.SuperAdminLoginZodSchema),
	BrandController.superAdminLogin,
);

// Refresh checks valid super-admin refresh token inside controller and returns masked 404 when absent/invalid
superAdminRouter.post("/auth/refresh", BrandController.superAdminRefresh);

// Initial 2FA enrollment endpoints (accept enrollment token or non-2FA session, masked 404 otherwise)
superAdminRouter.post(
	"/auth/2fa/setup",
	requireSuperAdminEnrollment,
	BrandController.setup2FA,
);
superAdminRouter.post(
	"/auth/2fa/enable",
	requireSuperAdminEnrollment,
	validateRequest(BrandValidation.Verify2FAZodSchema),
	BrandController.enable2FA,
);

// Every other /super-admin/* route requires an active 2FA-verified SUPER_ADMIN token (or returns masked 404)
superAdminRouter.use(requireSuperAdmin);

superAdminRouter.get("/auth/me", BrandController.superAdminMe);
superAdminRouter.post("/auth/logout", BrandController.superAdminLogout);
superAdminRouter.post(
	"/auth/change-password",
	superAdminActionRateLimit,
	validateRequest(BrandValidation.SuperAdminChangePasswordZodSchema),
	BrandController.changePassword,
);
superAdminRouter.post(
	"/auth/2fa/regenerate-recovery-codes",
	superAdminActionRateLimit,
	validateRequest(BrandValidation.Verify2FAZodSchema),
	BrandController.regenerateRecoveryCodes,
);

superAdminRouter.get("/brand", BrandController.getSuperAdminBrand);
superAdminRouter.put(
	"/brand",
	superAdminActionRateLimit,
	validateRequest(BrandValidation.UpdateBrandConfigZodSchema),
	BrandController.updateBrand,
);
superAdminRouter.get("/brand/versions", BrandController.listVersions);
superAdminRouter.post(
	"/brand/versions/:id/restore",
	superAdminActionRateLimit,
	BrandController.restoreVersion,
);
superAdminRouter.post(
	"/brand/reset-defaults",
	superAdminActionRateLimit,
	validateRequest(BrandValidation.ResetDefaultsZodSchema),
	BrandController.resetDefaults,
);
superAdminRouter.post(
	"/brand/upload",
	superAdminActionRateLimit,
	upload.single("file"),
	BrandController.uploadAsset,
);
superAdminRouter.post(
	"/brand/rebuild",
	superAdminActionRateLimit,
	BrandController.triggerRebuild,
);

superAdminRouter.put(
	"/site/mode",
	superAdminActionRateLimit,
	validateRequest(BrandValidation.SetSiteModeZodSchema),
	BrandController.setSiteMode,
);
superAdminRouter.patch(
	"/site-status",
	superAdminActionRateLimit,
	validateRequest(BrandValidation.ToggleSiteEnabledZodSchema),
	BrandController.toggleSiteEnabled,
);
superAdminRouter.get("/audit-logs", BrandController.getAuditLogs);

// Unknown /super-admin/* paths return exact 404
superAdminRouter.use((req, res) => notFound(req, res));

export const PublicSiteRoutes = publicSiteRouter;
export const SuperAdminRoutes = superAdminRouter;
