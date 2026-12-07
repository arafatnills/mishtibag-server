import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { whatsappTestRateLimit } from "../../ratelimit/rateLimit";
import { NotificationController } from "./notification.controller";
import { NotificationValidation } from "./notification.validation";

const router = Router();

router.get(
	"/whatsapp/status",
	auth(Role.ADMIN),
	NotificationController.getWhatsAppStatus,
);

router.get(
	"/whatsapp/logs",
	auth(Role.ADMIN),
	NotificationController.getWhatsAppLogs,
);

router.patch(
	"/whatsapp/settings",
	auth(Role.ADMIN),
	validateRequest(NotificationValidation.UpdateWhatsAppSettingsZodSchema),
	NotificationController.updateWhatsAppSettings,
);

router.post(
	"/whatsapp/test",
	auth(Role.ADMIN),
	whatsappTestRateLimit,
	NotificationController.sendWhatsAppTest,
);

export const NotificationRoutes = router;
