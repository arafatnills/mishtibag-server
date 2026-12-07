import httpStatus from "http-status";
import { PaymentMethod, PaymentStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import type { RequestUser } from "../../middleware/checkAuth";
import { AppError } from "../../utils/AppError";
import { getPagination } from "../../utils/helpers";
import type { IPaymentQuery, IVerifyBkashPayload } from "./payment.interface";

const getPaymentsAdmin = async (query: IPaymentQuery) => {
	const { page, limit, skip } = getPagination(query);

	const where = {
		...(query.status && { status: query.status }),
		...(query.method && { method: query.method }),
	};

	const [data, total] = await Promise.all([
		prisma.payment.findMany({
			where,
			include: {
				order: {
					select: {
						id: true,
						orderNumber: true,
						customerName: true,
						phone: true,
						grandTotal: true,
						orderStatus: true,
						createdAt: true,
					},
				},
			},
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: limit,
		}),
		prisma.payment.count({ where }),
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

const verifyBkashPayment = async (
	paymentId: string,
	payload: IVerifyBkashPayload,
	adminUser: RequestUser,
) => {
	const payment = await prisma.payment.findUnique({
		where: { id: paymentId },
		include: { order: true },
	});

	if (!payment) {
		throw new AppError(httpStatus.NOT_FOUND, "Payment record not found");
	}

	if (payment.method !== PaymentMethod.BKASH) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Only bKash payments can be verified through this endpoint",
		);
	}

	const newStatus =
		payload.status === "PAID" ? PaymentStatus.PAID : PaymentStatus.FAILED;

	const updated = await prisma.$transaction(async (tx) => {
		const updatedPayment = await tx.payment.update({
			where: { id: paymentId },
			data: {
				status: newStatus,
				verifiedAt: new Date(),
				verifiedBy: adminUser.name,
				note: payload.note,
			},
		});

		await tx.order.update({
			where: { id: payment.orderId },
			data: {
				paymentStatus: newStatus,
			},
		});

		await tx.orderStatusHistory.create({
			data: {
				orderId: payment.orderId,
				paymentStatus: newStatus,
				note:
					payload.note ||
					(newStatus === PaymentStatus.PAID
						? `bKash TrxID ${payment.trxId} verified`
						: `bKash TrxID ${payment.trxId} verification failed`),
				changedBy: adminUser.name,
			},
		});

		return updatedPayment;
	});

	return updated;
};

export const PaymentServices = {
	getPaymentsAdmin,
	verifyBkashPayment,
};
