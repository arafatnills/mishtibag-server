import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { BannerServices } from "./banner.service";
import { BannerValidation } from "./banner.validation";

const parseMultipartOrJson = (req: Request) => {
	if (typeof req.body?.data === "string") {
		try {
			return JSON.parse(req.body.data);
		} catch {
			throw new AppError(httpStatus.BAD_REQUEST, "Invalid JSON in data field");
		}
	}
	return req.body ?? {};
};

const getPublicBanners = catchAsync(async (_req: Request, res: Response) => {
	const result = await BannerServices.getPublicBanners();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Banners retrieved successfully",
		data: result,
	});
});

const getAllBannersAdmin = catchAsync(async (_req: Request, res: Response) => {
	const result = await BannerServices.getAllBannersAdmin();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Banners retrieved successfully",
		data: result,
	});
});

const createBanner = catchAsync(async (req: Request, res: Response) => {
	const raw = parseMultipartOrJson(req);
	const parsed = BannerValidation.CreateBannerZodSchema.safeParse(raw);
	if (!parsed.success) {
		throw new AppError(httpStatus.BAD_REQUEST, parsed.error.issues[0].message);
	}
	const result = await BannerServices.createBanner(parsed.data, req.file);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Banner created successfully",
		data: result,
	});
});

const updateBanner = catchAsync(async (req: Request, res: Response) => {
	const raw = parseMultipartOrJson(req);
	const parsed = BannerValidation.UpdateBannerZodSchema.safeParse(raw);
	if (!parsed.success) {
		throw new AppError(httpStatus.BAD_REQUEST, parsed.error.issues[0].message);
	}
	const result = await BannerServices.updateBanner(
		req.params.id as string,
		parsed.data,
		req.file,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Banner updated successfully",
		data: result,
	});
});

const deleteBanner = catchAsync(async (req: Request, res: Response) => {
	await BannerServices.deleteBanner(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Banner deleted successfully",
		data: null,
	});
});

export const BannerController = {
	getPublicBanners,
	getAllBannersAdmin,
	createBanner,
	updateBanner,
	deleteBanner,
};
