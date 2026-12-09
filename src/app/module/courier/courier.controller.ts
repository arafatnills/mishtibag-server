import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { parseQuery } from "../../utils/queryValidation";
import { sendResponse } from "../../utils/sendResponse";
import { CourierServices } from "./courier.service";
import { CourierValidation } from "./courier.validation";

const getSteadfastStatus = catchAsync(async (_req: Request, res: Response) => {
	const result = await CourierServices.getStatus();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Steadfast courier status retrieved",
		data: result,
	});
});

const updateSteadfastSettings = catchAsync(
	async (req: Request, res: Response) => {
		const result = await CourierServices.updateSettings(req.body);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Courier settings updated",
			data: result,
		});
	},
);

const bookOrderWithSteadfast = catchAsync(
	async (req: Request, res: Response) => {
		if (!req.user) {
			throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
		}
		const result = await CourierServices.bookOrder(
			req.params.id as string,
			req.body || {},
			req.user,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Order booked with Steadfast Courier",
			data: result,
		});
	},
);

const bulkBookWithSteadfast = catchAsync(
	async (req: Request, res: Response) => {
		if (!req.user) {
			throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
		}
		const result = await CourierServices.bulkBookOrders(req.body, req.user);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Bulk courier booking completed",
			data: result,
		});
	},
);

const refreshOrderCourierStatus = catchAsync(
	async (req: Request, res: Response) => {
		const result = await CourierServices.refreshOrderStatus(
			req.params.id as string,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: result.cached
				? "Courier status served from 60s cache"
				: "Courier status refreshed",
			data: result,
		});
	},
);

const getOrderCourierTrackings = catchAsync(
	async (req: Request, res: Response) => {
		const result = await CourierServices.getOrderTrackings(
			req.params.id as string,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Courier tracking steps retrieved",
			data: result,
		});
	},
);

const getCustomerRisk = catchAsync(async (req: Request, res: Response) => {
	const query = parseQuery(
		CourierValidation.CustomerRiskQueryZodSchema,
		req.query,
	);
	const result = await CourierServices.getCustomerRisk(query.phone, {
		refresh: query.refresh === "true",
	});
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Customer delivery risk checked",
		data: result,
	});
});

const getSteadfastBalance = catchAsync(async (req: Request, res: Response) => {
	const force = req.query.force === "true";
	const result = await CourierServices.getBalance({ force });
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Steadfast balance retrieved",
		data: result,
	});
});

const getSteadfastPayments = catchAsync(async (req: Request, res: Response) => {
	const query = parseQuery(
		CourierValidation.CourierPaymentsQueryZodSchema,
		req.query,
	);
	const result = await CourierServices.getPayments(query.page);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Steadfast payments retrieved",
		data: result,
	});
});

const createPickupRequest = catchAsync(async (req: Request, res: Response) => {
	const result = await CourierServices.requestPickup(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Pickup request submitted to Steadfast",
		data: result,
	});
});

const createReturnRequest = catchAsync(async (req: Request, res: Response) => {
	const result = await CourierServices.requestReturn(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Return request submitted to Steadfast",
		data: result,
	});
});

const receiveSteadfastWebhook = catchAsync(
	async (req: Request, res: Response) => {
		const result = await CourierServices.handleWebhook(
			{
				authorization: req.get("authorization"),
				webhookTokenHeader: req.get("x-webhook-token"),
			},
			req.body,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Webhook received",
			data: result,
		});
	},
);

const getSteadfastLogs = catchAsync(async (req: Request, res: Response) => {
	const query = parseQuery(
		CourierValidation.CourierLogsQueryZodSchema,
		req.query,
	);
	const result = await CourierServices.getEventLogs(query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Courier event logs retrieved",
		data: result.data,
		meta: result.meta,
	});
});

export const CourierController = {
	getSteadfastStatus,
	getSteadfastLogs,
	updateSteadfastSettings,
	bookOrderWithSteadfast,
	bulkBookWithSteadfast,
	refreshOrderCourierStatus,
	getOrderCourierTrackings,
	getCustomerRisk,
	getSteadfastBalance,
	getSteadfastPayments,
	createPickupRequest,
	createReturnRequest,
	receiveSteadfastWebhook,
};
