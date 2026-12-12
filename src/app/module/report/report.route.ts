import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { exportCsvRateLimit, reportRateLimit } from "../../ratelimit/rateLimit";
import { ReportController } from "./report.controller";

const router = Router();
router.use(requireFeature("reports"));

router.get(
	"/overview",
	auth(Role.ADMIN),
	reportRateLimit,
	ReportController.getOverview,
);
router.get(
	"/sales-by-day",
	auth(Role.ADMIN),
	reportRateLimit,
	ReportController.getSalesByDay,
);
router.get(
	"/sales-by-product",
	auth(Role.ADMIN),
	reportRateLimit,
	ReportController.getSalesByProduct,
);
router.get(
	"/sales-by-district",
	auth(Role.ADMIN),
	reportRateLimit,
	ReportController.getSalesByDistrict,
);
router.get(
	"/courier",
	auth(Role.ADMIN),
	reportRateLimit,
	ReportController.getCourierReport,
);
router.get(
	"/coupons",
	auth(Role.ADMIN),
	reportRateLimit,
	ReportController.getCouponsReport,
);
router.get(
	"/abandoned-carts",
	auth(Role.ADMIN),
	reportRateLimit,
	ReportController.getAbandonedCartsReport,
);

router.get(
	"/export/orders",
	auth(Role.ADMIN),
	exportCsvRateLimit,
	ReportController.exportOrdersCsv,
);
router.get(
	"/export/products",
	auth(Role.ADMIN),
	exportCsvRateLimit,
	ReportController.exportProductsCsv,
);
router.get(
	"/export/districts",
	auth(Role.ADMIN),
	exportCsvRateLimit,
	ReportController.exportDistrictsCsv,
);
router.get(
	"/export/customers",
	auth(Role.ADMIN),
	exportCsvRateLimit,
	ReportController.exportCustomersCsv,
);

export const ReportRoutes = router;
