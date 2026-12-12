import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { RecommendationServices } from "./recommendation.service";

const searchSuggestions = catchAsync(async (req: Request, res: Response) => {
	const result = await RecommendationServices.searchSuggestions(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Search suggestions retrieved",
		data: result,
	});
});

const getFrequentlyBoughtTogether = catchAsync(
	async (req: Request, res: Response) => {
		const result =
			await RecommendationServices.getFrequentlyBoughtTogether(req.query);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Frequently bought together retrieved",
			data: result,
		});
	},
);

const validateRecentlyViewed = catchAsync(
	async (req: Request, res: Response) => {
		const result = await RecommendationServices.validateRecentlyViewed(
			req.body.ids,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Recently viewed products validated",
			data: result,
		});
	},
);

const getAdminRecommendations = catchAsync(
	async (req: Request, res: Response) => {
		const result =
			await RecommendationServices.getAdminRecommendations(req.query);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Recommendations retrieved",
			data: { items: result.data, settings: result.settings },
			meta: result.meta,
		});
	},
);

const recalculateAdmin = catchAsync(async (_req: Request, res: Response) => {
	const result = await RecommendationServices.recalculateCoPurchases();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Frequently bought together recalculated",
		data: result,
	});
});

const upsertFbtOverrideAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const result = await RecommendationServices.upsertFbtOverride(req.body);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Recommendation override saved",
			data: result,
		});
	},
);

const deleteFbtOverrideAdmin = catchAsync(
	async (req: Request, res: Response) => {
		await RecommendationServices.deleteFbtOverride(req.params.id as string);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Recommendation entry deleted",
			data: null,
		});
	},
);

const getSettingsAdmin = catchAsync(async (_req: Request, res: Response) => {
	const result = await RecommendationServices.getSettingsAdmin();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Recommendation settings retrieved",
		data: result,
	});
});

const updateSettingsAdmin = catchAsync(async (req: Request, res: Response) => {
	const result = await RecommendationServices.updateSettingsAdmin(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Recommendation settings updated",
		data: result,
	});
});

export const RecommendationController = {
	searchSuggestions,
	getFrequentlyBoughtTogether,
	validateRecentlyViewed,
	getAdminRecommendations,
	recalculateAdmin,
	upsertFbtOverrideAdmin,
	deleteFbtOverrideAdmin,
	getSettingsAdmin,
	updateSettingsAdmin,
};
