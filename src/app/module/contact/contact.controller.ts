import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { ContactServices } from "./contact.service";

const createMessage = catchAsync(async (req: Request, res: Response) => {
	const result = await ContactServices.createMessage(req.body);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "আপনার বার্তা সফলভাবে পাঠানো হয়েছে",
		data: result,
	});
});

const getAllMessagesAdmin = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await ContactServices.getAllMessagesAdmin(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Contact messages retrieved successfully",
		data,
		meta,
	});
});

const markAsRead = catchAsync(async (req: Request, res: Response) => {
	const isRead =
		req.body?.isRead !== undefined ? Boolean(req.body.isRead) : true;
	const result = await ContactServices.markAsRead(
		req.params.id as string,
		isRead,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Message status updated successfully",
		data: result,
	});
});

const deleteMessage = catchAsync(async (req: Request, res: Response) => {
	await ContactServices.deleteMessage(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Message deleted successfully",
		data: null,
	});
});

export const ContactController = {
	createMessage,
	getAllMessagesAdmin,
	markAsRead,
	deleteMessage,
};
