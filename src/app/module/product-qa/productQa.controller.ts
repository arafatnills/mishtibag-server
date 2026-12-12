import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { extractClientIp } from "../tracking/meta.service";
import { ProductQaServices } from "./productQa.service";

const getPublicProductQuestions = catchAsync(
	async (req: Request, res: Response) => {
		const result = await ProductQaServices.getPublicProductQuestions(
			req.params.productId as string,
			req.query,
		);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Product questions retrieved",
			data: result.data,
			meta: result.meta,
		});
	},
);

const createPublicQuestion = catchAsync(async (req: Request, res: Response) => {
	const ip = extractClientIp(
		req.headers as Record<string, string | string[] | undefined>,
		req.ip || req.socket.remoteAddress,
	);
	const result = await ProductQaServices.createPublicQuestion(req.body, ip);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "আপনার প্রশ্নটি জমা হয়েছে। অ্যাডমিন উত্তর দিলে এখানে দেখা যাবে।",
		data: result,
	});
});

const getUnansweredCountAdmin = catchAsync(
	async (_req: Request, res: Response) => {
		const result = await ProductQaServices.getUnansweredCount();
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Unanswered question count retrieved",
			data: result,
		});
	},
);

const getAdminQuestions = catchAsync(async (req: Request, res: Response) => {
	const result = await ProductQaServices.getAdminQuestions(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Admin questions retrieved",
		data: {
			items: result.data,
			unansweredCount: result.unansweredCount,
		},
		meta: result.meta,
	});
});

const answerQuestionAdmin = catchAsync(async (req: Request, res: Response) => {
	if (!req.user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
	}
	const result = await ProductQaServices.answerQuestionAdmin(
		req.params.id as string,
		req.body,
		req.user,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Question answered successfully",
		data: result,
	});
});

const updateQuestionAdmin = catchAsync(async (req: Request, res: Response) => {
	if (!req.user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
	}
	const result = await ProductQaServices.updateQuestionAdmin(
		req.params.id as string,
		req.body,
		req.user,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Question updated successfully",
		data: result,
	});
});

const deleteQuestionAdmin = catchAsync(async (req: Request, res: Response) => {
	await ProductQaServices.deleteQuestionAdmin(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Question deleted successfully",
		data: null,
	});
});

const getSettingsAdmin = catchAsync(async (_req: Request, res: Response) => {
	const result = await ProductQaServices.getSettingsAdmin();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Q&A settings retrieved",
		data: result,
	});
});

const updateSettingsAdmin = catchAsync(async (req: Request, res: Response) => {
	const result = await ProductQaServices.updateSettingsAdmin(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Q&A settings updated",
		data: result,
	});
});

export const ProductQaController = {
	getPublicProductQuestions,
	createPublicQuestion,
	getUnansweredCountAdmin,
	getAdminQuestions,
	answerQuestionAdmin,
	updateQuestionAdmin,
	deleteQuestionAdmin,
	getSettingsAdmin,
	updateSettingsAdmin,
};
