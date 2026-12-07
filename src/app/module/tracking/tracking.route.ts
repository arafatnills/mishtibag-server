import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import {
	metaTestRateLimit,
	metaTrackRateLimit,
} from "../../ratelimit/rateLimit";
import { TrackingController } from "./tracking.controller";
import { TrackingValidation } from "./tracking.validation";

const publicRouter = Router();

publicRouter.post(
	"/event",
	metaTrackRateLimit,
	validateRequest(TrackingValidation.TrackPublicEventZodSchema),
	TrackingController.trackPublicEvent,
);

const adminRouter = Router();

adminRouter.get(
	"/meta/status",
	auth(Role.ADMIN),
	TrackingController.getMetaStatus,
);

adminRouter.get("/meta/logs", auth(Role.ADMIN), TrackingController.getMetaLogs);

adminRouter.get("/meta/logs", auth(Role.ADMIN), TrackingController.getMetaLogs);

adminRouter.patch(
	"/meta/settings",
	auth(Role.ADMIN),
	validateRequest(TrackingValidation.UpdateMetaTrackingSettingsZodSchema),
	TrackingController.updateMetaSettings,
);

adminRouter.post(
	"/meta/test",
	auth(Role.ADMIN),
	metaTestRateLimit,
	TrackingController.sendMetaTest,
);

export const TrackingPublicRoutes = publicRouter;
export const TrackingAdminRoutes = adminRouter;
