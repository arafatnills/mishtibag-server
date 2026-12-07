import httpStatus from "http-status";
import { DiscountType } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import type {
	ICreateCouponPayload,
	IUpdateCouponPayload,
	IValidateCouponPayload,
} from "./coupon.interface";

const computeCouponDiscount = (
	coupon: {
		id: string;
		code: string;
		discountType: DiscountType;
		discountValue: number;
		minOrderAmount: number;
		maxDiscountAmount: number | null;
		usageLimit: number | null;
		usedCount: number;
		startsAt: Date | null;
		endsAt: Date | null;
		isActive: boolean;
	},
	subtotal: number,
) => {
	const now = new Date();
	if (!coupon.isActive) {
		throw new AppError(httpStatus.BAD_REQUEST, "এই কুপন কোডটি বর্তমানে সক্রিয় নয়");
	}
	if (coupon.startsAt && coupon.startsAt > now) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"এই কুপন কোডটির মেয়াদ এখনো শুরু হয়নি",
		);
	}
	if (coupon.endsAt && coupon.endsAt < now) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"এই কুপন কোডটির মেয়াদ শেষ হয়ে গেছে",
		);
	}
	if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
		throw new AppError(httpStatus.BAD_REQUEST, "এই কুপন কোডটির ব্যবহারের সীমা শেষ");
	}
	if (subtotal < coupon.minOrderAmount) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`এই কুপনটি ব্যবহার করতে কমপক্ষে ৳${coupon.minOrderAmount} টাকার অর্ডার করতে হবে`,
		);
	}

	let discount =
		coupon.discountType === DiscountType.PERCENTAGE
			? Math.floor((subtotal * coupon.discountValue) / 100)
			: coupon.discountValue;

	if (coupon.maxDiscountAmount !== null) {
		discount = Math.min(discount, coupon.maxDiscountAmount);
	}
	discount = Math.min(discount, subtotal);

	return {
		couponId: coupon.id,
		code: coupon.code,
		discountType: coupon.discountType,
		discountValue: coupon.discountValue,
		discount,
	};
};

const validateCoupon = async (payload: IValidateCouponPayload) => {
	const coupon = await prisma.coupon.findUnique({
		where: { code: payload.code.toUpperCase() },
	});

	if (!coupon) {
		throw new AppError(httpStatus.NOT_FOUND, "সঠিক কুপন কোড দিন");
	}

	return computeCouponDiscount(coupon, payload.subtotal);
};

import z from "zod";
import type { Prisma } from "../../../generated/prisma/client";
import { parseQuery } from "../../utils/queryValidation";

const AdminCouponQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(50),
	search: z.string().trim().optional(),
	status: z.enum(["active", "inactive"]).optional(),
	discountType: z.enum(DiscountType).optional(),
	sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

const getAllCouponsAdmin = async (rawQuery: unknown = {}) => {
	const query = parseQuery(AdminCouponQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const andConditions: Prisma.CouponWhereInput[] = [];
	if (query.search) {
		andConditions.push({
			OR: [
				{ code: { contains: query.search, mode: "insensitive" } },
				{ description: { contains: query.search, mode: "insensitive" } },
			],
		});
	}
	if (query.status === "active") {
		andConditions.push({ isActive: true });
	} else if (query.status === "inactive") {
		andConditions.push({ isActive: false });
	}
	if (query.discountType) {
		andConditions.push({ discountType: query.discountType });
	}

	const where: Prisma.CouponWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const [data, total] = await Promise.all([
		prisma.coupon.findMany({
			where,
			orderBy: [{ createdAt: query.sortOrder }, { id: query.sortOrder }],
			skip,
			take: limit,
		}),
		prisma.coupon.count({ where }),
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

const createCoupon = async (payload: ICreateCouponPayload) => {
	const existing = await prisma.coupon.findUnique({
		where: { code: payload.code },
	});
	if (existing) {
		throw new AppError(httpStatus.CONFLICT, "Coupon code already exists");
	}
	return prisma.coupon.create({ data: payload });
};

const updateCoupon = async (id: string, payload: IUpdateCouponPayload) => {
	const existing = await prisma.coupon.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Coupon not found");
	}
	return prisma.coupon.update({
		where: { id },
		data: payload,
	});
};

const deleteCoupon = async (id: string) => {
	const existing = await prisma.coupon.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Coupon not found");
	}
	await prisma.coupon.delete({ where: { id } });
	return null;
};

export const CouponServices = {
	computeCouponDiscount,
	validateCoupon,
	getAllCouponsAdmin,
	createCoupon,
	updateCoupon,
	deleteCoupon,
};
