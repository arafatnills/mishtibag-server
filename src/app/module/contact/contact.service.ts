import httpStatus from "http-status";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { getPagination } from "../../utils/helpers";
import type { ICreateContactPayload } from "./contact.interface";

const createMessage = async (payload: ICreateContactPayload) => {
	return prisma.contactMessage.create({
		data: {
			...payload,
			email: payload.email || null,
		},
	});
};

const getAllMessagesAdmin = async (query: IQuery) => {
	const { page, limit, skip } = getPagination(query);

	const [data, total, unreadCount] = await Promise.all([
		prisma.contactMessage.findMany({
			orderBy: { createdAt: "desc" },
			skip,
			take: limit,
		}),
		prisma.contactMessage.count(),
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
