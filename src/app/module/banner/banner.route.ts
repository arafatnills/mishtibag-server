import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { upload } from "../../lib/multer";
import { auth } from "../../middleware/checkAuth";
import { requireFeature } from "../../middleware/featureGate.middleware";
import { BannerController } from "./banner.controller";

const router = Router();

const uploadBannerImages = upload.fields([
	{ name: "image", maxCount: 1 },
	{ name: "mobileImage", maxCount: 1 },
]);

router.get("/", BannerController.getPublicBanners);
router.use(requireFeature("heroBanners"));
router.get("/admin/all", auth(Role.ADMIN), BannerController.getAllBannersAdmin);
router.get("/admin/:id", auth(Role.ADMIN), BannerController.getBannerByIdAdmin);
router.patch(
	"/admin/reorder",
	auth(Role.ADMIN),
	BannerController.reorderBanners,
);
router.patch("/reorder", auth(Role.ADMIN), BannerController.reorderBanners);
router.patch(
	"/admin/autoplay",
	auth(Role.ADMIN),
	BannerController.updateAutoplaySettings,
);

router.post(
	"/",
	auth(Role.ADMIN),
	uploadBannerImages,
	BannerController.createBanner,
);

router.patch(
	"/:id",
	auth(Role.ADMIN),
	uploadBannerImages,
	BannerController.updateBanner,
);

router.delete("/:id", auth(Role.ADMIN), BannerController.deleteBanner);

export const BannerRoutes = router;
