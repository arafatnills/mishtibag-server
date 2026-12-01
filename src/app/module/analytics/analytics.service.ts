import { format, startOfDay, subDays } from "date-fns";
import { OrderStatus, PaymentStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";

const getDashboardAnalytics = async () => {
	const now = new Date();
	const todayStart = startOfDay(now);
	const weekStart = startOfDay(subDays(now, 6));
	const monthStart = startOfDay(subDays(now, 29));

	const [
		siteSetting,
		todaySales,
		weekSales,
		monthSales,
		totalOrders,
		statusGroups,
		pendingBkashCount,
		recentOrders,
		topProducts,
		unreadMessages,
		ordersLast30Days,
	] = await Promise.all([
		prisma.siteSetting.findUnique({ where: { id: 1 } }),
		prisma.order.aggregate({
			where: {
				createdAt: { gte: todayStart },
				orderStatus: { not: OrderStatus.CANCELLED },
			},
			_sum: { grandTotal: true },
			_count: { id: true },
		}),
		prisma.order.aggregate({
			where: {
				createdAt: { gte: weekStart },
				orderStatus: { not: OrderStatus.CANCELLED },
			},
			_sum: { grandTotal: true },
			_count: { id: true },
		}),
		prisma.order.aggregate({
			where: {
				createdAt: { gte: monthStart },
				orderStatus: { not: OrderStatus.CANCELLED },
			},
			_sum: { grandTotal: true },
			_count: { id: true },
		}),
		prisma.order.count(),
		prisma.order.groupBy({
			by: ["orderStatus"],
			_count: { id: true },
		}),
		prisma.payment.count({
			where: {
				method: "BKASH",
				status: PaymentStatus.PENDING_VERIFICATION,
			},
		}),
		prisma.order.findMany({
			take: 8,
			orderBy: { createdAt: "desc" },
			include: {
				payment: {
					select: { method: true, status: true, trxId: true },
				},
			},
		}),
		prisma.product.findMany({
			where: { isActive: true },
			orderBy: { soldCount: "desc" },
			take: 5,
			select: {
				id: true,
				nameBn: true,
				nameEn: true,
				slug: true,
				effectivePrice: true,
				stock: true,
				soldCount: true,
				images: { take: 1, orderBy: { sortOrder: "asc" } },
			},
		}),
		prisma.contactMessage.count({ where: { isRead: false } }),
		prisma.order.findMany({
			where: {
				createdAt: { gte: monthStart },
				orderStatus: { not: OrderStatus.CANCELLED },
			},
			select: {
				createdAt: true,
				grandTotal: true,
			},
		}),
	]);

	const lowStockThreshold = siteSetting?.lowStockThreshold ?? 10;
	const lowStockProducts = await prisma.product.findMany({
		where: {
			isActive: true,
			stock: { lte: lowStockThreshold },
		},
		orderBy: { stock: "asc" },
		take: 10,
		select: {
			id: true,
			nameBn: true,
			nameEn: true,
			slug: true,
			stock: true,
			images: { take: 1, orderBy: { sortOrder: "asc" } },
		},
	});

	// Build 14-day revenue time series
	const dailyMap = new Map<
		string,
		{ date: string; revenue: number; orders: number }
	>();
	for (let i = 13; i >= 0; i--) {
		const d = subDays(now, i);
		const key = format(d, "yyyy-MM-dd");
		dailyMap.set(key, {
			date: format(d, "dd MMM"),
			revenue: 0,
			orders: 0,
		});
	}

	for (const o of ordersLast30Days) {
		const key = format(o.createdAt, "yyyy-MM-dd");
		const entry = dailyMap.get(key);
		if (entry) {
			entry.revenue += o.grandTotal;
			entry.orders += 1;
		}
	}

	const ordersByStatus: Record<string, number> = {};
	for (const g of statusGroups) {
		ordersByStatus[g.orderStatus] = g._count.id;
	}

	return {
		sales: {
			today: {
				revenue: todaySales._sum.grandTotal ?? 0,
				orders: todaySales._count.id,
			},
			week: {
				revenue: weekSales._sum.grandTotal ?? 0,
				orders: weekSales._count.id,
			},
			month: {
				revenue: monthSales._sum.grandTotal ?? 0,
				orders: monthSales._count.id,
			},
		},
		totalOrders,
		ordersByStatus,
		pendingBkashCount,
		unreadMessages,
		lowStockProducts,
		topProducts,
		recentOrders,
		revenueSeries: Array.from(dailyMap.values()),
	};
};

export const AnalyticsServices = {
	getDashboardAnalytics,
};
