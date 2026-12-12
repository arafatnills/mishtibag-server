import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { backupHeartbeatRateLimit } from "../../ratelimit/rateLimit";
import { BackupController } from "./backup.controller";

const adminBackupRouter = Router();
adminBackupRouter.get(
	"/health",
	auth(Role.ADMIN),
	BackupController.getBackupHealth,
);

const webhookBackupRouter = Router();
webhookBackupRouter.post(
	"/backup-heartbeat",
	backupHeartbeatRateLimit,
	BackupController.recordHeartbeat,
);

export const AdminBackupRoutes = adminBackupRouter;
export const WebhookBackupRoutes = webhookBackupRouter;
