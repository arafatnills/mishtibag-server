import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { TestimonialController } from "./testimonial.controller";
import { TestimonialValidation } from "./testimonial.validation";

const router = Router();

router.get("/", TestimonialController.getPublicTestimonials);
router.get(
	"/admin/all",
	auth(Role.ADMIN),
	TestimonialController.getAllTestimonialsAdmin,
);

router.post(
	"/",
	auth(Role.ADMIN),
	validateRequest(TestimonialValidation.CreateTestimonialZodSchema),
	TestimonialController.createTestimonial,
);

router.patch(
	"/:id",
	auth(Role.ADMIN),
	validateRequest(TestimonialValidation.UpdateTestimonialZodSchema),
	TestimonialController.updateTestimonial,
);

router.delete(
	"/:id",
	auth(Role.ADMIN),
	TestimonialController.deleteTestimonial,
);

export const TestimonialRoutes = router;
