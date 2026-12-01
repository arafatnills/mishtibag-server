import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { AnalyticsController } from "./analytics.controller";

const router = Router();

router.get(
	"/dashboard",
	auth(Role.ADMIN),
	AnalyticsController.getDashboardAnalytics,
);

export const AnalyticsRoutes = router;
