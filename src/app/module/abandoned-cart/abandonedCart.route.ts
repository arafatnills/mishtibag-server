import {
	type NextFunction,
	type Request,
	type Response,
	Router,
} from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	abandonedCartIpRateLimit,
	abandonedCartTokenRateLimit,
} from "../../ratelimit/rateLimit";
import { AppError } from "../../utils/AppError";
import { AbandonedCartController } from "./abandonedCart.controller";
import { AbandonedCartValidation } from "./abandonedCart.validation";

const MAX_PAYLOAD_BYTES = 32 * 1024;

function enforceSmallPayload(req: Request, _res: Response, next: NextFunction) {
	const contentLength = Number(req.headers["content-length"] || 0);
	const jsonLength = req.body ? Buffer.byteLength(JSON.stringify(req.body)) : 0;
	if (contentLength > MAX_PAYLOAD_BYTES || jsonLength > MAX_PAYLOAD_BYTES) {
		return next(new AppError(413, "Payload too large"));
	}
	next();
}

const publicRouter = Router();
publicRouter.use(requireFeature("abandonedCart"));

publicRouter.post(
	"/",
	enforceSmallPayload,
	abandonedCartIpRateLimit,
	abandonedCartTokenRateLimit,
	validateRequest(AbandonedCartValidation.UpsertAbandonedCartZodSchema),
	AbandonedCartController.upsertAbandonedCart,
);

const adminRouter = Router();
adminRouter.use(requireFeature("abandonedCart"));

adminRouter.get(
	"/",
	auth(Role.ADMIN),
	AbandonedCartController.getAbandonedCartsAdmin,
);

adminRouter.post(
	"/cleanup",
	auth(Role.ADMIN),
	AbandonedCartController.cleanupExpiredAdmin,
);

adminRouter.delete(
	"/",
	auth(Role.ADMIN),
	validateRequest(AbandonedCartValidation.BulkDeleteAbandonedCartZodSchema),
	AbandonedCartController.bulkDeleteAbandonedCartsAdmin,
);

adminRouter.get(
	"/:id",
	auth(Role.ADMIN),
	AbandonedCartController.getAbandonedCartByIdAdmin,
);

adminRouter.patch(
	"/:id",
	auth(Role.ADMIN),
	validateRequest(AbandonedCartValidation.UpdateAbandonedCartZodSchema),
	AbandonedCartController.updateAbandonedCartAdmin,
);

adminRouter.delete(
	"/:id",
	auth(Role.ADMIN),
	AbandonedCartController.deleteAbandonedCartAdmin,
);

export const AbandonedCartPublicRoutes = publicRouter;
export const AbandonedCartAdminRoutes = adminRouter;
