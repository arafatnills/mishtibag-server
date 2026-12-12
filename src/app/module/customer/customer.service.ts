import httpStatus from "http-status";
import z from "zod";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { BrandServices } from "../brand/brand.service";
import {
	BD_PHONE_REGEX,
	normalizeBdPhone,
	normalizePhoneSearch,
} from "../../utils/helpers";
import { parseQuery } from "../../utils/queryValidation";

const AdminCustomersQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	search: z.string().trim().optional(),
	searchTerm: z.string().trim().optional(),
	district: z.string().trim().optional(),
	minOrders: z.coerce.number().int().min(1).optional(),
	sortBy: z
		.enum(["lastOrderAt", "totalSpent", "totalOrders"])
		.default("lastOrderAt"),
	sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

const getCustomersAdmin = async (rawQuery: IQuery) => {
	const query = parseQuery(AdminCustomersQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;
	const search = (query.search || query.searchTerm || "").trim().toLowerCase();
	const normalizedPhone = search ? normalizePhoneSearch(search) : "";

	const orders = await prisma.order.findMany({
		select: {
			phone: true,
			customerName: true,
			email: true,
			districtId: true,
			districtName: true,
			thanaName: true,
			grandTotal: true,
			orderStatus: true,
			createdAt: true,
		},
		orderBy: [{ createdAt: "desc" }, { id: "desc" }],
	});

	const customerMap = new Map<
		string,
		{
			phone: string;
			customerName: string;
			email: string | null;
			districtId: number;
			districtName: string;
			thanaName: string;
			totalOrders: number;
			totalSpent: number;
			lastOrderAt: Date;
		}
	>();

	for (const order of orders) {
		const existing = customerMap.get(order.phone);
		const isCounted = order.orderStatus !== "CANCELLED";
		if (!existing) {
			customerMap.set(order.phone, {
				phone: order.phone,
				customerName: order.customerName,
				email: order.email,
				districtId: order.districtId,
				districtName: order.districtName,
				thanaName: order.thanaName,
				totalOrders: 1,
				totalSpent: isCounted ? order.grandTotal : 0,
				lastOrderAt: order.createdAt,
			});
		} else {
			existing.totalOrders += 1;
			if (isCounted) {
				existing.totalSpent += order.grandTotal;
			}
			if (!existing.email && order.email) {
				existing.email = order.email;
			}
		}
	}

	let customers = Array.from(customerMap.values());
	if (search) {
		customers = customers.filter(
			(c) =>
				c.phone.includes(search) ||
				(normalizedPhone && c.phone.includes(normalizedPhone)) ||
				c.customerName.toLowerCase().includes(search) ||
				c.districtName.toLowerCase().includes(search),
		);
	}

	if (query.district) {
		const distLower = query.district.toLowerCase();
		const distIdNum = Number(query.district);
		customers = customers.filter((c) =>
			!Number.isNaN(distIdNum)
				? c.districtId === distIdNum
				: c.districtName.toLowerCase().includes(distLower),
		);
	}

	if (query.minOrders !== undefined) {
		const minOrd = query.minOrders;
		customers = customers.filter((c) => c.totalOrders >= minOrd);
	}

	customers.sort((a, b) => {
		const dir = query.sortOrder === "asc" ? 1 : -1;
		let diff = 0;
		if (query.sortBy === "totalSpent") {
			diff = (a.totalSpent - b.totalSpent) * dir;
		} else if (query.sortBy === "totalOrders") {
			diff = (a.totalOrders - b.totalOrders) * dir;
		} else {
			diff = (a.lastOrderAt.getTime() - b.lastOrderAt.getTime()) * dir;
		}
		return diff !== 0 ? diff : a.phone.localeCompare(b.phone);
	});

	const total = customers.length;
	const paginated = customers.slice(skip, skip + limit);

	return {
		data: paginated,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

const CustomerOrdersQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(10),
});

const getCustomerOrdersAdmin = async (phone: string, rawQuery: IQuery = {}) => {
	const query = parseQuery(CustomerOrdersQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const [data, total] = await Promise.all([
		prisma.order.findMany({
			where: { phone },
			include: {
				items: true,
				payment: true,
			},
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: limit,
		}),
		prisma.order.count({ where: { phone } }),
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

const lookupCustomerByPhone = async (rawPhone: string) => {
	const normalized = normalizeBdPhone((rawPhone || "").trim());
	if (!BD_PHONE_REGEX.test(normalized)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)",
		);
	}

	const [latestOrder, siteConfig] = await Promise.all([
		prisma.order.findFirst({
			where: { phone: normalized },
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			select: {
				customerName: true,
				phone: true,
				email: true,
				districtId: true,
				districtName: true,
				thanaId: true,
				thanaName: true,
				address: true,
				createdAt: true,
			},
		}),
		BrandServices.getPublishedSiteConfig().catch(() => null),
	]);

	const loyaltyAccount = siteConfig?.features.loyaltyReferral
		? await prisma.loyaltyAccount
				.findUnique({
					where: { phone: normalized },
					select: { pointsBalance: true, referralCode: true },
				})
				.catch(() => null)
		: null;

	if (!latestOrder) {
		return {
			found: false,
			phone: normalized,
			customerName: null,
			email: null,
			districtId: null,
			districtName: null,
			thanaId: null,
			thanaName: null,
			address: null,
			lastOrderAt: null,
			loyaltyPointsBalance: loyaltyAccount?.pointsBalance ?? 0,
		};
	}

	return {
		found: true,
		phone: latestOrder.phone,
		customerName: latestOrder.customerName,
		email: latestOrder.email,
		districtId: latestOrder.districtId,
		districtName: latestOrder.districtName,
		thanaId: latestOrder.thanaId,
		thanaName: latestOrder.thanaName,
		address: latestOrder.address,
		lastOrderAt: latestOrder.createdAt.toISOString(),
		loyaltyPointsBalance: loyaltyAccount?.pointsBalance ?? 0,
	};
};

export const CustomerServices = {
	getCustomersAdmin,
	getCustomerOrdersAdmin,
	lookupCustomerByPhone,
};
