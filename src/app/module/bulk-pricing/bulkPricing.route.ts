import express from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import {
	requireFeature,
	siteOffGate,
} from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	couponValidateRateLimit,
	publicConfigRateLimit,
} from "../../ratelimit/rateLimit";
import { BulkPricingControllers } from "./bulkPricing.controller";
import { BulkPricingValidation } from "./bulkPricing.validation";

const publicRouter = express.Router();

publicRouter.use(siteOffGate, requireFeature("bulkPricing"));

publicRouter.get(
	"/product/:productId",
	publicConfigRateLimit,
	BulkPricingControllers.getPublicTiersByProduct,
);

publicRouter.post(
	"/validate-cart",
	couponValidateRateLimit,
	validateRequest(BulkPricingValidation.ValidateBulkCartZodSchema),
	BulkPricingControllers.validateCartWithTiers,
);

const adminRouter = express.Router();

adminRouter.use(auth(Role.ADMIN), requireFeature("bulkPricing"));

adminRouter.get("/", BulkPricingControllers.getAdminTiers);

adminRouter.post(
	"/",
	validateRequest(BulkPricingValidation.CreateBulkTierZodSchema),
	BulkPricingControllers.createTier,
);

adminRouter.patch(
	"/:id",
	validateRequest(BulkPricingValidation.UpdateBulkTierZodSchema),
	BulkPricingControllers.updateTier,
);

adminRouter.delete("/:id", BulkPricingControllers.deleteTier);

export const BulkPricingRoutes = {
	publicRouter,
	adminRouter,
};
