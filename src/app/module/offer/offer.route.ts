import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { validateRequest } from "../../middleware/validateRequest";
import { OfferController } from "./offer.controller";
import { OfferValidation } from "./offer.validation";

const router = Router();
router.use(requireFeature("offers"));

router.get("/", OfferController.getPublicActiveOffers);
router.get("/admin/all", auth(Role.ADMIN), OfferController.getAllOffersAdmin);

router.post(
	"/",
	auth(Role.ADMIN),
	validateRequest(OfferValidation.CreateOfferZodSchema),
	OfferController.createOffer,
);

router.patch(
	"/:id",
	auth(Role.ADMIN),
	validateRequest(OfferValidation.UpdateOfferZodSchema),
	OfferController.updateOffer,
);

router.delete("/:id", auth(Role.ADMIN), OfferController.deleteOffer);

export const OfferRoutes = router;
