import { v2 as Cloudinary, type UploadApiResponse } from "cloudinary";
import httpStatus from "http-status";
import config from "../config";
import { AppError } from "../utils/AppError";

Cloudinary.config({
	cloud_name: config.cloudinary_cloud_name,
	api_key: config.cloudinary_api_key,
	api_secret: config.cloudinary_api_secret,
});

export const cloudinary = Cloudinary;

export const uploadToCloudinary = async (
	buffer: Buffer,
	subfolder = "general",
): Promise<{ url: string; publicId: string }> => {
	if (
		!config.cloudinary_cloud_name ||
		!config.cloudinary_api_key ||
		!config.cloudinary_api_secret
	) {
		throw new AppError(
			httpStatus.INTERNAL_SERVER_ERROR,
			"Cloudinary credentials are not configured",
		);
	}

	const result = await new Promise<UploadApiResponse>((resolve, reject) => {
		cloudinary.uploader
			.upload_stream(
				{
					folder: `${config.cloudinary_folder}/${subfolder}`,
					resource_type: "image",
				},
				(error, uploadResult) => {
					if (error) {
						return reject(error);
					}
					if (!uploadResult) {
						return reject(
							new AppError(
								httpStatus.INTERNAL_SERVER_ERROR,
								"No result returned from Cloudinary",
							),
						);
					}
					resolve(uploadResult);
				},
			)
			.end(buffer);
	});

	return {
		url: result.secure_url,
		publicId: result.public_id,
	};
};

export const deleteFromCloudinary = async (publicId?: string | null) => {
	if (!publicId) return;
	try {
		await cloudinary.uploader.destroy(publicId);
	} catch (error) {
		console.error("Failed to delete image from Cloudinary:", error);
	}
};
