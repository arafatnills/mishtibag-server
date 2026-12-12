import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { ReportServices } from "./report.service";

const getOverview = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await ReportServices.getOverview(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Overview report retrieved successfully",
		data: result,
	});
});

const getSalesByDay = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await ReportServices.getSalesByDay(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Daily sales report retrieved successfully",
		data: result,
	});
});

const getSalesByProduct = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await ReportServices.getSalesByProduct(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Product sales report retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const getSalesByDistrict = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await ReportServices.getSalesByDistrict(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "District sales report retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const getCourierReport = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await ReportServices.getCourierReport(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Courier report retrieved successfully",
		data: result,
	});
});

const getCouponsReport = catchAsync(async (req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await ReportServices.getCouponsReport(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Coupons report retrieved successfully",
		data: result,
	});
});

const getAbandonedCartsReport = catchAsync(
	async (req: Request, res: Response) => {
		res.setHeader("Cache-Control", "no-store");
		const result = await ReportServices.getAbandonedCartsReport(req.query);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Abandoned carts report retrieved successfully",
			data: result,
		});
	},
);

const exportOrdersCsv = catchAsync(async (req: Request, res: Response) => {
	await ReportServices.streamCsvReport(
		"orders",
		req.query,
		req.user?.userId || "admin",
		res,
	);
});

const exportProductsCsv = catchAsync(async (req: Request, res: Response) => {
	await ReportServices.streamCsvReport(
		"products",
		req.query,
		req.user?.userId || "admin",
		res,
	);
});

const exportDistrictsCsv = catchAsync(async (req: Request, res: Response) => {
	await ReportServices.streamCsvReport(
		"districts",
		req.query,
		req.user?.userId || "admin",
		res,
	);
});

const exportCustomersCsv = catchAsync(async (req: Request, res: Response) => {
	await ReportServices.streamCsvReport(
		"customers",
		req.query,
		req.user?.userId || "admin",
		res,
	);
});

export const ReportController = {
	getOverview,
	getSalesByDay,
	getSalesByProduct,
	getSalesByDistrict,
	getCourierReport,
	getCouponsReport,
	getAbandonedCartsReport,
	exportOrdersCsv,
	exportProductsCsv,
	exportDistrictsCsv,
	exportCustomersCsv,
};
