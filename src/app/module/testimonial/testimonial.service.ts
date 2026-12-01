import httpStatus from "http-status";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import type {
	ICreateTestimonialPayload,
	IUpdateTestimonialPayload,
} from "./testimonial.interface";

const getPublicTestimonials = async () => {
	return prisma.testimonial.findMany({
		where: { isActive: true },
		orderBy: { sortOrder: "asc" },
	});
};

const getAllTestimonialsAdmin = async () => {
	return prisma.testimonial.findMany({
		orderBy: { sortOrder: "asc" },
	});
};

const createTestimonial = async (payload: ICreateTestimonialPayload) => {
	return prisma.testimonial.create({ data: payload });
};

const updateTestimonial = async (
	id: string,
	payload: IUpdateTestimonialPayload,
) => {
	const existing = await prisma.testimonial.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Testimonial not found");
	}
	return prisma.testimonial.update({ where: { id }, data: payload });
};

const deleteTestimonial = async (id: string) => {
	const existing = await prisma.testimonial.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Testimonial not found");
	}
	await prisma.testimonial.delete({ where: { id } });
	return null;
};

export const TestimonialServices = {
	getPublicTestimonials,
	getAllTestimonialsAdmin,
	createTestimonial,
	updateTestimonial,
	deleteTestimonial,
};
