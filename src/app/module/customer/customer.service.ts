import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { getPagination } from "../../utils/helpers";

const getCustomersAdmin = async (query: IQuery) => {
	const { page, limit, skip } = getPagination(query);
	const search = (query.search || query.searchTerm || "").trim().toLowerCase();

	const orders = await prisma.order.findMany({
		select: {
			phone: true,
			customerName: true,
			email: true,
			districtName: true,
			thanaName: true,
			grandTotal: true,
			orderStatus: true,
			createdAt: true,
		},
		orderBy: { createdAt: "desc" },
	});

	const customerMap = new Map<
		string,
		{
			phone: string;
			customerName: string;
			email: string | null;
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
				c.customerName.toLowerCase().includes(search) ||
				c.districtName.toLowerCase().includes(search),
		);
	}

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

const getCustomerOrdersAdmin = async (phone: string) => {
	return prisma.order.findMany({
		where: { phone },
		include: {
			items: true,
			payment: true,
		},
		orderBy: { createdAt: "desc" },
	});
};

export const CustomerServices = {
	getCustomersAdmin,
	getCustomerOrdersAdmin,
};
