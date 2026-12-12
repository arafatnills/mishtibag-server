import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	exportCsvRateLimit,
	loyaltyCheckRateLimit,
	loyaltyReferralValidateRateLimit,
} from "../../ratelimit/rateLimit";
import { LoyaltyControllers } from "./loyalty.controller";
import { LoyaltyValidation } from "./loyalty.validation";

const publicRouter = Router();
const adminRouter = Router();

// Public routes (gated by loyaltyReferral feature flag + rate limits)
publicRouter.post(
	"/check",
	loyaltyCheckRateLimit,
	requireFeature("loyaltyReferral"),
	validateRequest(LoyaltyValidation.CheckLoyaltyZodSchema),
	LoyaltyControllers.checkLoyaltyPublic,
);

publicRouter.get(
	"/referral/validate",
	loyaltyReferralValidateRateLimit,
	requireFeature("loyaltyReferral"),
	LoyaltyControllers.validateReferralPublic,
);

// Admin routes (gated by ADMIN auth + loyaltyReferral feature flag)
adminRouter.get(
	"/settings",
	auth(Role.ADMIN),
	requireFeature("loyaltyReferral"),
	LoyaltyControllers.getSettings,
);
adminRouter.patch(
	"/settings",
	auth(Role.ADMIN),
	requireFeature("loyaltyReferral"),
	validateRequest(LoyaltyValidation.UpdateLoyaltySettingsZodSchema),
	LoyaltyControllers.updateSettings,
);
adminRouter.get(
	"/accounts",
	auth(Role.ADMIN),
	requireFeature("loyaltyReferral"),
	LoyaltyControllers.listAccounts,
);
adminRouter.get(
	"/transactions",
	auth(Role.ADMIN),
	requireFeature("loyaltyReferral"),
	LoyaltyControllers.listTransactions,
);
adminRouter.get(
	"/referrals",
	auth(Role.ADMIN),
	requireFeature("loyaltyReferral"),
	LoyaltyControllers.listReferrals,
);
adminRouter.post(
	"/adjust",
	auth(Role.ADMIN),
	requireFeature("loyaltyReferral"),
	validateRequest(LoyaltyValidation.AdminAdjustLoyaltyZodSchema),
	LoyaltyControllers.adjustPoints,
);
adminRouter.get(
	"/export",
	exportCsvRateLimit,
	auth(Role.ADMIN),
	requireFeature("loyaltyReferral"),
	LoyaltyControllers.exportAccountsCsv,
);

export const LoyaltyRoutes = {
	publicRouter,
	adminRouter,
};
