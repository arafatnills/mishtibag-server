import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { LocationServices } from "./location.service";

const getAllDistricts = catchAsync(async (req: Request, res: Response) => {
	const result = await LocationServices.getAllDistricts({
		search: req.query.search as string | undefined,
		page: req.query.page as string | undefined,
		limit: req.query.limit as string | undefined,
	});

	if (Array.isArray(result)) {
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Districts retrieved successfully",
			data: result,
		});
		return;
	}

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Districts retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const getThanasByDistrict = catchAsync(async (req: Request, res: Response) => {
	const districtId = Number(req.params.id);
	const result = await LocationServices.getThanasByDistrict(districtId);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Thanas retrieved successfully",
		data: result,
	});
});

export const LocationController = {
	getAllDistricts,
	getThanasByDistrict,
};
