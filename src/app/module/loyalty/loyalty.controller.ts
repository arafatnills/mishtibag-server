import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { LoyaltyServices } from "./loyalty.service";

const checkLoyaltyPublic = catchAsync(async (req: Request, res: Response) => {
	const result = await LoyaltyServices.checkLoyaltyPublic(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Loyalty points balance retrieved",
		data: result,
	});
});

const validateReferralPublic = catchAsync(
	async (req: Request, res: Response) => {
		const result = await LoyaltyServices.validateReferralPublic(
			req.query as Record<string, unknown>,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Referral code validated",
			data: result,
		});
	},
);

const getSettings = catchAsync(async (_req: Request, res: Response) => {
	const result = await LoyaltyServices.getLoyaltySettings();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Loyalty & referral settings retrieved",
		data: result,
	});
});

const updateSettings = catchAsync(async (req: Request, res: Response) => {
	const result = await LoyaltyServices.adminUpdateLoyaltySettings(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Loyalty & referral settings updated",
		data: result,
	});
});

const listAccounts = catchAsync(async (req: Request, res: Response) => {
	const result = await LoyaltyServices.adminListAccounts(
		req.query as Record<string, unknown>,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Loyalty accounts retrieved",
		meta: result.meta,
		data: result.data,
	});
});

const listTransactions = catchAsync(async (req: Request, res: Response) => {
	const result = await LoyaltyServices.adminListTransactions(
		req.query as Record<string, unknown>,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Loyalty transactions retrieved",
		meta: result.meta,
		data: result.data,
	});
});

const listReferrals = catchAsync(async (req: Request, res: Response) => {
	const result = await LoyaltyServices.adminListReferrals(
		req.query as Record<string, unknown>,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Referrals retrieved",
		meta: result.meta,
		data: result.data,
	});
});

const adjustPoints = catchAsync(async (req: Request, res: Response) => {
	if (!req.user) {
		throw new Error("Admin user context missing");
	}
	const result = await LoyaltyServices.adminAdjustPoints(
		req.body,
		req.user,
		req.ip,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Loyalty points adjusted",
		data: result,
	});
});

const exportAccountsCsv = catchAsync(async (_req: Request, res: Response) => {
	await LoyaltyServices.adminExportAccountsCsv(res);
});

export const LoyaltyControllers = {
	checkLoyaltyPublic,
	validateReferralPublic,
	getSettings,
	updateSettings,
	listAccounts,
	listTransactions,
	listReferrals,
	adjustPoints,
	exportAccountsCsv,
};
