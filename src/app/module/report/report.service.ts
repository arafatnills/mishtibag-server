import { addDays } from "date-fns";
import type { Response } from "express";
import httpStatus from "http-status";
import {
	AbandonedCartStatus,
	OrderSource,
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { formatDhakaDateKey, formatDhakaShortDate } from "../../utils/helpers";
import { parseQuery } from "../../utils/queryValidation";
import type { ReportExportType } from "./report.interface";
import {
	MAX_CSV_EXPORT_ROWS,
	PaginatedReportQueryZodSchema,
	ReportRangeQueryZodSchema,
	resolveDhakaReportRange,
} from "./report.validation";

const EXCLUDED_SALES_STATUSES: OrderStatus[] = [
	OrderStatus.CANCELLED,
	OrderStatus.RETURNED,
];

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): string {
	if (value === null || value === undefined) return "";
	let str = String(value);
	// Neutralize leading null bytes or formula prefixes against spreadsheet formula injection
	const trimmedForCheck = str.replace(/^\0+/, "");
	if (FORMULA_PREFIX_RE.test(trimmedForCheck)) {
		str = `'${str}`;
	}
	if (
		str.includes('"') ||
		str.includes(",") ||
		str.includes("\n") ||
		str.includes("\r") ||
		str.startsWith(" ") ||
		str.endsWith(" ")
	) {
		return `"${str.replace(/"/g, '""')}"`;
	}
	return str;
}

export function formatCsvRow(cells: unknown[]): string {
	return `${cells.map(sanitizeCsvCell).join(",")}\r\n`;
}

function formatDhakaTimestamp(d: Date | string | null | undefined): string {
	if (!d) return "";
	const date = d instanceof Date ? d : new Date(d);
	if (Number.isNaN(date.getTime())) return "";
	return new Intl.DateTimeFormat("sv-SE", {
		timeZone: "Asia/Dhaka",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hour12: false,
	}).format(date);
}

function pctChange(current: number, previous: number): number | null {
	if (previous === 0) {
		return current === 0 ? 0 : null;
	}
	return Math.round(((current - previous) / previous) * 1000) / 10;
}

function buildOrderRangeWhere(
	fromUtc: Date,
	toUtc: Date,
	orderSource?: OrderSource,
) {
	return {
		createdAt: { gte: fromUtc, lte: toUtc },
		...(orderSource ? { orderSource } : {}),
	};
}

