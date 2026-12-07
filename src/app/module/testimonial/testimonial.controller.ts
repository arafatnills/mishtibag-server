import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { TestimonialServices } from "./testimonial.service";

const getPublicTestimonials = catchAsync(
	async (_req: Request, res: Response) => {
		const result = await TestimonialServices.getPublicTestimonials();
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Testimonials retrieved successfully",
			data: result,
		});
	},
);

const getAllTestimonialsAdmin = catchAsync(
	async (req: Request, res: Response) => {
		const result = await TestimonialServices.getAllTestimonialsAdmin(req.query);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Testimonials retrieved successfully",
			data: result.data,
			meta: result.meta,
		});
	},
);

const createTestimonial = catchAsync(async (req: Request, res: Response) => {
	const result = await TestimonialServices.createTestimonial(req.body);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Testimonial created successfully",
		data: result,
	});
});

const updateTestimonial = catchAsync(async (req: Request, res: Response) => {
	const result = await TestimonialServices.updateTestimonial(
		req.params.id as string,
		req.body,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Testimonial updated successfully",
		data: result,
	});
});

const deleteTestimonial = catchAsync(async (req: Request, res: Response) => {
	await TestimonialServices.deleteTestimonial(req.params.id as string);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Testimonial deleted successfully",
		data: null,
	});
});

export const TestimonialController = {
	getPublicTestimonials,
	getAllTestimonialsAdmin,
	createTestimonial,
	updateTestimonial,
	deleteTestimonial,
};
