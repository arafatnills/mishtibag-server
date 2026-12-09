import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { CustomerServices } from "./customer.service";

const getCustomersAdmin = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await CustomerServices.getCustomersAdmin(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Customers retrieved successfully",
		data,
		meta,
	});
});

const getCustomerOrdersAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const result = await CustomerServices.getCustomerOrdersAdmin(
			req.params.phone as string,
			req.query,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Customer orders retrieved successfully",
			data: result.data,
			meta: result.meta,
		});
	},
);

const lookupCustomerByPhone = catchAsync(
	async (req: Request, res: Response) => {
		const rawPhone = typeof req.query.phone === "string" ? req.query.phone : "";
		const result = await CustomerServices.lookupCustomerByPhone(rawPhone);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: result.found
				? "Customer record found"
				: "No previous order for this phone",
			data: result,
		});
	},
);

export const CustomerController = {
	getCustomersAdmin,
	getCustomerOrdersAdmin,
	lookupCustomerByPhone,
};
