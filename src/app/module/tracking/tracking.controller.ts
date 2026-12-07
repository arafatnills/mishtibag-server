import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { extractClientIp } from "./meta.service";
import { TrackingServices } from "./tracking.service";

function getRequestMeta(req: Request) {
	return {
		clientIpAddress: extractClientIp(
			req.headers as Record<string, string | string[] | undefined>,
			req.ip || req.socket.remoteAddress,
		),
		clientUserAgent: req.get("user-agent") || undefined,
		refererUrl: req.get("referer") || undefined,
	};
}

const trackPublicEvent = catchAsync(async (req: Request, res: Response) => {
	const result = await TrackingServices.trackPublicMirroredEvent(
		req.body,
		getRequestMeta(req),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Event processed",
		data: {
			status: result.status,
		},
	});
});

const getMetaStatus = catchAsync(async (_req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await TrackingServices.getMetaTrackingStatus();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Meta tracking status retrieved successfully",
		data: result,
	});
});

const getMetaLogs = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await TrackingServices.getMetaTrackingLogs(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Meta tracking logs retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const updateMetaSettings = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await TrackingServices.updateMetaTrackingSettings(
		req.body.metaTrackingEnabled,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Meta tracking settings updated successfully",
		data: result,
	});
});

const sendMetaTest = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await TrackingServices.sendMetaTestEvent(getRequestMeta(req));
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: result.success
			? "Meta test event sent successfully"
			: result.errorMessage || "Meta test event failed",
		data: result,
	});
});

export const TrackingController = {
	trackPublicEvent,
	getMetaStatus,
	getMetaLogs,
	updateMetaSettings,
	sendMetaTest,
};
