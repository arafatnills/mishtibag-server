import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { SettingController } from "./setting.controller";
import { SettingValidation } from "./setting.validation";

const router = Router();

router.get("/", SettingController.getSiteSetting);

router.patch(
	"/",
	auth(Role.ADMIN),
	validateRequest(SettingValidation.UpdateSiteSettingZodSchema),
	SettingController.updateSiteSetting,
);

router.post(
	"/trigger-rebuild",
	auth(Role.ADMIN),
	SettingController.triggerRebuild,
);

export const SettingRoutes = router;
