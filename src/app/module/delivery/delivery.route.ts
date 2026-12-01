import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { DeliveryController } from "./delivery.controller";
import { DeliveryValidation } from "./delivery.validation";

const router = Router();

// Public routes
router.get("/zones", DeliveryController.getPublicZones);
router.get("/calculate", DeliveryController.calculateDeliveryCharge);

// Admin routes
router.get(
	"/admin/zones",
	auth(Role.ADMIN),
	DeliveryController.getAllZonesAdmin,
);

router.post(
	"/admin/zones",
	auth(Role.ADMIN),
	validateRequest(DeliveryValidation.CreateDeliveryZoneZodSchema),
	DeliveryController.createZone,
);

router.patch(
	"/admin/zones/:id",
	auth(Role.ADMIN),
	validateRequest(DeliveryValidation.UpdateDeliveryZoneZodSchema),
	DeliveryController.updateZone,
);

router.delete(
	"/admin/zones/:id",
	auth(Role.ADMIN),
	DeliveryController.deleteZone,
);

router.patch(
	"/admin/districts/:id",
	auth(Role.ADMIN),
	validateRequest(DeliveryValidation.UpdateDistrictDeliveryZodSchema),
	DeliveryController.updateDistrictDelivery,
);

export const DeliveryRoutes = router;
