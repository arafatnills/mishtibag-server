import { subDays } from "date-fns";
import z from "zod";
import { OrderStatus, PaymentStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import {
	formatDhakaDateKey,
	formatDhakaShortDate,
	parseDhakaDateEnd,
	parseDhakaDateStart,
} from "../../utils/helpers";
import { parseQuery } from "../../utils/queryValidation";
import { AbandonedCartServices } from "../abandoned-cart/abandonedCart.service";

const DashboardQueryZodSchema = z.object({
	range: z.enum(["today", "7d", "30d", "custom"]).default("30d"),
	from: z.string().trim().optional(),
	to: z.string().trim().optional(),
});

const getDashboardAnalytics = async (rawQuery: unknown = {}) => {
	const query = parseQuery(DashboardQueryZodSchema, rawQuery);
	const now = new Date();
	const todayKey = formatDhakaDateKey(now);
	const todayStart = parseDhakaDateStart(todayKey) ?? now;
	const weekStart =
		parseDhakaDateStart(formatDhakaDateKey(subDays(now, 6))) ?? now;
	const monthStart =
		parseDhakaDateStart(formatDhakaDateKey(subDays(now, 29))) ?? now;

	let chartStart =
		parseDhakaDateStart(formatDhakaDateKey(subDays(now, 13))) ?? now;
	let chartEnd = parseDhakaDateEnd(todayKey) ?? now;
	let rangeDays = 14;

	if (query.range === "today") {
		chartStart = todayStart;
		rangeDays = 1;
	} else if (query.range === "7d") {
		chartStart = weekStart;
		rangeDays = 7;
	} else if (query.range === "30d") {
		chartStart = monthStart;
		rangeDays = 30;
	} else if (query.range === "custom" && (query.from || query.to)) {
		const customStart = query.from ? parseDhakaDateStart(query.from) : null;
		const customEnd = query.to ? parseDhakaDateEnd(query.to) : null;
		if (customStart) chartStart = customStart;
		if (customEnd) chartEnd = customEnd;
		const diffDays = Math.max(
			1,
			Math.min(
				90,
				Math.ceil((chartEnd.getTime() - chartStart.getTime()) / 86400000),
			),
		);
		rangeDays = diffDays;
	}

	const [
		siteSetting,
		todaySales,
		weekSales,
		monthSales,
		rangeSales,
		totalOrders,
		statusGroups,
		pendingBkashCount,
		recentOrders,
		topProducts,
		unreadMessages,
		ordersInRange,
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
		prisma.order.aggregate({
			where: {
				createdAt: { gte: chartStart, lte: chartEnd },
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
				createdAt: { gte: chartStart, lte: chartEnd },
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

	// Build Asia/Dhaka daily revenue time series
	const dailyMap = new Map<
		string,
		{ date: string; revenue: number; orders: number }
	>();
	for (let i = rangeDays - 1; i >= 0; i--) {
		const d = subDays(chartEnd, i);
		const key = formatDhakaDateKey(d);
		dailyMap.set(key, {
			date: formatDhakaShortDate(d),
			revenue: 0,
			orders: 0,
		});
	}

	for (const o of ordersInRange) {
		const key = formatDhakaDateKey(o.createdAt);
		const entry = dailyMap.get(key);
		if (entry) {
			entry.revenue += o.grandTotal;
			entry.orders += 1;
		}
	}

	const [
		courierBookedCount,
		courierInDeliveryCount,
		courierDeliveredCount,
		courierReturnedCount,
		courierAttentionCount,
	] = await Promise.all([
		prisma.order.count({ where: { consignmentId: { not: null } } }),
		prisma.order.count({
			where: { consignmentId: { not: null }, orderStatus: OrderStatus.SHIPPED },
		}),
		prisma.order.count({
			where: {
				consignmentId: { not: null },
				orderStatus: OrderStatus.DELIVERED,
			},
		}),
		prisma.order.count({
			where: {
				consignmentId: { not: null },
				orderStatus: OrderStatus.RETURNED,
			},
		}),
		prisma.order.count({
			where: { consignmentId: { not: null }, courierNeedsAttention: true },
		}),
	]);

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
		rangeSummary: {
			range: query.range,
			from: formatDhakaDateKey(chartStart),
			to: formatDhakaDateKey(chartEnd),
			revenue: rangeSales._sum.grandTotal ?? 0,
			orders: rangeSales._count.id,
		},
		totalOrders,
		ordersByStatus,
		courierSummary: {
			bookedCount: courierBookedCount,
			inDeliveryCount: courierInDeliveryCount,
			deliveredCount: courierDeliveredCount,
			returnedCount: courierReturnedCount,
			attentionCount: courierAttentionCount,
		},
		pendingBkashCount,
		unreadMessages,
		lowStockProducts,
		topProducts,
		recentOrders,
		revenueSeries: Array.from(dailyMap.values()),
		abandonedSummary:
			await AbandonedCartServices.getAbandonedCartSummary().catch(() => ({
				abandoned7d: 0,
				activeCount: 0,
				contactedCount: 0,
				recoveredCount: 0,
				recoveredRevenue: 0,
				idleMinutesThreshold: 30,
			})),
	};
};

export const AnalyticsServices = {
	getDashboardAnalytics,
};
