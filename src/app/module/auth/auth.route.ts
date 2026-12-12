import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { loginRateLimit } from "../../ratelimit/rateLimit";
import { AuthController } from "./auth.controller";
import { AuthValidation } from "./auth.validation";

const router = Router();

router.post(
	"/login",
	loginRateLimit,
	validateRequest(AuthValidation.LoginZodSchema),
	AuthController.loginUser,
);

router.get(
	"/me",
	auth(Role.ADMIN, Role.CUSTOMER, Role.SUPER_ADMIN),
	AuthController.getMe,
);

router.post("/refresh-token", AuthController.refreshToken);

router.patch(
	"/change-password",
	auth(Role.ADMIN, Role.CUSTOMER, Role.SUPER_ADMIN),
	validateRequest(AuthValidation.ChangePasswordZodSchema),
	AuthController.changePassword,
);

router.patch(
	"/profile",
	auth(Role.ADMIN, Role.CUSTOMER, Role.SUPER_ADMIN),
	validateRequest(AuthValidation.UpdateProfileZodSchema),
	AuthController.updateProfile,
);

router.post("/logout", AuthController.logout);

export const AuthRoutes = router;
