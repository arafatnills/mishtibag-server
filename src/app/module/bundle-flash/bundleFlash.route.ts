import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { upload } from "../../lib/multer";
import { auth } from "../../middleware/checkAuth";
import {
	requireFeature,
	siteOffGate,
} from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import { publicConfigRateLimit } from "../../ratelimit/rateLimit";
import { BundleFlashControllers } from "./bundleFlash.controller";
import { BundleFlashValidation } from "./bundleFlash.validation";

const publicBundleRouter = Router();
publicBundleRouter.use(siteOffGate, requireFeature("bundlesFlashSales"));
publicBundleRouter.get(
	"/",
	publicConfigRateLimit,
	BundleFlashControllers.getPublicBundles,
);
publicBundleRouter.get(
	"/:slug",
	publicConfigRateLimit,
	BundleFlashControllers.getPublicBundleBySlug,
);

const publicFlashRouter = Router();
publicFlashRouter.use(siteOffGate, requireFeature("bundlesFlashSales"));
publicFlashRouter.get(
	"/",
	publicConfigRateLimit,
	BundleFlashControllers.getPublicFlashSales,
);

const adminBundleRouter = Router();
adminBundleRouter.use(auth(Role.ADMIN), requireFeature("bundlesFlashSales"));
adminBundleRouter.get("/", BundleFlashControllers.getAdminBundles);
adminBundleRouter.post(
	"/",
	upload.single("image"),
	BundleFlashControllers.createBundle,
);
adminBundleRouter.patch(
	"/:id",
	upload.single("image"),
	BundleFlashControllers.updateBundle,
);
adminBundleRouter.delete("/:id", BundleFlashControllers.deleteBundle);

const adminFlashRouter = Router();
adminFlashRouter.use(auth(Role.ADMIN), requireFeature("bundlesFlashSales"));
adminFlashRouter.get(
	"/settings",
	BundleFlashControllers.getStackingSettings,
);
adminFlashRouter.patch(
	"/settings",
	validateRequest(BundleFlashValidation.UpdateStackingSettingsZodSchema),
	BundleFlashControllers.updateStackingSettings,
);
adminFlashRouter.get("/", BundleFlashControllers.getAdminFlashSales);
adminFlashRouter.post(
	"/",
	validateRequest(BundleFlashValidation.CreateFlashSaleZodSchema),
	BundleFlashControllers.createFlashSale,
);
adminFlashRouter.patch(
	"/:id",
	validateRequest(BundleFlashValidation.UpdateFlashSaleZodSchema),
	BundleFlashControllers.updateFlashSale,
);
adminFlashRouter.delete("/:id", BundleFlashControllers.deleteFlashSale);

export const BundleFlashRoutes = {
	publicBundleRouter,
	publicFlashRouter,
	adminBundleRouter,
	adminFlashRouter,
};
