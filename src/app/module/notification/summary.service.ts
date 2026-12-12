import { subDays } from "date-fns";
import {
	AbandonedCartStatus,
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";
import config, { parseTelegramChatIds } from "../../config";
import { prisma } from "../../lib/prisma";
import {
	formatDhakaDateKey,
	parseDhakaDateEnd,
	parseDhakaDateStart,
} from "../../utils/helpers";
import { BrandServices } from "../brand/brand.service";
import {
	DEFAULT_LOW_STOCK_THRESHOLD,
	isProductCurrentlyAvailable,
} from "./lowStock.service";
import {
	escapeTelegramHtml,
	sendTelegramCustomHtmlNotice,
} from "./telegram.service";

export const ALL_SUMMARY_SECTIONS = [
	"sales",
	"payments",
	"statuses",
	"preorder",
	"courier",
	"abandoned",
	"topProducts",
	"topDistricts",
	"lowStock",
	"backup",
] as const;

export type SummarySectionKey = (typeof ALL_SUMMARY_SECTIONS)[number];

export interface IDailySummaryMetrics {
	date: string;
	previousDate: string;
	totalOrders: number;
	previousTotalOrders: number;
	orderDelta: number;
	salesOrdersCount: number;
	totalSales: number;
	avgOrderValue: number;
	codCount: number;
	codAmount: number;
	bkashCount: number;
	bkashAmount: number;
	statusCounts: Record<string, number>;
	preOrderCount: number;
	pendingBkashCount: number;
	courierBookedToday: number;
	courierDeliveredCount: number;
	courierReturnedCount: number;
	courierAttentionCount: number;
	abandonedNewCount: number;
	abandonedRecoveredCount: number;
	notifyRequestsToday?: number;
	topProducts: Array<{ nameBn: string; quantity: number }>;
	topDistricts: Array<{ name: string; count: number }>;
	lowStockItems: Array<{
		nameBn: string;
		variantName: string | null;
		stock: number;
	}>;
	backup: {
		lastBackupAt: Date | null;
		lastBackupStatus: string | null;
		isStaleOrMissing: boolean;
		ageHours: number | null;
	};
}

const ORDER_STATUS_BN: Record<string, string> = {
	PENDING: "পেন্ডিং",
	CONFIRMED: "কনফার্মড",
	PROCESSING: "প্রসেসিং",
	SHIPPED: "শিপড",
	DELIVERED: "ডেলিভারড",
	CANCELLED: "বাতিল",
	RETURNED: "রিটার্নড",
};

function formatBdt(amount: number): string {
	return `৳${Math.round(amount).toLocaleString("en-US")}`;
}

export function normalizeIncludedSections(raw: unknown): SummarySectionKey[] {
	if (!Array.isArray(raw)) {
		return [...ALL_SUMMARY_SECTIONS];
	}
	const valid = new Set<string>(ALL_SUMMARY_SECTIONS);
	const picked = raw.filter(
		(item): item is SummarySectionKey =>
			typeof item === "string" && valid.has(item),
	);
	return picked.length > 0 ? picked : [...ALL_SUMMARY_SECTIONS];
}

export async function buildDailySummaryMetrics(
	targetDateStr?: string,
): Promise<IDailySummaryMetrics> {
	const now = new Date();
	const date =
		targetDateStr && /^\d{4}-\d{2}-\d{2}$/.test(targetDateStr.trim())
			? targetDateStr.trim()
			: formatDhakaDateKey(now);

	const dayStart = parseDhakaDateStart(date) ?? now;
	const dayEnd = parseDhakaDateEnd(date) ?? now;
	const prevDate = formatDhakaDateKey(subDays(dayStart, 1));
	const prevStart = parseDhakaDateStart(prevDate) ?? subDays(dayStart, 1);
	const prevEnd = parseDhakaDateEnd(prevDate) ?? dayStart;

	const [
		setting,
		dayOrders,
		prevDayOrdersCount,
		pendingBkashCount,
		courierBookedToday,
		courierAttentionCount,
		abandonedNewCount,
		abandonedRecoveredCount,
		notifyRequestsToday,
		orderItems,
		activeProducts,
	] = await Promise.all([
		prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
		}),
		prisma.order.findMany({
			where: { createdAt: { gte: dayStart, lte: dayEnd } },
			select: {
				id: true,
				grandTotal: true,
				paymentMethod: true,
				orderStatus: true,
				isPreOrder: true,
				districtName: true,
				consignmentId: true,
			},
		}),
		prisma.order.count({
			where: { createdAt: { gte: prevStart, lte: prevEnd } },
		}),
		prisma.order.count({
			where: {
				paymentMethod: PaymentMethod.BKASH,
				paymentStatus: PaymentStatus.PENDING_VERIFICATION,
				orderStatus: { notIn: [OrderStatus.CANCELLED, OrderStatus.RETURNED] },
			},
		}),
		prisma.order.count({
			where: {
				courierBookedAt: { gte: dayStart, lte: dayEnd },
				consignmentId: { not: null },
			},
		}),
		prisma.order.count({
			where: {
				consignmentId: { not: null },
				courierNeedsAttention: true,
				orderStatus: { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] },
			},
		}),
		prisma.abandonedCart.count({
			where: { createdAt: { gte: dayStart, lte: dayEnd } },
		}),
		prisma.abandonedCart.count({
			where: {
				status: AbandonedCartStatus.RECOVERED,
				updatedAt: { gte: dayStart, lte: dayEnd },
			},
		}),
		prisma.stockNotifyRequest.count({
			where: { createdAt: { gte: dayStart, lte: dayEnd } },
		}),
		prisma.orderItem.findMany({
			where: {
				order: {
					createdAt: { gte: dayStart, lte: dayEnd },
					orderStatus: { not: OrderStatus.CANCELLED },
				},
			},
			select: {
				productNameBn: true,
				quantity: true,
				freeQuantity: true,
			},
		}),
		prisma.product.findMany({
			where: { isActive: true },
			select: {
				id: true,
				nameBn: true,
				stock: true,
				lowStockThreshold: true,
				availabilityStatus: true,
				seasonEndsAt: true,
				variants: {
					where: { isActive: true },
					select: {
						id: true,
						nameBn: true,
						stock: true,
						lowStockThreshold: true,
					},
				},
			},
		}),
	]);

	const statusCounts: Record<string, number> = {};
	let salesOrdersCount = 0;
	let totalSales = 0;
	let codCount = 0;
	let codAmount = 0;
	let bkashCount = 0;
	let bkashAmount = 0;
	let preOrderCount = 0;
	let courierDeliveredCount = 0;
	let courierReturnedCount = 0;
	const districtCounts = new Map<string, number>();

	for (const order of dayOrders) {
		statusCounts[order.orderStatus] =
			(statusCounts[order.orderStatus] || 0) + 1;
		if (order.isPreOrder) preOrderCount += 1;

		if (order.consignmentId) {
			if (order.orderStatus === OrderStatus.DELIVERED) {
				courierDeliveredCount += 1;
			}
			if (order.orderStatus === OrderStatus.RETURNED) {
				courierReturnedCount += 1;
			}
		}

		if (order.orderStatus !== OrderStatus.CANCELLED) {
			salesOrdersCount += 1;
			totalSales += order.grandTotal;
			if (order.paymentMethod === PaymentMethod.COD) {
				codCount += 1;
				codAmount += order.grandTotal;
			} else if (order.paymentMethod === PaymentMethod.BKASH) {
				bkashCount += 1;
				bkashAmount += order.grandTotal;
			}
			const dist = order.districtName?.trim() || "অন্যান্য";
			districtCounts.set(dist, (districtCounts.get(dist) || 0) + 1);
		}
	}

	const productQty = new Map<string, number>();
	for (const item of orderItems) {
		const name = item.productNameBn?.trim() || "পণ্য";
		const qty = (item.quantity || 0) + (item.freeQuantity || 0);
		productQty.set(name, (productQty.get(name) || 0) + qty);
	}

	const topProducts = [...productQty.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 3)
		.map(([nameBn, quantity]) => ({ nameBn, quantity }));

	const topDistricts = [...districtCounts.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 3)
		.map(([name, count]) => ({ name, count }));

	const defaultThreshold =
		setting.defaultLowStockThreshold > 0
			? setting.defaultLowStockThreshold
			: DEFAULT_LOW_STOCK_THRESHOLD;
	const lowStockItems: Array<{
		nameBn: string;
		variantName: string | null;
		stock: number;
	}> = [];

	for (const p of activeProducts) {
		if (!isProductCurrentlyAvailable(p, now)) {
			continue;
		}
		if (p.variants.length > 0) {
			for (const v of p.variants) {
				const thresh =
					v.lowStockThreshold ?? p.lowStockThreshold ?? defaultThreshold;
				if (v.stock <= thresh) {
					lowStockItems.push({
						nameBn: p.nameBn,
						variantName: v.nameBn,
						stock: v.stock,
					});
				}
			}
		} else {
			const thresh = p.lowStockThreshold ?? defaultThreshold;
			if (p.stock <= thresh) {
				lowStockItems.push({
					nameBn: p.nameBn,
					variantName: null,
					stock: p.stock,
				});
			}
		}
	}
	lowStockItems.sort((a, b) => a.stock - b.stock);

	const lastBackupAt = setting.lastBackupAt;
	const lastBackupStatus = setting.lastBackupStatus;
	const ageHours = lastBackupAt
		? Math.round(((now.getTime() - lastBackupAt.getTime()) / 3600000) * 10) / 10
		: null;
	const isStaleOrMissing =
		!lastBackupAt ||
		lastBackupStatus !== "SUCCESS" ||
		(ageHours !== null && ageHours > 36);

	return {
		date,
		previousDate: prevDate,
		totalOrders: dayOrders.length,
		previousTotalOrders: prevDayOrdersCount,
		orderDelta: dayOrders.length - prevDayOrdersCount,
		salesOrdersCount,
		totalSales,
		avgOrderValue:
			salesOrdersCount > 0 ? Math.round(totalSales / salesOrdersCount) : 0,
		codCount,
		codAmount,
		bkashCount,
		bkashAmount,
		statusCounts,
		preOrderCount,
		pendingBkashCount,
		courierBookedToday,
		courierDeliveredCount,
		courierReturnedCount,
		courierAttentionCount,
		abandonedNewCount,
		abandonedRecoveredCount,
		notifyRequestsToday,
		topProducts,
		topDistricts,
		lowStockItems,
		backup: {
			lastBackupAt,
			lastBackupStatus,
			isStaleOrMissing,
			ageHours,
		},
	};
}

