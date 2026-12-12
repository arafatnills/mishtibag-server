import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { toValidationError } from "../../utils/zodHelpers";
import { BundleFlashServices } from "./bundleFlash.service";
import { BundleFlashValidation } from "./bundleFlash.validation";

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

const getPublicBundles = catchAsync(async (req: Request, res: Response) => {
	const result = await BundleFlashServices.getPublicBundles(
		req.query as Record<string, unknown>,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Bundles retrieved",
		meta: result.meta,
		data: {
			items: result.items,
			serverTime: result.serverTime,
		},
	});
});

const getPublicBundleBySlug = catchAsync(
	async (req: Request, res: Response) => {
		const result = await BundleFlashServices.getPublicBundleBySlug(
			req.params.slug as string,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Bundle retrieved",
			data: result,
		});
	},
);

const getPublicFlashSales = catchAsync(async (_req: Request, res: Response) => {
	const result = await BundleFlashServices.getPublicFlashSales();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Active flash sales retrieved",
		data: result,
	});
});

const getAdminBundles = catchAsync(async (req: Request, res: Response) => {
	const result = await BundleFlashServices.getAdminBundles(
		req.query as Record<string, unknown>,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Admin bundles retrieved",
		meta: result.meta,
		data: result.items,
	});
});

const createBundle = catchAsync(async (req: Request, res: Response) => {
	const raw = parseMultipartOrJson(req);
	const parsed = BundleFlashValidation.CreateBundleZodSchema.safeParse(raw);
	if (!parsed.success) {
		throw toValidationError(parsed.error);
	}
	const result = await BundleFlashServices.createBundle(parsed.data, req.file);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Bundle created",
		data: result,
	});
});

const updateBundle = catchAsync(async (req: Request, res: Response) => {
	const raw = parseMultipartOrJson(req);
	const parsed = BundleFlashValidation.UpdateBundleZodSchema.safeParse(raw);
	if (!parsed.success) {
		throw toValidationError(parsed.error);
	}
	const result = await BundleFlashServices.updateBundle(
		req.params.id as string,
		parsed.data,
		req.file,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Bundle updated",
		data: result,
	});
});

const deleteBundle = catchAsync(async (req: Request, res: Response) => {
	await BundleFlashServices.deleteBundle(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Bundle deleted",
		data: null,
	});
});

const getAdminFlashSales = catchAsync(async (req: Request, res: Response) => {
	const result = await BundleFlashServices.getAdminFlashSales(
		req.query as Record<string, unknown>,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Admin flash sales retrieved",
		meta: result.meta,
		data: {
			items: result.items,
			serverTime: result.serverTime,
		},
	});
});

const createFlashSale = catchAsync(async (req: Request, res: Response) => {
	const result = await BundleFlashServices.createFlashSale(req.body);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Flash sale created",
		data: result,
	});
});

const updateFlashSale = catchAsync(async (req: Request, res: Response) => {
	const result = await BundleFlashServices.updateFlashSale(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Flash sale updated",
		data: result,
	});
});

const deleteFlashSale = catchAsync(async (req: Request, res: Response) => {
	await BundleFlashServices.deleteFlashSale(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Flash sale deleted",
		data: null,
	});
});

const getStackingSettings = catchAsync(async (_req: Request, res: Response) => {
	const result = await BundleFlashServices.getStackingSettings();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Stacking settings retrieved",
		data: result,
	});
});

const updateStackingSettings = catchAsync(
	async (req: Request, res: Response) => {
		const result = await BundleFlashServices.updateStackingSettings(req.body);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Stacking settings updated",
			data: result,
		});
	},
);

export const BundleFlashControllers = {
	getPublicBundles,
	getPublicBundleBySlug,
	getPublicFlashSales,
	getAdminBundles,
	createBundle,
	updateBundle,
	deleteBundle,
	getAdminFlashSales,
	createFlashSale,
	updateFlashSale,
	deleteFlashSale,
	getStackingSettings,
	updateStackingSettings,
};