const getOverview = async (rawQuery: unknown = {}) => {
	const q = parseQuery(ReportRangeQueryZodSchema, rawQuery);
	const range = resolveDhakaReportRange(q.dateFrom, q.dateTo);

	const curWhere = buildOrderRangeWhere(
		range.fromUtc,
		range.toUtc,
		q.orderSource,
	);
	const prevWhere = buildOrderRangeWhere(
		range.prevFromUtc,
		range.prevToUtc,
		q.orderSource,
	);

	const curValidWhere = {
		...curWhere,
		orderStatus: { notIn: EXCLUDED_SALES_STATUSES },
	};
	const prevValidWhere = {
		...prevWhere,
		orderStatus: { notIn: EXCLUDED_SALES_STATUSES },
	};

	const [
		curTotalCount,
		curValidAgg,
		prevTotalCount,
		prevValidAgg,
		statusGroups,
		paymentGroups,
		sourceGroups,
		preOrderCount,
		manualOrderCount,
		pendingBkashCount,
		cancelledAgg,
		returnedAgg,
	] = await Promise.all([
		prisma.order.count({ where: curWhere }),
		prisma.order.aggregate({
			where: curValidWhere,
			_sum: {
				grandTotal: true,
				subtotal: true,
				discount: true,
				deliveryCharge: true,
			},
			_count: { id: true },
		}),
		prisma.order.count({ where: prevWhere }),
		prisma.order.aggregate({
			where: prevValidWhere,
			_sum: { grandTotal: true },
			_count: { id: true },
		}),
		prisma.order.groupBy({
			by: ["orderStatus"],
			where: curWhere,
			_count: { id: true },
			_sum: { grandTotal: true },
		}),
		prisma.order.groupBy({
			by: ["paymentMethod"],
			where: curValidWhere,
			_count: { id: true },
			_sum: { grandTotal: true },
		}),
		prisma.order.groupBy({
			by: ["orderSource"],
			where: curValidWhere,
			_count: { id: true },
			_sum: { grandTotal: true },
		}),
		prisma.order.count({ where: { ...curValidWhere, isPreOrder: true } }),
		prisma.order.count({
			where: { ...curValidWhere, orderSource: { not: OrderSource.WEBSITE } },
		}),
		prisma.order.count({
			where: {
				...curValidWhere,
				paymentMethod: PaymentMethod.BKASH,
				paymentStatus: PaymentStatus.PENDING_VERIFICATION,
			},
		}),
		prisma.order.aggregate({
			where: { ...curWhere, orderStatus: OrderStatus.CANCELLED },
			_count: { id: true },
			_sum: { grandTotal: true },
		}),
		prisma.order.aggregate({
			where: { ...curWhere, orderStatus: OrderStatus.RETURNED },
			_count: { id: true },
			_sum: { grandTotal: true },
		}),
	]);

	const validOrdersCount = curValidAgg._count.id;
	const grossSales = curValidAgg._sum.grandTotal ?? 0;
	const avgOrderValue =
		validOrdersCount > 0 ? Math.round(grossSales / validOrdersCount) : 0;

	const prevValidCount = prevValidAgg._count.id;
	const prevSales = prevValidAgg._sum.grandTotal ?? 0;
	const prevAov =
		prevValidCount > 0 ? Math.round(prevSales / prevValidCount) : 0;

	return {
		range: {
			dateFrom: range.dateFrom,
			dateTo: range.dateTo,
			dayCount: range.dayCount,
			prevFrom: range.prevFrom,
			prevTo: range.prevTo,
		},
		summary: {
			totalOrders: curTotalCount,
			validOrdersCount,
			grossSales,
			subtotalSum: curValidAgg._sum.subtotal ?? 0,
			totalDiscount: curValidAgg._sum.discount ?? 0,
			totalDeliveryCharge: curValidAgg._sum.deliveryCharge ?? 0,
			avgOrderValue,
			cancelledCount: cancelledAgg._count.id,
			cancelledAmount: cancelledAgg._sum.grandTotal ?? 0,
			returnedCount: returnedAgg._count.id,
			returnedAmount: returnedAgg._sum.grandTotal ?? 0,
			preOrderCount,
			manualOrderCount,
			pendingBkashCount,
		},
		comparison: {
			prevTotalOrders: prevTotalCount,
			prevValidOrdersCount: prevValidCount,
			prevGrossSales: prevSales,
			prevAvgOrderValue: prevAov,
			salesChangePct: pctChange(grossSales, prevSales),
			ordersChangePct: pctChange(validOrdersCount, prevValidCount),
			aovChangePct: pctChange(avgOrderValue, prevAov),
		},
		ordersByStatus: statusGroups.map((g) => ({
			status: g.orderStatus,
			count: g._count.id,
			amount: g._sum.grandTotal ?? 0,
		})),
		ordersByPaymentMethod: paymentGroups.map((g) => ({
			method: g.paymentMethod,
			count: g._count.id,
			amount: g._sum.grandTotal ?? 0,
		})),
		ordersBySource: sourceGroups.map((g) => ({
			source: g.orderSource,
			count: g._count.id,
			amount: g._sum.grandTotal ?? 0,
		})),
	};
};

