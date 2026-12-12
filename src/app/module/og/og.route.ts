import { Router } from "express";
import { ogPublicRateLimit } from "../../ratelimit/rateLimit";
import { OgControllers } from "./og.controller";

const router = Router();

router.get("/product", ogPublicRateLimit, OgControllers.renderProductOg);
router.get("/product/view", ogPublicRateLimit, OgControllers.renderProductOg);
router.get(
	"/product/:slugOrId",
	ogPublicRateLimit,
	OgControllers.renderProductOg,
);

export const OgRoutes = router;
