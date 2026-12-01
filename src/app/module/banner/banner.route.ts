import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { upload } from "../../lib/multer";
import { auth } from "../../middleware/checkAuth";
import { BannerController } from "./banner.controller";

const router = Router();

router.get("/", BannerController.getPublicBanners);
router.get("/admin/all", auth(Role.ADMIN), BannerController.getAllBannersAdmin);

router.post(
	"/",
	auth(Role.ADMIN),
	upload.single("image"),
	BannerController.createBanner,
);

router.patch(
	"/:id",
	auth(Role.ADMIN),
	upload.single("image"),
	BannerController.updateBanner,
);

router.delete("/:id", auth(Role.ADMIN), BannerController.deleteBanner);

export const BannerRoutes = router;
