import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import { publicConfigRateLimit } from "../../ratelimit/rateLimit";
import { DeliveryController } from "./delivery.controller";
import { DeliveryValidation } from "./delivery.validation";
import { DeliverySlotControllers } from "./deliverySlot.controller";
import { DeliverySlotValidation } from "./deliverySlot.validation";

const router = Router();

// Public routes
router.get("/zones", DeliveryController.getPublicZones);
router.get("/calculate", DeliveryController.calculateDeliveryCharge);
router.get(
	"/slots",
	publicConfigRateLimit,
	requireFeature("deliverySlots"),
	DeliverySlotControllers.getPublicAvailableSlots,
);

// Admin delivery slots, blackouts, and schedule rules
router.get(
	"/admin/slots",
	auth(Role.ADMIN),
	requireFeature("deliverySlots"),
	DeliverySlotControllers.getAdminOverview,
);
router.post(
	"/admin/slots",
	auth(Role.ADMIN),
	requireFeature("deliverySlots"),
	validateRequest(DeliverySlotValidation.CreateDeliverySlotZodSchema),
	DeliverySlotControllers.createSlot,
);
router.patch(
	"/admin/slots/:id",
	auth(Role.ADMIN),
	requireFeature("deliverySlots"),
	validateRequest(DeliverySlotValidation.UpdateDeliverySlotZodSchema),
	DeliverySlotControllers.updateSlot,
);
router.delete(
	"/admin/slots/:id",
	auth(Role.ADMIN),
	requireFeature("deliverySlots"),
	DeliverySlotControllers.deleteSlot,
);
router.post(
	"/admin/blackout-dates",
	auth(Role.ADMIN),
	requireFeature("deliverySlots"),
	validateRequest(DeliverySlotValidation.CreateBlackoutDateZodSchema),
	DeliverySlotControllers.addBlackoutDate,
);
router.delete(
	"/admin/blackout-dates/:id",
	auth(Role.ADMIN),
	requireFeature("deliverySlots"),
	DeliverySlotControllers.deleteBlackoutDate,
);
router.patch(
	"/admin/slot-settings",
	auth(Role.ADMIN),
	requireFeature("deliverySlots"),
	validateRequest(DeliverySlotValidation.UpdateDeliverySlotSettingsZodSchema),
	DeliverySlotControllers.updateSlotSettings,
);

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