const getSalesByDay = async (rawQuery: unknown = {}) => {
	const q = parseQuery(ReportRangeQueryZodSchema, rawQuery);
	const range = resolveDhakaReportRange(q.dateFrom, q.dateTo);

	const orders = await prisma.order.findMany({
		where: buildOrderRangeWhere(range.fromUtc, range.toUtc, q.orderSource),
		select: {
			createdAt: true,
			grandTotal: true,
			orderStatus: true,
			paymentMethod: true,
		},
	});

	const dayMap = new Map<
		string,
		{
			date: string;
			label: string;
			totalOrders: number;
			validOrders: number;
			sales: number;
			codAmount: number;
			bkashAmount: number;
			cancelledCount: number;
			returnedCount: number;
		}
	>();

	for (let i = 0; i < range.dayCount; i++) {
		const d = addDays(range.fromUtc, i);
		const key = formatDhakaDateKey(d);
		dayMap.set(key, {
			date: key,
			label: formatDhakaShortDate(d),
			totalOrders: 0,
			validOrders: 0,
			sales: 0,
			codAmount: 0,
			bkashAmount: 0,
			cancelledCount: 0,
			returnedCount: 0,
		});
	}

	for (const order of orders) {
		const key = formatDhakaDateKey(order.createdAt);
		const bucket = dayMap.get(key);
		if (!bucket) continue;
		bucket.totalOrders += 1;
		if (order.orderStatus === OrderStatus.CANCELLED) {
			bucket.cancelledCount += 1;
		} else if (order.orderStatus === OrderStatus.RETURNED) {
			bucket.returnedCount += 1;
		} else {
			bucket.validOrders += 1;
			bucket.sales += order.grandTotal;
			if (order.paymentMethod === PaymentMethod.COD) {
				bucket.codAmount += order.grandTotal;
			} else if (order.paymentMethod === PaymentMethod.BKASH) {
				bucket.bkashAmount += order.grandTotal;
			}
		}
	}

	return {
		range: { dateFrom: range.dateFrom, dateTo: range.dateTo },
		series: [...dayMap.values()].map((row) => ({
			...row,
			avgOrderValue:
				row.validOrders > 0 ? Math.round(row.sales / row.validOrders) : 0,
		})),
	};
};

const aggregateSalesByProduct = async (rawQuery: unknown = {}) => {
	const q = parseQuery(PaginatedReportQueryZodSchema, rawQuery);
	const range = resolveDhakaReportRange(q.dateFrom, q.dateTo);

	const grouped = await prisma.orderItem.groupBy({
		by: ["productId", "productNameBn", "productNameEn"],
		where: {
			order: {
				...buildOrderRangeWhere(range.fromUtc, range.toUtc, q.orderSource),
				orderStatus: { notIn: EXCLUDED_SALES_STATUSES },
			},
		},
		_sum: {
			quantity: true,
			freeQuantity: true,
			lineTotal: true,
		},
		_count: { orderId: true },
		orderBy: { _sum: { lineTotal: "desc" } },
	});

	const rows = grouped.map((g) => {
		const paidQty = g._sum.quantity ?? 0;
		const freeQty = g._sum.freeQuantity ?? 0;
		return {
			productId: g.productId,
			productNameBn: g.productNameBn,
			productNameEn: g.productNameEn,
			paidQuantity: paidQty,
			freeQuantity: freeQty,
			totalUnits: paidQty + freeQty,
			revenue: g._sum.lineTotal ?? 0,
			lineItemsCount: g._count.orderId,
		};
	});

	return { range, q, rows };
};

const getSalesByProduct = async (rawQuery: unknown = {}) => {
	const { range, q, rows } = await aggregateSalesByProduct(rawQuery);
	const total = rows.length;
	const skip = (q.page - 1) * q.limit;
	return {
		range: { dateFrom: range.dateFrom, dateTo: range.dateTo },
		data: rows.slice(skip, skip + q.limit),
		meta: {
			page: q.page,
			limit: q.limit,
			total,
			totalPages: Math.ceil(total / q.limit),
		},
	};
};

