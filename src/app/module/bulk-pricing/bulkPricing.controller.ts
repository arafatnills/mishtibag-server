import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { BulkPricingServices } from "./bulkPricing.service";

const getPublicTiersByProduct = catchAsync(
	async (req: Request, res: Response) => {
		const result = await BulkPricingServices.getPublicTiersByProduct(
			req.params.productId as string,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Bulk price tiers retrieved successfully",
			data: result,
		});
	},
);

const validateCartWithTiers = catchAsync(
	async (req: Request, res: Response) => {
		const result = await BulkPricingServices.validateCartWithTiers(
			req.body.items,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Cart pricing validated successfully",
			data: result,
		});
	},
);

const getAdminTiers = catchAsync(async (req: Request, res: Response) => {
	const result = await BulkPricingServices.getAdminTiers(
		req.query as Record<string, unknown>,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Bulk price tiers fetched successfully",
		meta: result.meta,
		data: result.items,
	});
});

const createTier = catchAsync(async (req: Request, res: Response) => {
	const result = await BulkPricingServices.createTier(req.body);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Bulk price tier created successfully",
		data: result,
	});
});

const updateTier = catchAsync(async (req: Request, res: Response) => {
	const result = await BulkPricingServices.updateTier(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Bulk price tier updated successfully",
		data: result,
	});
});

const deleteTier = catchAsync(async (req: Request, res: Response) => {
	await BulkPricingServices.deleteTier(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Bulk price tier deleted successfully",
		data: null,
	});
});

export const BulkPricingControllers = {
	getPublicTiersByProduct,
	validateCartWithTiers,
	getAdminTiers,
	createTier,
	updateTier,
	deleteTier,
};
