import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	exportCsvRateLimit,
	notifyRequestIpRateLimit,
	notifyRequestPhoneRateLimit,
} from "../../ratelimit/rateLimit";
import { NotifyRequestController } from "./notifyRequest.controller";
import { NotifyRequestValidation } from "./notifyRequest.validation";

const publicRouter = Router();
publicRouter.use(requireFeature("notifyMe"));

publicRouter.post(
	"/",
	notifyRequestIpRateLimit,
	notifyRequestPhoneRateLimit,
	validateRequest(NotifyRequestValidation.CreateNotifyRequestZodSchema),
	NotifyRequestController.createPublicNotifyRequest,
);

const adminRouter = Router();
adminRouter.use(auth(Role.ADMIN), requireFeature("notifyMe"));

adminRouter.get(
	"/summary",
	NotifyRequestController.getNotifyDemandSummaryAdmin,
);
adminRouter.get(
	"/export",
	exportCsvRateLimit,
	NotifyRequestController.exportNotifyRequestsCsvAdmin,
);
adminRouter.get("/settings", NotifyRequestController.getNotifySettingsAdmin);
adminRouter.patch(
	"/settings",
	validateRequest(NotifyRequestValidation.UpdateNotifySettingsZodSchema),
	NotifyRequestController.updateNotifySettingsAdmin,
);
adminRouter.get("/", NotifyRequestController.getNotifyRequestsAdmin);
adminRouter.post(
	"/products/:productId/notify",
	validateRequest(NotifyRequestValidation.NotifyProductCustomersZodSchema),
	NotifyRequestController.notifyProductSubscribersAdmin,
);
adminRouter.patch(
	"/:id",
	validateRequest(NotifyRequestValidation.UpdateNotifyRequestStatusZodSchema),
	NotifyRequestController.updateNotifyRequestStatusAdmin,
);
adminRouter.delete("/:id", NotifyRequestController.deleteNotifyRequestAdmin);

export const NotifyRequestPublicRoutes = publicRouter;
export const NotifyRequestAdminRoutes = adminRouter;
