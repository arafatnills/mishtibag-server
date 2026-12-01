import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { PaymentController } from "./payment.controller";
import { PaymentValidation } from "./payment.validation";

const router = Router();

router.get("/admin/all", auth(Role.ADMIN), PaymentController.getPaymentsAdmin);

router.patch(
	"/admin/:id/verify",
	auth(Role.ADMIN),
	validateRequest(PaymentValidation.VerifyBkashZodSchema),
	PaymentController.verifyBkashPayment,
);

export const PaymentRoutes = router;
