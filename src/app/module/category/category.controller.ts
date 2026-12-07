import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { toValidationError } from "../../utils/zodHelpers";
import { CategoryServices } from "./category.service";
import { CategoryValidation } from "./category.validation";

const parseMultipartOrJson = (req: Request) => {
	if (typeof req.body?.data === "string") {
		try {
			return JSON.parse(req.body.data);
		} catch {
			throw new AppError(httpStatus.BAD_REQUEST, "Invalid JSON in data field");
		}
	}
	return req.body ?? {};
};

const getPublicCategories = catchAsync(async (_req: Request, res: Response) => {
	const result = await CategoryServices.getPublicCategories();
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Categories retrieved successfully",
		data: result,
	});
});

const getAllCategoriesAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const result = await CategoryServices.getAllCategoriesAdmin(req.query);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Categories retrieved successfully",
			data: result.data,
			meta: result.meta,
		});
	},
);

const getCategoryBySlug = catchAsync(async (req: Request, res: Response) => {
	const result = await CategoryServices.getCategoryBySlug(
		req.params.slug as string,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Category retrieved successfully",
		data: result,
	});
});

const createCategory = catchAsync(async (req: Request, res: Response) => {
	const raw = parseMultipartOrJson(req);
	const parsed = CategoryValidation.CreateCategoryZodSchema.safeParse(raw);
	if (!parsed.success) {
		throw toValidationError(parsed.error);
	}

	const result = await CategoryServices.createCategory(parsed.data, req.file);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Category created successfully",
		data: result,
	});
});

const updateCategory = catchAsync(async (req: Request, res: Response) => {
	const raw = parseMultipartOrJson(req);
	const parsed = CategoryValidation.UpdateCategoryZodSchema.safeParse(raw);
	if (!parsed.success) {
		throw toValidationError(parsed.error);
	}

	const result = await CategoryServices.updateCategory(
		req.params.id as string,
		parsed.data,
		req.file,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Category updated successfully",
		data: result,
	});
});

const deleteCategory = catchAsync(async (req: Request, res: Response) => {
	await CategoryServices.deleteCategory(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Category deleted successfully",
		data: null,
	});
});

export const CategoryController = {
	getPublicCategories,
	getAllCategoriesAdmin,
	getCategoryBySlug,
	createCategory,
	updateCategory,
	deleteCategory,
};
