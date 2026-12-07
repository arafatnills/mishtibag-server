import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AnalyticsServices } from "./analytics.service";

const getDashboardAnalytics = catchAsync(
	async (req: Request, res: Response) => {
		const result = await AnalyticsServices.getDashboardAnalytics(req.query);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Dashboard analytics retrieved successfully",
			data: result,
		});
	},
);

export const AnalyticsController = {
	getDashboardAnalytics,
};
