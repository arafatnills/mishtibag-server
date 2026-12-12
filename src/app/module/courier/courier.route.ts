import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	courierActionRateLimit,
	courierFraudRateLimit,
	courierWebhookRateLimit,
} from "../../ratelimit/rateLimit";
import { CourierController } from "./courier.controller";
import { CourierValidation } from "./courier.validation";

// 1. Mounted on /api/v1/admin/courier (mirrors /admin/notifications & /admin/tracking)
const courierRouter = Router();
courierRouter.use(requireFeature("courierPanel"));

courierRouter.get(
	"/steadfast/status",
	auth(Role.ADMIN),
	CourierController.getSteadfastStatus,
);

courierRouter.get(
	"/steadfast/logs",
	auth(Role.ADMIN),
	CourierController.getSteadfastLogs,
);

courierRouter.patch(
	"/steadfast/settings",
	auth(Role.ADMIN),
	validateRequest(CourierValidation.UpdateCourierSettingsZodSchema),
	CourierController.updateSteadfastSettings,
);

courierRouter.get(
	"/steadfast/balance",
	auth(Role.ADMIN),
	courierActionRateLimit,
	CourierController.getSteadfastBalance,
);

courierRouter.get(
	"/steadfast/payments",
	auth(Role.ADMIN),
	courierActionRateLimit,
	CourierController.getSteadfastPayments,
);

courierRouter.post(
	"/steadfast/bulk-book",
	auth(Role.ADMIN),
	courierActionRateLimit,
	validateRequest(CourierValidation.BulkBookCourierZodSchema),
	CourierController.bulkBookWithSteadfast,
);

// 2. Mounted on /api/v1/admin/orders
const courierOrderRouter = Router();
courierOrderRouter.use(requireFeature("courierPanel"));

courierOrderRouter.post(
	"/:id/courier/book",
	auth(Role.ADMIN),
	courierActionRateLimit,
	validateRequest(CourierValidation.BookOrderCourierZodSchema),
	CourierController.bookOrderWithSteadfast,
);

courierOrderRouter.post(
	"/:id/courier/refresh",
	auth(Role.ADMIN),
	courierActionRateLimit,
	CourierController.refreshOrderCourierStatus,
);

courierOrderRouter.get(
	"/:id/courier/trackings",
	auth(Role.ADMIN),
	courierActionRateLimit,
	CourierController.getOrderCourierTrackings,
);

courierOrderRouter.post(
	"/:id/courier/pickup-request",
	auth(Role.ADMIN),
	courierActionRateLimit,
	validateRequest(CourierValidation.PickupRequestZodSchema),
	CourierController.createPickupRequest,
);

courierOrderRouter.post(
	"/:id/courier/return-request",
	auth(Role.ADMIN),
	courierActionRateLimit,
	validateRequest(CourierValidation.ReturnRequestZodSchema),
	CourierController.createReturnRequest,
);

// 3. Mounted on /api/v1/admin/customers
const courierCustomerRouter = Router();
courierCustomerRouter.use(requireFeature("courierPanel"));

courierCustomerRouter.get(
	"/risk",
	auth(Role.ADMIN),
	courierFraudRateLimit,
	CourierController.getCustomerRisk,
);

// 4. Mounted on /api/v1/webhooks
const webhookRouter = Router();

webhookRouter.post(
	"/steadfast",
	courierWebhookRateLimit,
	CourierController.receiveSteadfastWebhook,
);

export const CourierRoutes = courierRouter;
export const CourierOrderRoutes = courierOrderRouter;
export const CourierCustomerRoutes = courierCustomerRouter;
export const CourierWebhookRoutes = webhookRouter;
