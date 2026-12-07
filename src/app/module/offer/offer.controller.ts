import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { OfferServices } from "./offer.service";

const getPublicActiveOffers = catchAsync(
	async (req: Request, res: Response) => {
		const result = await OfferServices.getPublicActiveOffers(req.query);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Active offers retrieved successfully",
			data: result.data,
			meta: result.meta,
		});
	},
);

const getAllOffersAdmin = catchAsync(async (req: Request, res: Response) => {
	const result = await OfferServices.getAllOffersAdmin(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Offers retrieved successfully",
		data: result.data,
		meta: result.meta,
	});
});

const createOffer = catchAsync(async (req: Request, res: Response) => {
	const result = await OfferServices.createOffer(req.body);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Offer created successfully",
		data: result,
	});
});

const updateOffer = catchAsync(async (req: Request, res: Response) => {
	const result = await OfferServices.updateOffer(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Offer updated successfully",
		data: result,
	});
});

const deleteOffer = catchAsync(async (req: Request, res: Response) => {
	await OfferServices.deleteOffer(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Offer deleted successfully",
		data: null,
	});
});

export const OfferController = {
	getPublicActiveOffers,
	getAllOffersAdmin,
	createOffer,
	updateOffer,
	deleteOffer,
};
