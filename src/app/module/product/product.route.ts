import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { upload } from "../../lib/multer";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { ProductController } from "./product.controller";
import { ProductValidation } from "./product.validation";

const router = Router();

// Public routes
router.get("/", ProductController.getPublicProducts);
router.get(
	"/admin/all",
	auth(Role.ADMIN),
	ProductController.getAllProductsAdmin,
);
router.get(
	"/admin/:id",
	auth(Role.ADMIN),
	ProductController.getProductByIdAdmin,
);
router.get("/:slug", ProductController.getProductBySlug);

// Admin CRUD
router.post(
	"/",
	auth(Role.ADMIN),
	upload.array("images", 6),
	ProductController.createProduct,
);

router.patch(
	"/:id",
	auth(Role.ADMIN),
	upload.array("images", 6),
	ProductController.updateProduct,
);

router.delete("/:id", auth(Role.ADMIN), ProductController.deleteProduct);

router.post(
	"/:id/images",
	auth(Role.ADMIN),
	upload.array("images", 6),
	ProductController.uploadProductImages,
);

router.delete(
	"/:id/images/:imageId",
	auth(Role.ADMIN),
	ProductController.deleteProductImage,
);

router.post(
	"/:id/variants",
	auth(Role.ADMIN),
	validateRequest(ProductValidation.VariantInputZodSchema),
	ProductController.addVariant,
);

router.patch(
	"/:id/variants/:variantId",
	auth(Role.ADMIN),
	validateRequest(ProductValidation.VariantInputZodSchema.partial()),
	ProductController.updateVariant,
);

router.delete(
	"/:id/variants/:variantId",
	auth(Role.ADMIN),
	ProductController.deleteVariant,
);

export const ProductRoutes = router;