const aggregateSalesByDistrict = async (rawQuery: unknown = {}) => {
	const q = parseQuery(PaginatedReportQueryZodSchema, rawQuery);
	const range = resolveDhakaReportRange(q.dateFrom, q.dateTo);

	const grouped = await prisma.order.groupBy({
		by: ["districtId", "districtName"],
		where: {
			...buildOrderRangeWhere(range.fromUtc, range.toUtc, q.orderSource),
			orderStatus: { notIn: EXCLUDED_SALES_STATUSES },
		},
		_count: { id: true },
		_sum: { grandTotal: true, deliveryCharge: true },
		orderBy: { _sum: { grandTotal: "desc" } },
	});

	const rows = grouped.map((g) => {
		const ordersCount = g._count.id;
		const sales = g._sum.grandTotal ?? 0;
		return {
			districtId: g.districtId,
			districtName: g.districtName,
			ordersCount,
			sales,
			deliveryChargeTotal: g._sum.deliveryCharge ?? 0,
			avgOrderValue: ordersCount > 0 ? Math.round(sales / ordersCount) : 0,
		};
	});

	return { range, q, rows };
};

const getSalesByDistrict = async (rawQuery: unknown = {}) => {
	const { range, q, rows } = await aggregateSalesByDistrict(rawQuery);
	const total = rows.length;
	const skip = (q.page - 1) * q.limit;
	return {
		range: { dateFrom: range.dateFrom, dateTo: range.dateTo },
		data: rows.slice(skip, skip + q.limit),
		meta: {
			page: q.page,
			limit: q.limit,
			total,
			totalPages: Math.ceil(total / q.limit),
		},
	};
};

const getCourierReport = async (rawQuery: unknown = {}) => {
	const q = parseQuery(ReportRangeQueryZodSchema, rawQuery);
	const range = resolveDhakaReportRange(q.dateFrom, q.dateTo);

	const orders = await prisma.order.findMany({
		where: buildOrderRangeWhere(range.fromUtc, range.toUtc, q.orderSource),
		select: {
			consignmentId: true,
			courierStatus: true,
			courierNeedsAttention: true,
			courierCodAmount: true,
			grandTotal: true,
			orderStatus: true,
		},
	});

	let bookedCount = 0;
	let unbookedActiveCount = 0;
	let deliveredCount = 0;
	let returnedCount = 0;
	let attentionCount = 0;
	let codTotal = 0;
	const statusBreakdown = new Map<string, number>();

	for (const o of orders) {
		if (o.consignmentId) {
			bookedCount += 1;
			codTotal += o.courierCodAmount ?? o.grandTotal;
			const cs = o.courierStatus || "unknown";
			statusBreakdown.set(cs, (statusBreakdown.get(cs) || 0) + 1);
			if (o.orderStatus === OrderStatus.DELIVERED) deliveredCount += 1;
			if (o.orderStatus === OrderStatus.RETURNED) returnedCount += 1;
			if (o.courierNeedsAttention) attentionCount += 1;
		} else if (!EXCLUDED_SALES_STATUSES.includes(o.orderStatus)) {
			unbookedActiveCount += 1;
		}
	}

	return {
		range: { dateFrom: range.dateFrom, dateTo: range.dateTo },
		summary: {
			totalOrders: orders.length,
			bookedCount,
			unbookedActiveCount,
			deliveredCount,
			returnedCount,
			attentionCount,
			codTotal,
		},
		byCourierStatus: [...statusBreakdown.entries()]
			.sort((a, b) => b[1] - a[1])
			.map(([status, count]) => ({ status, count })),
	};
};

