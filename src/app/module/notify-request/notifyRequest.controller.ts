import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { NotifyRequestServices } from "./notifyRequest.service";

const createPublicNotifyRequest = catchAsync(
	async (req: Request, res: Response) => {
		const result = await NotifyRequestServices.createPublicNotifyRequest(
			req.body,
		);
		sendResponse(res, {
			statusCode: result.alreadySubscribed ? httpStatus.OK : httpStatus.CREATED,
			success: true,
			message: result.alreadySubscribed
				? "আপনার অনুরোধ ইতোমধ্যেই সংরক্ষিত আছে।"
				: "ধন্যবাদ! পণ্যটি এলে আপনাকে জানানো হবে।",
			data: result,
		});
	},
);

const getNotifyRequestsAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const result = await NotifyRequestServices.getNotifyRequestsAdmin(
			req.query as Record<string, string>,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Notify requests retrieved successfully",
			data: result.data,
			meta: result.meta,
		});
	},
);

const getNotifyDemandSummaryAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const result = await NotifyRequestServices.getNotifyDemandSummaryAdmin(
			req.query as Record<string, string>,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Notify demand summary retrieved successfully",
			data: result.data,
			meta: result.meta,
		});
	},
);

const notifyProductSubscribersAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const productId = String(req.params.productId || "");
		const result = await NotifyRequestServices.notifyProductSubscribersAdmin(
			productId,
			req.body || {},
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message:
				result.notifiedCount > 0
					? `${result.notifiedCount} জন গ্রাহককে নোটিফাই করা হয়েছে`
					: "কোনো পেন্ডিং অনুরোধ নেই",
			data: result,
		});
	},
);

const updateNotifyRequestStatusAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const id = String(req.params.id || "");
		const result = await NotifyRequestServices.updateNotifyRequestStatusAdmin(
			id,
			req.body.status,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Notify request status updated successfully",
			data: result,
		});
	},
);

const deleteNotifyRequestAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const id = String(req.params.id || "");
		await NotifyRequestServices.deleteNotifyRequestAdmin(id);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Notify request deleted successfully",
			data: null,
		});
	},
);

const getNotifySettingsAdmin = catchAsync(
	async (_req: Request, res: Response) => {
		const result = await NotifyRequestServices.getNotifySettingsAdmin();
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Notify settings retrieved successfully",
			data: result,
		});
	},
);

const updateNotifySettingsAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const result = await NotifyRequestServices.updateNotifySettingsAdmin(
			req.body,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Notify settings updated successfully",
			data: result,
		});
	},
);

const exportNotifyRequestsCsvAdmin = catchAsync(
	async (req: Request, res: Response) => {
		await NotifyRequestServices.exportNotifyRequestsCsvAdmin(
			req.query as Record<string, string>,
			req.user?.userId || "admin",
			res,
		);
	},
);

export const NotifyRequestController = {
	createPublicNotifyRequest,
	getNotifyRequestsAdmin,
	getNotifyDemandSummaryAdmin,
	notifyProductSubscribersAdmin,
	updateNotifyRequestStatusAdmin,
	deleteNotifyRequestAdmin,
	getNotifySettingsAdmin,
	updateNotifySettingsAdmin,
	exportNotifyRequestsCsvAdmin,
};
