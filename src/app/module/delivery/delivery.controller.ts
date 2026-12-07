import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { DeliveryServices } from "./delivery.service";

const getPublicZones = catchAsync(async (_req: Request, res: Response) => {
	const result = await DeliveryServices.getPublicZones();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Delivery zones retrieved successfully",
		data: result,
	});
});

const getAllZonesAdmin = catchAsync(async (req: Request, res: Response) => {
	const result = await DeliveryServices.getAllZonesAdmin(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Delivery zones retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const calculateDeliveryCharge = catchAsync(
	async (req: Request, res: Response) => {
		const districtId = Number(req.query.districtId);
		const subtotal = Number(req.query.subtotal) || 0;
		const result = await DeliveryServices.calculateDeliveryCharge(
			districtId,
			subtotal,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Delivery charge calculated successfully",
			data: result,
		});
	},
);

const createZone = catchAsync(async (req: Request, res: Response) => {
	const result = await DeliveryServices.createZone(req.body);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Delivery zone created successfully",
		data: result,
	});
});

const updateZone = catchAsync(async (req: Request, res: Response) => {
	const result = await DeliveryServices.updateZone(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Delivery zone updated successfully",
		data: result,
	});
});

const deleteZone = catchAsync(async (req: Request, res: Response) => {
	await DeliveryServices.deleteZone(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Delivery zone deleted successfully",
		data: null,
	});
});

const updateDistrictDelivery = catchAsync(
	async (req: Request, res: Response) => {
		const districtId = Number(req.params.id);
		const result = await DeliveryServices.updateDistrictDelivery(
			districtId,
			req.body,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "District delivery settings updated successfully",
			data: result,
		});
	},
);

export const DeliveryController = {
	getPublicZones,
	getAllZonesAdmin,
	calculateDeliveryCharge,
	createZone,
	updateZone,
	deleteZone,
	updateDistrictDelivery,
};
