import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { parseQuery } from "../../utils/queryValidation";
import { sendResponse } from "../../utils/sendResponse";
import { toValidationError } from "../../utils/zodHelpers";
import type { IBannerUploadFiles } from "./banner.interface";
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

const extractBannerFiles = (req: Request): IBannerUploadFiles => {
	const filesMap = req.files as
		| Record<string, Express.Multer.File[]>
		| undefined;
	return {
		image: req.file ?? filesMap?.image?.[0],
		mobileImage: filesMap?.mobileImage?.[0],
	};
};

const getPublicBanners = catchAsync(async (_req: Request, res: Response) => {
	const result = await BannerServices.getPublicBanners();
	res.setHeader(
		"Cache-Control",
		"public, max-age=30, stale-while-revalidate=60",
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Banners retrieved successfully",
		data: result,
	});
});

const getAllBannersAdmin = catchAsync(async (req: Request, res: Response) => {
	const query = parseQuery(
		BannerValidation.AdminBannerListQueryZodSchema,
		req.query,
	);
	const result = await BannerServices.getAllBannersAdmin(query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Banners retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const getBannerByIdAdmin = catchAsync(async (req: Request, res: Response) => {
	const result = await BannerServices.getBannerByIdAdmin(
		req.params.id as string,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Banner retrieved successfully",
		data: result,
	});
});

const createBanner = catchAsync(async (req: Request, res: Response) => {
	const raw = parseMultipartOrJson(req);
	const parsed = BannerValidation.CreateBannerZodSchema.safeParse(raw);
	if (!parsed.success) {
		throw toValidationError(parsed.error);
	}
	const files = extractBannerFiles(req);
	const result = await BannerServices.createBanner(parsed.data, files);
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
		throw toValidationError(parsed.error);
	}
	const files = extractBannerFiles(req);
	const result = await BannerServices.updateBanner(
		req.params.id as string,
		parsed.data,
		files,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Banner updated successfully",
		data: result,
	});
});

const reorderBanners = catchAsync(async (req: Request, res: Response) => {
	const parsed = BannerValidation.ReorderBannersZodSchema.safeParse(req.body);
	if (!parsed.success) {
		throw toValidationError(parsed.error);
	}
	const result = await BannerServices.reorderBanners(parsed.data);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Banners reordered successfully",
		data: result,
	});
});

const updateAutoplaySettings = catchAsync(
	async (req: Request, res: Response) => {
		const parsed = BannerValidation.UpdateBannerAutoplayZodSchema.safeParse(
			req.body,
		);
		if (!parsed.success) {
			throw toValidationError(parsed.error);
		}
		const result = await BannerServices.updateAutoplaySettings(parsed.data);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Banner autoplay settings updated successfully",
			data: result,
		});
	},
);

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
	getBannerByIdAdmin,
	createBanner,
	updateBanner,
	reorderBanners,
	updateAutoplaySettings,
	deleteBanner,
};
