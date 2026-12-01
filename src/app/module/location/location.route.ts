import { Router } from "express";
import { LocationController } from "./location.controller";

const router = Router();

router.get("/districts", LocationController.getAllDistricts);
router.get("/districts/:id/thanas", LocationController.getThanasByDistrict);

export const LocationRoutes = router;
