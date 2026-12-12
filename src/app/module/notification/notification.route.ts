import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	summarySendRateLimit,
	telegramTestRateLimit,
	whatsappTestRateLimit,
} from "../../ratelimit/rateLimit";
import { NotificationController } from "./notification.controller";
import { NotificationValidation } from "./notification.validation";

const router = Router();

router.use("/whatsapp", requireFeature("whatsappAlerts"));
router.use("/telegram", requireFeature("telegramAlerts"));
router.use("/summary", requireFeature("telegramAlerts"));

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

router.get(
	"/telegram/status",
	auth(Role.ADMIN),
	NotificationController.getTelegramStatus,
);

router.get(
	"/telegram/logs",
	auth(Role.ADMIN),
	NotificationController.getTelegramLogs,
);

router.patch(
	"/telegram/settings",
	auth(Role.ADMIN),
	validateRequest(NotificationValidation.UpdateTelegramSettingsZodSchema),
	NotificationController.updateTelegramSettings,
);

router.post(
	"/telegram/test",
	auth(Role.ADMIN),
	telegramTestRateLimit,
	NotificationController.sendTelegramTest,
);

router.get(
	"/summary/settings",
	auth(Role.ADMIN),
	NotificationController.getSummarySettings,
);

router.patch(
	"/summary/settings",
	auth(Role.ADMIN),
	validateRequest(NotificationValidation.UpdateSummarySettingsZodSchema),
	NotificationController.updateSummarySettings,
);

router.post(
	"/summary/send-now",
	auth(Role.ADMIN),
	summarySendRateLimit,
	validateRequest(NotificationValidation.SendDailySummaryNowZodSchema),
	NotificationController.sendSummaryNow,
);

router.get(
	"/summary/logs",
	auth(Role.ADMIN),
	NotificationController.getSummaryLogs,
);

export const NotificationRoutes = router;
