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

const getTelegramStatus = catchAsync(async (_req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await NotificationServices.getTelegramStatus();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Telegram notification status retrieved successfully",
		data: result,
	});
});

const updateTelegramSettings = catchAsync(
	async (req: Request, res: Response) => {
		const result = await NotificationServices.updateTelegramSettings(req.body);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Telegram notification settings updated successfully",
			data: result,
		});
	},
);

const sendTelegramTest = catchAsync(async (_req: Request, res: Response) => {
	const result = await NotificationServices.sendTelegramTestAlert();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: result.success
			? "Telegram test alert sent successfully"
			: result.errorMessage || "Telegram test alert failed",
		data: result,
	});
});

const getTelegramLogs = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await NotificationServices.getTelegramLogs(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Telegram notification logs retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const getSummarySettings = catchAsync(async (_req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await NotificationServices.getSummarySettings();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Daily summary settings retrieved successfully",
		data: result,
	});
});

const updateSummarySettings = catchAsync(
	async (req: Request, res: Response) => {
		const result = await NotificationServices.updateSummarySettings(req.body);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Daily summary settings updated successfully",
			data: result,
		});
	},
);

const sendSummaryNow = catchAsync(async (req: Request, res: Response) => {
	const date =
		typeof req.body?.date === "string" ? req.body.date.trim() : undefined;
	const result = await NotificationServices.sendDailySummaryNow(date);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: result.success
			? "Daily summary sent successfully"
			: result.errorMessage || "Daily summary could not be sent",
		data: result,
	});
});

const getSummaryLogs = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await NotificationServices.getSummaryAndLowStockLogs(
		req.query,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Summary and low-stock logs retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

export const NotificationController = {
	getWhatsAppStatus,
	getWhatsAppLogs,
	updateWhatsAppSettings,
	sendWhatsAppTest,
	getTelegramStatus,
	getTelegramLogs,
	updateTelegramSettings,
	sendTelegramTest,
	getSummarySettings,
	updateSummarySettings,
	sendSummaryNow,
	getSummaryLogs,
};
