import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AbandonedCartServices } from "./abandonedCart.service";

const upsertAbandonedCart = catchAsync(async (req: Request, res: Response) => {
	await AbandonedCartServices.upsertAbandonedCart(req.body);
	res.status(httpStatus.OK).json({ ok: true });
});

const getAbandonedCartsAdmin = catchAsync(
	async (req: Request, res: Response) => {
		res.setHeader("Cache-Control", "no-store");
		const result = await AbandonedCartServices.getAbandonedCartsAdmin(
			req.query,
		);
		res.status(httpStatus.OK).json({
			success: true,
			statusCode: httpStatus.OK,
			message: "Abandoned carts retrieved successfully",
			data: result.data,
			meta: result.meta,
			summary: result.summary,
		});
	},
);

const getAbandonedCartByIdAdmin = catchAsync(
	async (req: Request, res: Response) => {
		res.setHeader("Cache-Control", "no-store");
		const result = await AbandonedCartServices.getAbandonedCartByIdAdmin(
			req.params.id as string,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Abandoned cart retrieved successfully",
			data: result,
		});
	},
);

const updateAbandonedCartAdmin = catchAsync(
	async (req: Request, res: Response) => {
		res.setHeader("Cache-Control", "no-store");
		const result = await AbandonedCartServices.updateAbandonedCartAdmin(
			req.params.id as string,
			req.body,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Abandoned cart updated successfully",
			data: result,
		});
	},
);

const deleteAbandonedCartAdmin = catchAsync(
	async (req: Request, res: Response) => {
		res.setHeader("Cache-Control", "no-store");
		const result = await AbandonedCartServices.deleteAbandonedCartAdmin(
			req.params.id as string,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Abandoned cart deleted successfully",
			data: result,
		});
	},
);

const bulkDeleteAbandonedCartsAdmin = catchAsync(
	async (req: Request, res: Response) => {
		res.setHeader("Cache-Control", "no-store");
		const result = await AbandonedCartServices.bulkDeleteAbandonedCartsAdmin(
			req.body,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Abandoned carts deleted successfully",
			data: result,
		});
	},
);

const cleanupExpiredAdmin = catchAsync(async (_req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const result = await AbandonedCartServices.cleanupExpiredAbandonedCarts();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Expired abandoned carts cleaned up successfully",
		data: result,
	});
});

export const AbandonedCartController = {
	upsertAbandonedCart,
	getAbandonedCartsAdmin,
	getAbandonedCartByIdAdmin,
	updateAbandonedCartAdmin,
	deleteAbandonedCartAdmin,
	bulkDeleteAbandonedCartsAdmin,
	cleanupExpiredAdmin,
};
