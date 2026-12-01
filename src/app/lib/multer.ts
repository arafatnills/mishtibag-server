import httpStatus from "http-status";
import multer from "multer";
import { AppError } from "../utils/AppError";

const ALLOWED_MIME_TYPES = [
	"image/jpeg",
	"image/jpg",
	"image/png",
	"image/webp",
];

const storage = multer.memoryStorage();

export const upload = multer({
	storage,
	limits: {
		fileSize: 5 * 1024 * 1024, // 5 MB max per image
	},
	fileFilter: (_req, file, cb) => {
		if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
			cb(
				new AppError(
					httpStatus.BAD_REQUEST,
					"Only JPG, PNG, and WebP images are allowed",
				),
			);
			return;
		}
		cb(null, true);
	},
});
