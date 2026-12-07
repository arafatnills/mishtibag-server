import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { CouponServices } from "./coupon.service";

const validateCoupon = catchAsync(async (req: Request, res: Response) => {
	const result = await CouponServices.validateCoupon(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Coupon applied successfully",
		data: result,
	});
});

const getAllCouponsAdmin = catchAsync(async (req: Request, res: Response) => {
	const result = await CouponServices.getAllCouponsAdmin(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Coupons retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const createCoupon = catchAsync(async (req: Request, res: Response) => {
	const result = await CouponServices.createCoupon(req.body);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Coupon created successfully",
		data: result,
	});
});

const updateCoupon = catchAsync(async (req: Request, res: Response) => {
	const result = await CouponServices.updateCoupon(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Coupon updated successfully",
		data: result,
	});
});

const deleteCoupon = catchAsync(async (req: Request, res: Response) => {
	await CouponServices.deleteCoupon(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Coupon deleted successfully",
		data: null,
	});
});

export const CouponController = {
	validateCoupon,
	getAllCouponsAdmin,
	createCoupon,
	updateCoupon,
	deleteCoupon,
};
