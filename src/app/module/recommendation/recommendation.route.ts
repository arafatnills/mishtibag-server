import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	publicConfigRateLimit,
	searchSuggestRateLimit,
} from "../../ratelimit/rateLimit";
import { RecommendationController } from "./recommendation.controller";
import { RecommendationValidation } from "./recommendation.validation";

const publicRouter = Router();
publicRouter.use(requireFeature("recommendations"));

publicRouter.get(
	"/search-suggest",
	searchSuggestRateLimit,
	RecommendationController.searchSuggestions,
);

publicRouter.get(
	"/fbt",
	publicConfigRateLimit,
	RecommendationController.getFrequentlyBoughtTogether,
);

publicRouter.post(
	"/validate-recent",
	searchSuggestRateLimit,
	validateRequest(RecommendationValidation.ValidateRecentZodSchema),
	RecommendationController.validateRecentlyViewed,
);

const adminRouter = Router();
adminRouter.use(auth(Role.ADMIN), requireFeature("recommendations"));

adminRouter.get("/", RecommendationController.getAdminRecommendations);
adminRouter.post(
	"/recalculate",
	RecommendationController.recalculateAdmin,
);
adminRouter.post(
	"/pin",
	validateRequest(RecommendationValidation.UpsertFbtOverrideZodSchema),
	RecommendationController.upsertFbtOverrideAdmin,
);
adminRouter.delete("/:id", RecommendationController.deleteFbtOverrideAdmin);
adminRouter.get("/settings", RecommendationController.getSettingsAdmin);
adminRouter.patch(
	"/settings",
	validateRequest(RecommendationValidation.UpdateRecommendationSettingsZodSchema),
	RecommendationController.updateSettingsAdmin,
);

export const RecommendationPublicRoutes = publicRouter;
export const RecommendationAdminRoutes = adminRouter;
