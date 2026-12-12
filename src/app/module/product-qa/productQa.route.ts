import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import {
	publicConfigRateLimit,
	qaSubmitRateLimit,
} from "../../ratelimit/rateLimit";
import { ProductQaController } from "./productQa.controller";
import { ProductQaValidation } from "./productQa.validation";

const publicRouter = Router();
publicRouter.use(requireFeature("productQa"));

publicRouter.get(
	"/product/:productId",
	publicConfigRateLimit,
	ProductQaController.getPublicProductQuestions,
);

publicRouter.post(
	"/",
	qaSubmitRateLimit,
	validateRequest(ProductQaValidation.CreateProductQuestionZodSchema),
	ProductQaController.createPublicQuestion,
);

const adminRouter = Router();
adminRouter.use(auth(Role.ADMIN), requireFeature("productQa"));

adminRouter.get(
	"/unanswered-count",
	ProductQaController.getUnansweredCountAdmin,
);
adminRouter.get("/settings", ProductQaController.getSettingsAdmin);
adminRouter.patch(
	"/settings",
	validateRequest(ProductQaValidation.UpdateQaSettingsZodSchema),
	ProductQaController.updateSettingsAdmin,
);
adminRouter.get("/", ProductQaController.getAdminQuestions);
adminRouter.post(
	"/:id/answer",
	validateRequest(ProductQaValidation.AnswerProductQuestionZodSchema),
	ProductQaController.answerQuestionAdmin,
);
adminRouter.patch(
	"/:id",
	validateRequest(ProductQaValidation.UpdateProductQuestionAdminZodSchema),
	ProductQaController.updateQuestionAdmin,
);
adminRouter.delete("/:id", ProductQaController.deleteQuestionAdmin);

export const ProductQaPublicRoutes = publicRouter;
export const ProductQaAdminRoutes = adminRouter;