export function formatDailySummaryHtml(
	metrics: IDailySummaryMetrics,
	includeSections: SummarySectionKey[] = [...ALL_SUMMARY_SECTIONS],
	clientUrl?: string,
	shopName = "মিষ্টিবাগ",
): string {
	const enabled = new Set(includeSections);
	const lines: string[] = [];

	lines.push(
		`📊 <b>${escapeTelegramHtml(shopName, 60)} দৈনিক সারসংক্ষেপ — ${escapeTelegramHtml(metrics.date, 24)}</b>`,
	);

	if (enabled.has("sales")) {
		const deltaStr =
			metrics.orderDelta >= 0
				? `+${metrics.orderDelta}`
				: `${metrics.orderDelta}`;
		lines.push("");
		lines.push(
			`📦 মোট অর্ডার: <b>${metrics.totalOrders}টি</b> (${deltaStr} গতকালের তুলনায়)`,
		);
		lines.push(`💰 মোট বিক্রি: <b>${formatBdt(metrics.totalSales)}</b>`);
		lines.push(`📈 গড় অর্ডার মূল্য: ${formatBdt(metrics.avgOrderValue)}`);
	}

	if (enabled.has("payments")) {
		lines.push("");
		lines.push(
			`💳 <b>পেমেন্ট:</b> COD ${metrics.codCount}টি (${formatBdt(metrics.codAmount)}) · bKash ${metrics.bkashCount}টি (${formatBdt(metrics.bkashAmount)})`,
		);
		if (metrics.pendingBkashCount > 0) {
			lines.push(
				`⚠️ বিকাশ ভেরিফিকেশন বাকি: <b>${metrics.pendingBkashCount}টি</b>`,
			);
		}
	}

	if (enabled.has("statuses")) {
		const parts = Object.entries(metrics.statusCounts)
			.filter(([, count]) => count > 0)
			.map(
				([status, count]) => `${ORDER_STATUS_BN[status] || status}: ${count}`,
			);
		if (parts.length > 0) {
			lines.push(`📋 স্ট্যাটাস: ${escapeTelegramHtml(parts.join(" · "), 300)}`);
		}
	}

	if (enabled.has("preorder") && metrics.preOrderCount > 0) {
		lines.push(`🌿 প্রি-অর্ডার: ${metrics.preOrderCount}টি`);
	}

	if (
		enabled.has("courier") &&
		(metrics.courierBookedToday > 0 ||
			metrics.courierDeliveredCount > 0 ||
			metrics.courierReturnedCount > 0 ||
			metrics.courierAttentionCount > 0)
	) {
		lines.push("");
		lines.push(
			`🚚 <b>কুরিয়ার:</b> বুকড ${metrics.courierBookedToday} · ডেলিভারড ${metrics.courierDeliveredCount} · রিটার্নড ${metrics.courierReturnedCount} · মনোযোগ প্রয়োজন ${metrics.courierAttentionCount}`,
		);
	}

	if (
		enabled.has("abandoned") &&
		(metrics.abandonedNewCount > 0 || metrics.abandonedRecoveredCount > 0)
	) {
		lines.push(
			`🛒 অসম্পূর্ণ কার্ট: নতুন ${metrics.abandonedNewCount} · রিকভার্ড ${metrics.abandonedRecoveredCount}`,
		);
	}

	if ((metrics.notifyRequestsToday ?? 0) > 0) {
		lines.push(`🔔 স্টক রিমাইন্ডার অনুরোধ (আজ): ${metrics.notifyRequestsToday}টি`);
	}

	if (enabled.has("topProducts") && metrics.topProducts.length > 0) {
		lines.push("");
		lines.push("🏆 <b>শীর্ষ পণ্য:</b>");
		for (const item of metrics.topProducts) {
			lines.push(
				`• ${escapeTelegramHtml(item.nameBn, 80)} — ${item.quantity}টি`,
			);
		}
	}

	if (enabled.has("topDistricts") && metrics.topDistricts.length > 0) {
		lines.push("");
		lines.push("📍 <b>শীর্ষ জেলা:</b>");
		const distLine = metrics.topDistricts
			.map((d) => `${escapeTelegramHtml(d.name, 40)} (${d.count})`)
			.join(" · ");
		lines.push(distLine);
	}

	if (enabled.has("lowStock") && metrics.lowStockItems.length > 0) {
		lines.push("");
		lines.push(`⚠️ <b>কম স্টক (${metrics.lowStockItems.length}):</b>`);
		for (const item of metrics.lowStockItems.slice(0, 6)) {
			const varPart = item.variantName
				? ` (${escapeTelegramHtml(item.variantName, 30)})`
				: "";
			lines.push(
				`• ${escapeTelegramHtml(item.nameBn, 70)}${varPart} — বাকি ${item.stock}`,
			);
		}
		if (metrics.lowStockItems.length > 6) {
			lines.push(`…আরও ${metrics.lowStockItems.length - 6}টি`);
		}
	}

	if (enabled.has("backup")) {
		lines.push("");
		if (metrics.backup.isStaleOrMissing) {
			lines.push(
				"🛡️ <b>ব্যাকআপ সতর্কতা:</b> ৩৬ ঘণ্টার মধ্যে কোনো সফল ডাটাবেস ব্যাকআপ পাওয়া যায়নি!",
			);
		} else {
			lines.push(`🛡️ ব্যাকআপ: সফল (${metrics.backup.ageHours ?? 0} ঘণ্টা আগে)`);
		}
	}

	const adminBase = clientUrl?.trim().replace(/\/+$/, "");
	if (adminBase) {
		lines.push("");
		lines.push(
			`<a href="${escapeTelegramHtml(`${adminBase}/admin/reports`, 200)}">বিস্তারিত রিপোর্ট দেখুন</a>`,
		);
	}

	const text = lines.join("\n");
	return text.length > 3950 ? `${text.slice(0, 3947)}…` : text;
}

