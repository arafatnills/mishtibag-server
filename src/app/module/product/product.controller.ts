import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { ProductServices } from "./product.service";
import { ProductValidation } from "./product.validation";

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

const getPublicProducts = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await ProductServices.getPublicProducts(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Products retrieved successfully",
		data,
		meta,
	});
});

const getAllProductsAdmin = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await ProductServices.getAllProductsAdmin(req.query);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Products retrieved successfully",
		data,
		meta,
	});
});

const getProductBySlug = catchAsync(async (req: Request, res: Response) => {
	const result = await ProductServices.getProductBySlug(
		req.params.slug as string,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Product retrieved successfully",
		data: result,
	});
});

const getProductByIdAdmin = catchAsync(async (req: Request, res: Response) => {
	const result = await ProductServices.getProductByIdAdmin(
		req.params.id as string,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Product retrieved successfully",
		data: result,
	});
});

const createProduct = catchAsync(async (req: Request, res: Response) => {
	const raw = parseMultipartOrJson(req);
	const parsed = ProductValidation.CreateProductZodSchema.safeParse(raw);
	if (!parsed.success) {
		throw new AppError(httpStatus.BAD_REQUEST, parsed.error.issues[0].message);
	}

	const files = (req.files as Express.Multer.File[]) || [];
	const result = await ProductServices.createProduct(parsed.data, files);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Product created successfully",
		data: result,
	});
});

const updateProduct = catchAsync(async (req: Request, res: Response) => {
	const raw = parseMultipartOrJson(req);
	const parsed = ProductValidation.UpdateProductZodSchema.safeParse(raw);
	if (!parsed.success) {
		throw new AppError(httpStatus.BAD_REQUEST, parsed.error.issues[0].message);
	}

	const files = (req.files as Express.Multer.File[]) || [];
	const result = await ProductServices.updateProduct(
		req.params.id as string,
		parsed.data,
		files,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Product updated successfully",
		data: result,
	});
});

const deleteProduct = catchAsync(async (req: Request, res: Response) => {
	await ProductServices.deleteProduct(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Product deleted successfully",
		data: null,
	});
});

const uploadProductImages = catchAsync(async (req: Request, res: Response) => {
	const files = (req.files as Express.Multer.File[]) || [];
	const result = await ProductServices.uploadProductImages(
		req.params.id as string,
		files,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Images uploaded successfully",
		data: result,
	});
});

const deleteProductImage = catchAsync(async (req: Request, res: Response) => {
	await ProductServices.deleteProductImage(
		req.params.id as string,
		req.params.imageId as string,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Image deleted successfully",
		data: null,
	});
});

const addVariant = catchAsync(async (req: Request, res: Response) => {
	const result = await ProductServices.addVariant(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Variant added successfully",
		data: result,
	});
});

const updateVariant = catchAsync(async (req: Request, res: Response) => {
	const result = await ProductServices.updateVariant(
		req.params.id as string,
		req.params.variantId as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Variant updated successfully",
		data: result,
	});
});

const deleteVariant = catchAsync(async (req: Request, res: Response) => {
	await ProductServices.deleteVariant(
		req.params.id as string,
		req.params.variantId as string,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Variant deleted successfully",
		data: null,
	});
});

export const ProductController = {
	getPublicProducts,
	getAllProductsAdmin,
	getProductBySlug,
	getProductByIdAdmin,
	createProduct,
	updateProduct,
	deleteProduct,
	uploadProductImages,
	deleteProductImage,
	addVariant,
	updateVariant,
	deleteVariant,
};
