import httpStatus from "http-status";
import { deleteFromCloudinary, uploadToCloudinary } from "../../lib/cloudinary";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import type {
	ICreateBannerPayload,
	IUpdateBannerPayload,
} from "./banner.interface";

const getPublicBanners = async () => {
	return prisma.banner.findMany({
		where: { isActive: true },
		orderBy: { sortOrder: "asc" },
	});
};

const getAllBannersAdmin = async () => {
	return prisma.banner.findMany({
		orderBy: { sortOrder: "asc" },
	});
};

const createBanner = async (
	payload: ICreateBannerPayload,
	file?: Express.Multer.File,
) => {
	let imageUrl = payload.imageUrl || "";
	let imagePublicId: string | undefined;

	if (file) {
		const uploaded = await uploadToCloudinary(file.buffer, "banners");
		imageUrl = uploaded.url;
		imagePublicId = uploaded.publicId;
	}

	if (!imageUrl) {
		throw new AppError(httpStatus.BAD_REQUEST, "Banner image is required");
	}

	return prisma.banner.create({
		data: {
			...payload,
			imageUrl,
			imagePublicId,
		},
	});
};

const updateBanner = async (
	id: string,
	payload: IUpdateBannerPayload,
	file?: Express.Multer.File,
) => {
	const existing = await prisma.banner.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Banner not found");
	}

	let imageUrl = payload.imageUrl;
	let imagePublicId = existing.imagePublicId;

	if (file) {
		const uploaded = await uploadToCloudinary(file.buffer, "banners");
		imageUrl = uploaded.url;
		imagePublicId = uploaded.publicId;
		if (existing.imagePublicId) {
			await deleteFromCloudinary(existing.imagePublicId);
		}
	}

	return prisma.banner.update({
		where: { id },
		data: {
			...payload,
			...(imageUrl !== undefined && { imageUrl }),
			...(imagePublicId !== undefined && { imagePublicId }),
		},
	});
};

const deleteBanner = async (id: string) => {
	const existing = await prisma.banner.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Banner not found");
	}

	await prisma.banner.delete({ where: { id } });
	if (existing.imagePublicId) {
		await deleteFromCloudinary(existing.imagePublicId);
	}
	return null;
};

export const BannerServices = {
	getPublicBanners,
	getAllBannersAdmin,
	createBanner,
	updateBanner,
	deleteBanner,
};
