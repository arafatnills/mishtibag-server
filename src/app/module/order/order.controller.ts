import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { CourierServices } from "../courier/courier.service";
import { extractClientIp } from "../tracking/meta.service";
import { OrderServices } from "./order.service";
import { OrderValidation } from "./order.validation";

const createOrder = catchAsync(async (req: Request, res: Response) => {
	const ip = extractClientIp(
		req.headers as Record<string, string | string[] | undefined>,
		req.ip || req.socket.remoteAddress,
	);
	const result = await OrderServices.createOrder(req.body, ip, {
		clientIpAddress: ip,
		clientUserAgent: req.get("user-agent") || undefined,
		refererUrl: req.get("referer") || undefined,
	});
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Order placed successfully",
		data: result,
	});
});

const trackOrder = catchAsync(async (req: Request, res: Response) => {
	const parsed = OrderValidation.TrackOrderQueryZodSchema.safeParse(req.query);
	if (!parsed.success) {
		throw new AppError(httpStatus.BAD_REQUEST, parsed.error.issues[0].message);
	}

	const result = await OrderServices.trackOrder(parsed.data);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Orders retrieved successfully",
		data: {
			orders: result.orders,
			matchedOrderNumber: result.matchedOrderNumber,
		},
		meta: result.meta,
	});
});

const getAllOrdersAdmin = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await OrderServices.getAllOrdersAdmin(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Orders retrieved successfully",
		data,
		meta,
	});
});

const getOrderByIdAdmin = catchAsync(async (req: Request, res: Response) => {
	const result = await OrderServices.getOrderByIdAdmin(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Order details retrieved successfully",
		data: result,
	});
});

const updateOrderStatus = catchAsync(async (req: Request, res: Response) => {
	if (!req.user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
	}
	const result = await OrderServices.updateOrderStatus(
		req.params.id as string,
		req.body,
		req.user,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Order status updated successfully",
		data: result,
	});
});

const updateOrderPaymentStatus = catchAsync(
	async (req: Request, res: Response) => {
		if (!req.user) {
			throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
		}
		const result = await OrderServices.updateOrderPaymentStatus(
			req.params.id as string,
			req.body,
			req.user,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Payment status updated successfully",
			data: result,
		});
	},
);

const trackOrderCourierSteps = catchAsync(
	async (req: Request, res: Response) => {
		const parsed = OrderValidation.TrackOrderStepsQueryZodSchema.safeParse(
			req.query,
		);
		if (!parsed.success) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				parsed.error.issues[0].message,
			);
		}
		const result = await CourierServices.getPublicTrackSteps(parsed.data);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Courier tracking steps retrieved",
			data: result,
		});
	},
);

const createManualOrder = catchAsync(async (req: Request, res: Response) => {
	if (!req.user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
	}
	const ip = extractClientIp(
		req.headers as Record<string, string | string[] | undefined>,
		req.ip || req.socket.remoteAddress,
	);
	const result = await OrderServices.createManualOrder(req.body, req.user, ip);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Manual order created successfully",
		data: result,
	});
});

const previewManualOrder = catchAsync(async (req: Request, res: Response) => {
	const result = await OrderServices.previewManualOrder(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Manual order preview calculated",
		data: result,
	});
});

export const OrderController = {
	createOrder,
	previewManualOrder,
	createManualOrder,
	trackOrder,
	trackOrderCourierSteps,
	getAllOrdersAdmin,
	getOrderByIdAdmin,
	updateOrderStatus,
	updateOrderPaymentStatus,
};