export async function sendDailySummaryReport(
	options: {
		date?: string;
		force?: boolean;
		isCron?: boolean;
		fetchFn?: typeof fetch;
		timeoutMs?: number;
	} = {},
) {
	const now = new Date();
	const targetDate =
		options.date && /^\d{4}-\d{2}-\d{2}$/.test(options.date.trim())
			? options.date.trim()
			: formatDhakaDateKey(now);

	const [setting, brandConfig] = await Promise.all([
		prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
		}),
		BrandServices.getPublishedSiteConfig(),
	]);

	if (
		options.isCron &&
		!options.force &&
		(!setting.dailySummaryEnabled || !brandConfig.features.telegramAlerts)
	) {
		return {
			skipped: true,
			reason: "DISABLED",
			date: targetDate,
			success: false,
		};
	}

	if (
		options.isCron &&
		!options.force &&
		setting.lastDailySummaryDate === targetDate
	) {
		return {
			skipped: true,
			reason: "ALREADY_SENT_FOR_DATE",
			date: targetDate,
			success: true,
		};
	}

	const includeSections = normalizeIncludedSections(
		setting.dailySummaryIncludeSections,
	);
	const metrics = await buildDailySummaryMetrics(targetDate);
	const html = formatDailySummaryHtml(
		metrics,
		includeSections,
		config.primary_client_url,
		brandConfig.shopName,
	);

	const extraChatIds = parseTelegramChatIds(setting.telegramExtraChatIds);
	const chatIds = [...new Set([...config.telegram.chatIds, ...extraChatIds])];

	if (!config.telegram.botToken || chatIds.length === 0) {
		await prisma.notificationLog.create({
			data: {
				type: "DAILY_SUMMARY",
				channel: "TELEGRAM",
				orderNumber: targetDate,
				status: "SKIPPED",
				errorCode: "NOT_CONFIGURED",
				errorMessage: "Telegram configuration is incomplete",
			},
		});
		return {
			skipped: true,
			reason: "NOT_CONFIGURED",
			date: targetDate,
			success: false,
			metrics,
		};
	}

	const result = await sendTelegramCustomHtmlNotice(html, {
		fetchFn: options.fetchFn,
		timeoutMs: options.timeoutMs,
		configOverride: { chatIds },
	});

	await prisma.notificationLog.create({
		data: {
			type: "DAILY_SUMMARY",
			channel: "TELEGRAM",
			orderNumber: targetDate,
			status: result.success ? "SENT" : "FAILED",
			errorCode: result.errorCode ?? null,
			errorMessage: result.errorMessage ?? null,
			providerMessageId: result.messageId ?? null,
		},
	});

	if (result.success) {
		await prisma.siteSetting.update({
			where: { id: 1 },
			data: {
				lastDailySummaryDate: targetDate,
				lastDailySummaryAt: now,
			},
		});
	}

	return {
		skipped: false,
		date: targetDate,
		success: result.success,
		errorCode: result.errorCode,
		errorMessage: result.errorMessage,
		messageId: result.messageId,
		metrics,
	};
}
