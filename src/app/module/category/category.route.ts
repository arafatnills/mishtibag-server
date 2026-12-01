import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { upload } from "../../lib/multer";
import { auth } from "../../middleware/checkAuth";
import { CategoryController } from "./category.controller";

const router = Router();

// Public routes
router.get("/", CategoryController.getPublicCategories);
router.get(
	"/admin/all",
	auth(Role.ADMIN),
	CategoryController.getAllCategoriesAdmin,
);
router.get("/:slug", CategoryController.getCategoryBySlug);

// Admin routes
router.post(
	"/",
	auth(Role.ADMIN),
	upload.single("image"),
	CategoryController.createCategory,
);

router.patch(
	"/:id",
	auth(Role.ADMIN),
	upload.single("image"),
	CategoryController.updateCategory,
);

router.delete("/:id", auth(Role.ADMIN), CategoryController.deleteCategory);

export const CategoryRoutes = router;
