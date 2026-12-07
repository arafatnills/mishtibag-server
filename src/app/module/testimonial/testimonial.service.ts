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
		orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
		take: 24,
	});
};

import z from "zod";
import type { Prisma } from "../../../generated/prisma/client";
import { parseQuery } from "../../utils/queryValidation";

const AdminTestimonialQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(50),
	search: z.string().trim().optional(),
	status: z.enum(["active", "inactive"]).optional(),
	sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

const getAllTestimonialsAdmin = async (rawQuery: unknown = {}) => {
	const query = parseQuery(AdminTestimonialQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const andConditions: Prisma.TestimonialWhereInput[] = [];
	if (query.search) {
		andConditions.push({
			OR: [
				{ name: { contains: query.search, mode: "insensitive" } },
				{ nameEn: { contains: query.search, mode: "insensitive" } },
				{ location: { contains: query.search, mode: "insensitive" } },
				{ content: { contains: query.search, mode: "insensitive" } },
			],
		});
	}
	if (query.status === "active") {
		andConditions.push({ isActive: true });
	} else if (query.status === "inactive") {
		andConditions.push({ isActive: false });
	}

	const where: Prisma.TestimonialWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const [data, total] = await Promise.all([
		prisma.testimonial.findMany({
			where,
			orderBy: [{ sortOrder: query.sortOrder }, { id: "asc" }],
			skip,
			take: limit,
		}),
		prisma.testimonial.count({ where }),
	]);

	return {
		data,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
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
