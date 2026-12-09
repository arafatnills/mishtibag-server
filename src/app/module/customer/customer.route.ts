import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { adminCustomerLookupRateLimit } from "../../ratelimit/rateLimit";
import { CustomerController } from "./customer.controller";

const router = Router();
const adminRouter = Router();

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

// Mounted on /api/v1/admin/customers
adminRouter.get(
	"/lookup",
	auth(Role.ADMIN),
	adminCustomerLookupRateLimit,
	CustomerController.lookupCustomerByPhone,
);

export const CustomerRoutes = router;
export const CustomerAdminLookupRoutes = adminRouter;
