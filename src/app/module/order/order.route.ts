import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	adminManualOrderRateLimit,
	publicOrderRateLimit,
	trackOrderRateLimit,
} from "../../ratelimit/rateLimit";
import { OrderController } from "./order.controller";
import { OrderValidation } from "./order.validation";

const router = Router();
const adminRouter = Router();
adminRouter.use(requireFeature("manualOrders"));

// Public routes
router.post(
	"/",
	publicOrderRateLimit,
	validateRequest(OrderValidation.CreateOrderZodSchema),
	OrderController.createOrder,
);

router.get("/track", trackOrderRateLimit, OrderController.trackOrder);
router.get(
	"/track/steps",
	trackOrderRateLimit,
	OrderController.trackOrderCourierSteps,
);

// Admin routes
router.get("/admin/all", auth(Role.ADMIN), OrderController.getAllOrdersAdmin);
router.get("/admin/:id", auth(Role.ADMIN), OrderController.getOrderByIdAdmin);

router.patch(
	"/admin/:id/status",
	auth(Role.ADMIN),
	validateRequest(OrderValidation.UpdateOrderStatusZodSchema),
	OrderController.updateOrderStatus,
);

router.patch(
	"/admin/:id/payment-status",
	auth(Role.ADMIN),
	validateRequest(OrderValidation.UpdateOrderPaymentStatusZodSchema),
	OrderController.updateOrderPaymentStatus,
);

// Dedicated routes mounted on /api/v1/admin/orders
adminRouter.post(
	"/manual/preview",
	auth(Role.ADMIN),
	adminManualOrderRateLimit,
	validateRequest(OrderValidation.ManualOrderPreviewZodSchema),
	OrderController.previewManualOrder,
);

adminRouter.post(
	"/manual",
	auth(Role.ADMIN),
	adminManualOrderRateLimit,
	validateRequest(OrderValidation.CreateManualOrderZodSchema),
	OrderController.createManualOrder,
);

export const OrderRoutes = router;
export const OrderAdminRoutes = adminRouter;