const getCouponsReport = async (rawQuery: unknown = {}) => {
	const q = parseQuery(ReportRangeQueryZodSchema, rawQuery);
	const range = resolveDhakaReportRange(q.dateFrom, q.dateTo);

	const grouped = await prisma.order.groupBy({
		by: ["couponCode"],
		where: {
			...buildOrderRangeWhere(range.fromUtc, range.toUtc, q.orderSource),
			orderStatus: { notIn: EXCLUDED_SALES_STATUSES },
			couponCode: { not: null },
		},
		_count: { id: true },
		_sum: { discount: true, grandTotal: true },
		orderBy: { _count: { id: "desc" } },
	});

	return {
		range: { dateFrom: range.dateFrom, dateTo: range.dateTo },
		coupons: grouped.map((g) => ({
			couponCode: g.couponCode || "",
			usesCount: g._count.id,
			totalDiscount: g._sum.discount ?? 0,
			grossSales: g._sum.grandTotal ?? 0,
		})),
	};
};

const getAbandonedCartsReport = async (rawQuery: unknown = {}) => {
	const q = parseQuery(ReportRangeQueryZodSchema, rawQuery);
	const range = resolveDhakaReportRange(q.dateFrom, q.dateTo);

	const groups = await prisma.abandonedCart.groupBy({
		by: ["status"],
		where: {
			createdAt: { gte: range.fromUtc, lte: range.toUtc },
		},
		_count: { id: true },
		_sum: { subtotal: true },
	});

	let totalCarts = 0;
	let potentialValue = 0;
	let recoveredCount = 0;
	let recoveredValue = 0;
	const byStatus: Record<string, { count: number; value: number }> = {};

	for (const g of groups) {
		const c = g._count.id;
		const v = g._sum.subtotal ?? 0;
		totalCarts += c;
		potentialValue += v;
		byStatus[g.status] = { count: c, value: v };
		if (g.status === AbandonedCartStatus.RECOVERED) {
			recoveredCount = c;
			recoveredValue = v;
		}
	}

	return {
		range: { dateFrom: range.dateFrom, dateTo: range.dateTo },
		summary: {
			totalCarts,
			potentialValue,
			recoveredCount,
			recoveredValue,
			recoveryRatePct:
				totalCarts > 0
					? Math.round((recoveredCount / totalCarts) * 1000) / 10
					: 0,
		},
		byStatus,
	};
};

const logCsvExport = async (
	adminId: string,
	exportType: ReportExportType,
	dateFrom: string,
	dateTo: string,
	rowCount: number,
) => {
	await prisma.exportLog.create({
		data: { adminId, exportType, dateFrom, dateTo, rowCount },
	});
};

