import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { SettingServices } from "./setting.service";

const getSiteSetting = catchAsync(async (_req: Request, res: Response) => {
	const result = await SettingServices.getSiteSetting();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Site settings retrieved successfully",
		data: result,
	});
});

const updateSiteSetting = catchAsync(async (req: Request, res: Response) => {
	const result = await SettingServices.updateSiteSetting(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Site settings updated successfully",
		data: result,
	});
});

const triggerRebuild = catchAsync(async (_req: Request, res: Response) => {
	const result = await SettingServices.triggerRebuild();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Static site rebuild triggered successfully",
		data: result,
	});
});

export const SettingController = {
	getSiteSetting,
	updateSiteSetting,
	triggerRebuild,
};
