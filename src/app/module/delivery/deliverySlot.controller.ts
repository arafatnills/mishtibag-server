import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { DeliverySlotServices } from "./deliverySlot.service";

const getPublicAvailableSlots = catchAsync(
	async (req: Request, res: Response) => {
		const result = await DeliverySlotServices.getPublicAvailableSlots(
			req.query as Record<string, unknown>,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Available delivery slots retrieved",
			data: result,
		});
	},
);

const getAdminOverview = catchAsync(async (_req: Request, res: Response) => {
	const result = await DeliverySlotServices.getAdminSlotsOverview();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Delivery slots overview retrieved",
		data: result,
	});
});

const createSlot = catchAsync(async (req: Request, res: Response) => {
	const result = await DeliverySlotServices.createSlot(req.body);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Delivery slot created",
		data: result,
	});
});

const updateSlot = catchAsync(async (req: Request, res: Response) => {
	const result = await DeliverySlotServices.updateSlot(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Delivery slot updated",
		data: result,
	});
});

const deleteSlot = catchAsync(async (req: Request, res: Response) => {
	await DeliverySlotServices.deleteSlot(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Delivery slot deleted",
		data: null,
	});
});

const addBlackoutDate = catchAsync(async (req: Request, res: Response) => {
	const result = await DeliverySlotServices.addBlackoutDate(req.body);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Blackout date added",
		data: result,
	});
});

const deleteBlackoutDate = catchAsync(async (req: Request, res: Response) => {
	await DeliverySlotServices.deleteBlackoutDate(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Blackout date removed",
		data: null,
	});
});

const updateSlotSettings = catchAsync(async (req: Request, res: Response) => {
	const result = await DeliverySlotServices.updateSlotSettings(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Delivery schedule rules updated",
		data: result,
	});
});

export const DeliverySlotControllers = {
	getPublicAvailableSlots,
	getAdminOverview,
	createSlot,
	updateSlot,
	deleteSlot,
	addBlackoutDate,
	deleteBlackoutDate,
	updateSlotSettings,
};
