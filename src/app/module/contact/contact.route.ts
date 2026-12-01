import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { contactRateLimit } from "../../ratelimit/rateLimit";
import { ContactController } from "./contact.controller";
import { ContactValidation } from "./contact.validation";

const router = Router();

router.post(
	"/",
	contactRateLimit,
	validateRequest(ContactValidation.CreateContactZodSchema),
	ContactController.createMessage,
);

router.get(
	"/admin/all",
	auth(Role.ADMIN),
	ContactController.getAllMessagesAdmin,
);
router.patch("/:id/read", auth(Role.ADMIN), ContactController.markAsRead);
router.delete("/:id", auth(Role.ADMIN), ContactController.deleteMessage);

export const ContactRoutes = router;
