import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { CustomerController } from "./customer.controller";

const router = Router();

router.get(
	"/admin/all",
	auth(Role.ADMIN),
	CustomerController.getCustomersAdmin,
);
router.get(
	"/admin/:phone/orders",
	auth(Role.ADMIN),
	CustomerController.getCustomerOrdersAdmin,
);

export const CustomerRoutes = router;
