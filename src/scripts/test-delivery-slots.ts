import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../app";
import { OrderStatus, PaymentMethod, PaymentStatus } from "../generated/prisma/enums";
import { prisma } from "../app/lib/prisma";
import { BrandServices } from "../app/module/brand/brand.service";
import { buildSteadfastOrderPayload } from "../app/module/courier/steadfast.mapper";
import {
	computeAllowedDeliveryDateWindow,
	getDhakaNowInfo,
	parseAllowedWeekdays,
	validateDeliveryDateSelection,
} from "../app/module/delivery/deliverySlot.helpers";
import { DeliverySlotValidation } from "../app/module/delivery/deliverySlot.validation";
import { buildTelegramOrderMessage } from "../app/module/notification/telegram.service";
import { OrderValidation } from "../app/module/order/order.validation";

async function jsonFetch(
	baseUrl: string,
	path: string,
	options: RequestInit = {},
) {
	const res = await fetch(`${baseUrl}${path}`, {
		...options,
		headers: {
			"Content-Type": "application/json",
			...(options.headers || {}),
		},
	});
	const body = (await res.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	return { status: res.status, body };
}

function testDhakaSlotWindowAndValidation() {
	console.log("1. Testing Asia/Dhaka cutoff, lead days, weekdays & blackout rules...");

	// Before cutoff (10:00 Dhaka = 04:00 UTC)
	const beforeCutoff = new Date("2026-12-12T04:00:00.000Z");
	const infoBefore = getDhakaNowInfo(beforeCutoff);
	assert.equal(infoBefore.dateKey, "2026-12-12");
	assert.equal(infoBefore.timeHHMM, "10:00");

	const wBefore = computeAllowedDeliveryDateWindow({
		now: beforeCutoff,
		minLeadDays: 1,
		maxAdvanceDays: 14,
		cutoffTime: "18:00",
	});
	assert.equal(wBefore.cutoffPassed, false);
	assert.equal(wBefore.minDate, "2026-12-13");
	assert.equal(wBefore.maxDate, "2026-12-26");

	// After cutoff (20:00 Dhaka = 14:00 UTC) -> shifts minDate +1 day to Dec 14
	const afterCutoff = new Date("2026-12-12T14:00:00.000Z");
	const wAfter = computeAllowedDeliveryDateWindow({
		now: afterCutoff,
		minLeadDays: 1,
		maxAdvanceDays: 14,
		cutoffTime: "18:00",
	});
	assert.equal(wAfter.cutoffPassed, true);
	assert.equal(wAfter.minDate, "2026-12-14");

	// Pre-order window pushes minDate/maxDate cleanly
	const wPreOrder = computeAllowedDeliveryDateWindow({
		now: beforeCutoff,
		minLeadDays: 1,
		maxAdvanceDays: 7,
		cutoffTime: "18:00",
		isPreOrder: true,
		preOrderFrom: new Date("2026-12-20T00:00:00.000+06:00"),
		preOrderTo: new Date("2026-12-24T23:59:59.000+06:00"),
	});
	assert.equal(wPreOrder.minDate, "2026-12-20");
	assert.equal(wPreOrder.maxDate, "2026-12-24");

	// Blackout & weekday validation
	const allowedWeekdays = parseAllowedWeekdays("0,1,2,3,4,6"); // exclude Friday (5)
	const blackouts = new Set(["2026-12-16"]);

	// 2026-12-18 is Friday
	const fridayCheck = validateDeliveryDateSelection({
		dateKey: "2026-12-18",
		minDate: "2026-12-13",
		maxDate: "2026-12-26",
		allowedWeekdays,
		blackoutDates: blackouts,
	});
	assert.equal(fridayCheck.ok, false);

	const blackoutCheck = validateDeliveryDateSelection({
		dateKey: "2026-12-16",
		minDate: "2026-12-13",
		maxDate: "2026-12-26",
		allowedWeekdays,
		blackoutDates: blackouts,
	});
	assert.equal(blackoutCheck.ok, false);

	const goodCheck = validateDeliveryDateSelection({
		dateKey: "2026-12-15",
		minDate: "2026-12-13",
		maxDate: "2026-12-26",
		allowedWeekdays,
		blackoutDates: blackouts,
	});
	assert.equal(goodCheck.ok, true);

	console.log("   Dhaka cutoff & date validation passed.");
}

function testZodAndAlerts() {
	console.log("2. Testing Delivery Slot Zod schemas & alerts...");
	const badTime = DeliverySlotValidation.CreateDeliverySlotZodSchema.safeParse({
		nameBn: "সকাল",
		nameEn: "Morning",
		startTime: "25:00",
		endTime: "12:00",
	});
	assert.equal(badTime.success, false);

	const validSlotOrder = OrderValidation.CreateOrderZodSchema.safeParse({
		customerName: "রহিম",
		phone: "01712345678",
		address: "মিরপুর ১০, ঢাকা",
		districtId: 1,
		thanaId: 1,
		paymentMethod: "COD",
		preferredDeliveryDate: "2026-12-15",
		deliverySlotId: "11111111-1111-4111-8111-111111111111",
		items: [{ productId: "22222222-2222-4222-8222-222222222222", quantity: 1 }],
	});
	assert.equal(validSlotOrder.success, true);

	const courierRes = buildSteadfastOrderPayload({
		id: "ord-slot-1",
		orderNumber: "MB-2026-000777",
		customerName: "রহিম",
		phone: "01712345678",
		address: "মিরপুর ১০",
		districtName: "ঢাকা",
		thanaName: "মিরপুর",
		grandTotal: 1000,
		paymentMethod: PaymentMethod.COD,
		paymentStatus: PaymentStatus.UNPAID,
		orderStatus: OrderStatus.CONFIRMED,
		preferredDeliveryDate: "2026-12-15",
		deliverySlotLabel: "সকাল (09:00–13:00)",
	});
	assert.match(courierRes.payload.note || "", /2026-12-15/);

	const tg = buildTelegramOrderMessage({
		id: "ord-slot-1",
		orderNumber: "MB-2026-000777",
		customerName: "রহিম",
		phone: "01712345678",
		districtName: "ঢাকা",
		thanaName: "মিরপুর",
		subtotal: 900,
		discount: 0,
		deliveryCharge: 100,
		grandTotal: 1000,
		paymentMethod: "COD",
		preferredDeliveryDate: "2026-12-15",
		deliverySlotLabel: "সকাল (09:00–13:00)",
		items: [{ productNameBn: "আম", quantity: 1 }],
	});
	assert.match(tg, /2026-12-15/);
	console.log("   Delivery Slot schemas & alerts passed.");
}

async function testHttpGates() {
	console.log("3. Testing Delivery Slots HTTP auth & feature gate...");
	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as AddressInfo).port;
	const baseUrl = `http://127.0.0.1:${port}`;

	try {
		const siteConfig = await BrandServices.getPublishedSiteConfig();
		assert.equal(typeof siteConfig.features.deliverySlots, "boolean");

		const adminRes = await jsonFetch(baseUrl, "/api/v1/delivery/admin/slots");
		assert.ok(adminRes.status === 401 || adminRes.status === 403);

		if (!siteConfig.features.deliverySlots) {
			const pubRes = await jsonFetch(baseUrl, "/api/v1/delivery/slots");
			assert.equal(pubRes.status, 403);
			assert.equal(pubRes.body?.errorCode, "FEATURE_DISABLED");
		}
		console.log("   HTTP auth & feature gate checks passed.");
	} finally {
		server.closeAllConnections?.();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
}

async function main() {
	testDhakaSlotWindowAndValidation();
	testZodAndAlerts();
	await testHttpGates();
	console.log("\nALL DELIVERY SLOT TESTS PASSED.");
}

main()
	.catch((err) => {
		console.error("Test failed:", err);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
