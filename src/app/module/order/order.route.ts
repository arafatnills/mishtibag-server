import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import {
	publicOrderRateLimit,
	trackOrderRateLimit,
} from "../../ratelimit/rateLimit";
import { OrderController } from "./order.controller";
import { OrderValidation } from "./order.validation";

const router = Router();

// Public routes
router.post(
	"/",
	publicOrderRateLimit,
	validateRequest(OrderValidation.CreateOrderZodSchema),
	OrderController.createOrder,
);

router.get("/track", trackOrderRateLimit, OrderController.trackOrder);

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

export const OrderRoutes = router;
