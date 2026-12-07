import httpStatus from "http-status";
import z from "zod";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { normalizePhoneSearch } from "../../utils/helpers";
import { parseQuery } from "../../utils/queryValidation";
import type { ICreateContactPayload } from "./contact.interface";

const AdminContactQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	search: z.string().trim().optional(),
	isRead: z.enum(["true", "false"]).optional(),
	sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

const createMessage = async (payload: ICreateContactPayload) => {
	return prisma.contactMessage.create({
		data: {
			...payload,
			email: payload.email || null,
		},
	});
};

const getAllMessagesAdmin = async (rawQuery: IQuery) => {
	const query = parseQuery(AdminContactQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const andConditions: Prisma.ContactMessageWhereInput[] = [];
	if (query.search) {
		const normalizedPhone = normalizePhoneSearch(query.search);
		const orList: Prisma.ContactMessageWhereInput[] = [
			{ name: { contains: query.search, mode: "insensitive" } },
			{ phone: { contains: query.search, mode: "insensitive" } },
			{ subject: { contains: query.search, mode: "insensitive" } },
			{ message: { contains: query.search, mode: "insensitive" } },
		];
		if (normalizedPhone && normalizedPhone !== query.search) {
			orList.push({
				phone: { contains: normalizedPhone, mode: "insensitive" },
			});
		}
		andConditions.push({ OR: orList });
	}
	if (query.isRead === "true") {
		andConditions.push({ isRead: true });
	} else if (query.isRead === "false") {
		andConditions.push({ isRead: false });
	}

	const where: Prisma.ContactMessageWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const [data, total, unreadCount] = await Promise.all([
		prisma.contactMessage.findMany({
			where,
			orderBy: [{ createdAt: query.sortOrder }, { id: query.sortOrder }],
			skip,
			take: limit,
		}),
		prisma.contactMessage.count({ where }),
		prisma.contactMessage.count({ where: { isRead: false } }),
	]);

	return {
		data,
		unreadCount,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

const markAsRead = async (id: string, isRead = true) => {
	const existing = await prisma.contactMessage.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Message not found");
	}
	return prisma.contactMessage.update({
		where: { id },
		data: { isRead },
	});
};

const deleteMessage = async (id: string) => {
	const existing = await prisma.contactMessage.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Message not found");
	}
	await prisma.contactMessage.delete({ where: { id } });
	return null;
};

export const ContactServices = {
	createMessage,
	getAllMessagesAdmin,
	markAsRead,
	deleteMessage,
};
