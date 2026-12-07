import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { NotificationServices } from "./notification.service";

const getWhatsAppStatus = catchAsync(async (_req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await NotificationServices.getWhatsAppStatus();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "WhatsApp notification status retrieved successfully",
		data: result,
	});
});

const updateWhatsAppSettings = catchAsync(
	async (req: Request, res: Response) => {
		const result = await NotificationServices.updateWhatsAppSettings(req.body);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "WhatsApp notification settings updated successfully",
			data: result,
		});
	},
);

const sendWhatsAppTest = catchAsync(async (_req: Request, res: Response) => {
	const result = await NotificationServices.sendWhatsAppTestAlert();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: result.success
			? "WhatsApp test alert sent successfully"
			: result.errorMessage || "WhatsApp test alert failed",
		data: result,
	});
});

const getWhatsAppLogs = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await NotificationServices.getWhatsAppLogs(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "WhatsApp notification logs retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

export const NotificationController = {
	getWhatsAppStatus,
	getWhatsAppLogs,
	updateWhatsAppSettings,
	sendWhatsAppTest,
};