const streamCsvReport = async (
	exportType: ReportExportType,
	rawQuery: unknown,
	adminId: string,
	res: Response,
) => {
	const q = parseQuery(ReportRangeQueryZodSchema, rawQuery);
	const range = resolveDhakaReportRange(q.dateFrom, q.dateTo);

	const fileName = `mishtibag-${exportType}-${range.dateFrom}_to_${range.dateTo}.csv`;

	if (exportType === "orders") {
		const where = buildOrderRangeWhere(
			range.fromUtc,
			range.toUtc,
			q.orderSource,
		);
		const total = await prisma.order.count({ where });
		if (total > MAX_CSV_EXPORT_ROWS) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`সর্বোচ্চ ${MAX_CSV_EXPORT_ROWS} অর্ডার পর্যন্ত CSV এক্সপোর্ট করা যাবে। তারিখের পরিসীমা ছোট করুন।`,
			);
		}

		res.setHeader("Content-Type", "text/csv; charset=utf-8");
		res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
		res.setHeader("Cache-Control", "no-store");
		res.write("\uFEFF");
		res.write(
			formatCsvRow([
				"Order Number",
				"Date (Asia/Dhaka)",
				"Customer Name",
				"Phone",
				"District",
				"Thana",
				"Address",
				"Items",
				"Subtotal (BDT)",
				"Discount (BDT)",
				"Coupon",
				"Loyalty Discount (BDT)",
				"Referral Discount (BDT)",
				"Loyalty Points Redeemed",
				"Loyalty Points Earned",
				"Delivery Charge (BDT)",
				"Grand Total (BDT)",
				"Payment Method",
				"Payment Status",
				"Order Status",
				"Order Source",
				"Pre-Order",
				"Is Gift",
				"Gift Wrap Fee (BDT)",
				"Gift Recipient Name",
				"Gift Recipient Area",
				"Preferred Delivery Date",
				"Delivery Slot",
				"Consignment ID",
				"Tracking Code",
				"Courier Status",
			]),
		);

		const BATCH = 500;
		let written = 0;
		for (let skip = 0; skip < total; skip += BATCH) {
			const rows = await prisma.order.findMany({
				where,
				orderBy: [{ createdAt: "desc" }, { id: "desc" }],
				skip,
				take: BATCH,
				include: { items: true },
			});
			for (const o of rows) {
				const itemsSummary = o.items
					.map(
						(i) =>
							`${i.productNameBn}${i.variantName ? ` (${i.variantName})` : ""} x${i.quantity}${i.freeQuantity > 0 ? ` +${i.freeQuantity} free` : ""}`,
					)
					.join("; ");
				res.write(
					formatCsvRow([
						o.orderNumber,
						formatDhakaTimestamp(o.createdAt),
						o.customerName,
						o.phone,
						o.districtName,
						o.thanaName,
						o.address,
						itemsSummary,
						o.subtotal,
						o.discount,
						o.couponCode ?? "",
						o.loyaltyDiscount ?? 0,
						o.referralDiscount ?? 0,
						o.loyaltyPointsRedeemed ?? 0,
						o.loyaltyPointsEarned ?? 0,
						o.deliveryCharge,
						o.grandTotal,
						o.paymentMethod,
						o.paymentStatus,
						o.orderStatus,
						o.orderSource,
						o.isPreOrder ? "YES" : "NO",
						o.isGift ? "YES" : "NO",
						o.giftWrapFee ?? 0,
						o.giftRecipientName ?? "",
						o.isGift && o.giftRecipientDistrictName
							? `${o.giftRecipientThanaName ?? ""}, ${o.giftRecipientDistrictName}`
							: "",
						o.preferredDeliveryDate ?? "",
						o.deliverySlotLabel ?? "",
						o.consignmentId ?? "",
						o.trackingCode ?? "",
						o.courierStatus ?? "",
					]),
				);
				written += 1;
			}
		}

		await logCsvExport(
			adminId,
			"orders",
			range.dateFrom,
			range.dateTo,
			written,
		);
		res.end();
		return;
	}

	if (exportType === "products") {
		const { rows } = await aggregateSalesByProduct({
			...q,
			page: 1,
			limit: 100,
		});
		if (rows.length > MAX_CSV_EXPORT_ROWS) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`Export row limit (${MAX_CSV_EXPORT_ROWS}) exceeded.`,
			);
		}
		res.setHeader("Content-Type", "text/csv; charset=utf-8");
		res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
		res.setHeader("Cache-Control", "no-store");
		res.write("\uFEFF");
		res.write(
			formatCsvRow([
				"Product Name (Bn)",
				"Product Name (En)",
				"Paid Quantity",
				"Free Quantity",
				"Total Units",
				"Revenue (BDT)",
			]),
		);
		for (const r of rows) {
			res.write(
				formatCsvRow([
					r.productNameBn,
					r.productNameEn,
					r.paidQuantity,
					r.freeQuantity,
					r.totalUnits,
					r.revenue,
				]),
			);
		}
		await logCsvExport(
			adminId,
			"products",
			range.dateFrom,
			range.dateTo,
			rows.length,
		);
		res.end();
		return;
	}

	if (exportType === "districts") {
		const { rows } = await aggregateSalesByDistrict({
			...q,
			page: 1,
			limit: 100,
		});
		if (rows.length > MAX_CSV_EXPORT_ROWS) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`Export row limit (${MAX_CSV_EXPORT_ROWS}) exceeded.`,
			);
		}
		res.setHeader("Content-Type", "text/csv; charset=utf-8");
		res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
		res.setHeader("Cache-Control", "no-store");
		res.write("\uFEFF");
		res.write(
			formatCsvRow([
				"District Name",
				"Orders Count",
				"Sales (BDT)",
				"Delivery Charge Total (BDT)",
				"Average Order Value (BDT)",
			]),
		);
		for (const r of rows) {
			res.write(
				formatCsvRow([
					r.districtName,
					r.ordersCount,
					r.sales,
					r.deliveryChargeTotal,
					r.avgOrderValue,
				]),
			);
		}
		await logCsvExport(
			adminId,
			"districts",
			range.dateFrom,
			range.dateTo,
			rows.length,
		);
		res.end();
		return;
	}

	// Customers export (aggregated by phone across range)
	const where = buildOrderRangeWhere(range.fromUtc, range.toUtc, q.orderSource);
	const groupedCustomers = await prisma.order.groupBy({
		by: ["phone"],
		where,
		_count: { id: true },
		_max: { createdAt: true },
	});

	if (groupedCustomers.length > MAX_CSV_EXPORT_ROWS) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`সর্বোচ্চ ${MAX_CSV_EXPORT_ROWS} গ্রাহক পর্যন্ত CSV এক্সপোর্ট করা যাবে। তারিখের পরিসীমা ছোট করুন।`,
		);
	}

	const customerAgg = new Map<
		string,
		{
			phone: string;
			customerName: string;
			districtName: string;
			thanaName: string;
			totalOrders: number;
			validOrders: number;
			totalSpent: number;
			lastOrderAt: Date;
		}
	>();

	const totalOrderRows = await prisma.order.count({ where });
	const BATCH = 1000;
	for (let skip = 0; skip < totalOrderRows; skip += BATCH) {
		const chunk = await prisma.order.findMany({
			where,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: BATCH,
			select: {
				phone: true,
				customerName: true,
				districtName: true,
				thanaName: true,
				grandTotal: true,
				orderStatus: true,
				createdAt: true,
			},
		});
		for (const o of chunk) {
			const existing = customerAgg.get(o.phone);
			const isValid = !EXCLUDED_SALES_STATUSES.includes(o.orderStatus);
			if (!existing) {
				customerAgg.set(o.phone, {
					phone: o.phone,
					customerName: o.customerName,
					districtName: o.districtName,
					thanaName: o.thanaName,
					totalOrders: 1,
					validOrders: isValid ? 1 : 0,
					totalSpent: isValid ? o.grandTotal : 0,
					lastOrderAt: o.createdAt,
				});
			} else {
				existing.totalOrders += 1;
				if (isValid) {
					existing.validOrders += 1;
					existing.totalSpent += o.grandTotal;
				}
			}
		}
	}

	const sortedCustomers = [...customerAgg.values()].sort(
		(a, b) => b.totalSpent - a.totalSpent,
	);

	res.setHeader("Content-Type", "text/csv; charset=utf-8");
	res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
	res.setHeader("Cache-Control", "no-store");
	res.write("\uFEFF");
	res.write(
		formatCsvRow([
			"Customer Name",
			"Phone",
			"District",
			"Thana",
			"Total Orders",
			"Valid Orders",
			"Total Spent (BDT)",
			"Last Order Date (Asia/Dhaka)",
		]),
	);
	for (const c of sortedCustomers) {
		res.write(
			formatCsvRow([
				c.customerName,
				c.phone,
				c.districtName,
				c.thanaName,
				c.totalOrders,
				c.validOrders,
				c.totalSpent,
				formatDhakaTimestamp(c.lastOrderAt),
			]),
		);
	}
	await logCsvExport(
		adminId,
		"customers",
		range.dateFrom,
		range.dateTo,
		sortedCustomers.length,
	);
	res.end();
};

export const ReportServices = {
	getOverview,
	getSalesByDay,
	getSalesByProduct,
	getSalesByDistrict,
	getCourierReport,
	getCouponsReport,
	getAbandonedCartsReport,
	streamCsvReport,
};
