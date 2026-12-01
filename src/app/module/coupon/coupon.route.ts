import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { CouponController } from "./coupon.controller";
import { CouponValidation } from "./coupon.validation";

const router = Router();

router.post(
	"/validate",
	validateRequest(CouponValidation.ValidateCouponZodSchema),
	CouponController.validateCoupon,
);

router.get("/admin/all", auth(Role.ADMIN), CouponController.getAllCouponsAdmin);

router.post(
	"/",
	auth(Role.ADMIN),
	validateRequest(CouponValidation.CreateCouponZodSchema),
	CouponController.createCoupon,
);

router.patch(
	"/:id",
	auth(Role.ADMIN),
	validateRequest(CouponValidation.UpdateCouponZodSchema),
	CouponController.updateCoupon,
);

router.delete("/:id", auth(Role.ADMIN), CouponController.deleteCoupon);

export const CouponRoutes = router;
