import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { PaymentServices } from "./payment.service";

const getPaymentsAdmin = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await PaymentServices.getPaymentsAdmin(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Payments retrieved successfully",
		data,
		meta,
	});
});

const verifyBkashPayment = catchAsync(async (req: Request, res: Response) => {
	const result = await PaymentServices.verifyBkashPayment(
		req.params.id as string,
		req.body,
		req.user!,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "bKash payment verification updated successfully",
		data: result,
	});
});

export const PaymentController = {
	getPaymentsAdmin,
	verifyBkashPayment,
};
