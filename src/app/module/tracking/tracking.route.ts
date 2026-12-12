import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	metaTestRateLimit,
	metaTrackRateLimit,
} from "../../ratelimit/rateLimit";
import { TrackingController } from "./tracking.controller";
import { TrackingValidation } from "./tracking.validation";

const publicRouter = Router();
publicRouter.use(requireFeature("metaTracking"));

publicRouter.post(
	"/event",
	metaTrackRateLimit,
	validateRequest(TrackingValidation.TrackPublicEventZodSchema),
	TrackingController.trackPublicEvent,
);

const adminRouter = Router();
adminRouter.use(requireFeature("metaTracking"));

adminRouter.get(
	"/meta/status",
	auth(Role.ADMIN, Role.SUPER_ADMIN),
	TrackingController.getMetaStatus,
);

adminRouter.get(
	"/meta/logs",
	auth(Role.ADMIN, Role.SUPER_ADMIN),
	TrackingController.getMetaLogs,
);

adminRouter.patch(
	"/meta/settings",
	auth(Role.ADMIN, Role.SUPER_ADMIN),
	validateRequest(TrackingValidation.UpdateMetaTrackingSettingsZodSchema),
	TrackingController.updateMetaSettings,
);

adminRouter.post(
	"/meta/test",
	auth(Role.ADMIN, Role.SUPER_ADMIN),
	metaTestRateLimit,
	TrackingController.sendMetaTest,
);

export const TrackingPublicRoutes = publicRouter;
export const TrackingAdminRoutes = adminRouter;
