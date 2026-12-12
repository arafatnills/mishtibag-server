import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../app";
import { PaymentMethod } from "../generated/prisma/enums";
import { prisma } from "../app/lib/prisma";
import { BrandServices } from "../app/module/brand/brand.service";
import {
	computeEarnedPoints,
	computeExpiredPointsDelta,
	computeMaxRedeemablePoints,
	computePointsDiscountBdt,
	DEFAULT_LOYALTY_SETTINGS,
	generateReferralCodeCandidate,
} from "../app/module/loyalty/loyalty.helpers";
import { LoyaltyValidation } from "../app/module/loyalty/loyalty.validation";
import { buildTelegramOrderMessage } from "../app/module/notification/telegram.service";
import { buildTextMessageBody } from "../app/module/notification/whatsapp.service";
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

function testLoyaltyDomainMath() {
	console.log("1. Testing loyalty earning, redemption caps, expiry FIFO & code generation...");

	// Earning points (1 pt per 100 BDT)
	assert.equal(computeEarnedPoints(1050, DEFAULT_LOYALTY_SETTINGS), 10);
	assert.equal(computeEarnedPoints(99, DEFAULT_LOYALTY_SETTINGS), 0);
	assert.equal(computeEarnedPoints(0, DEFAULT_LOYALTY_SETTINGS), 0);

	// Max redeemable cap: min order 500, 20% cap, 1 pt = 1 BDT
	const tooSmall = computeMaxRedeemablePoints({
		pointsBalance: 500,
		subtotalAfterPromoDiscounts: 450,
		settings: DEFAULT_LOYALTY_SETTINGS,
	});
	assert.equal(tooSmall.maxPoints, 0);
	assert.equal(tooSmall.maxDiscountBdt, 0);

	const cappedByPct = computeMaxRedeemablePoints({
		pointsBalance: 1000,
		subtotalAfterPromoDiscounts: 1000,
		settings: DEFAULT_LOYALTY_SETTINGS, // 20% = 200 BDT = 200 pts
	});
	assert.equal(cappedByPct.maxPoints, 200);
	assert.equal(cappedByPct.maxDiscountBdt, 200);

	const cappedByBalance = computeMaxRedeemablePoints({
		pointsBalance: 75,
		subtotalAfterPromoDiscounts: 2000,
		settings: DEFAULT_LOYALTY_SETTINGS,
	});
	assert.equal(cappedByBalance.maxPoints, 75);
	assert.equal(cappedByBalance.maxDiscountBdt, 75);
	assert.equal(computePointsDiscountBdt(40, 2), 80);

	// FIFO expiry delta math: 100 expired credits - 40 redeemed = 60 to expire, then 0 next time
	const expFirst = computeExpiredPointsDelta({
		totalExpiredPositiveCredits: 100,
		totalConsumedOrReversed: 40,
		totalAlreadyExpired: 0,
	});
	assert.equal(expFirst, 60);

	const expSecond = computeExpiredPointsDelta({
		totalExpiredPositiveCredits: 100,
		totalConsumedOrReversed: 40,
		totalAlreadyExpired: 60,
	});
	assert.equal(expSecond, 0);

	// Deterministic unique candidate generation
	const code1 = generateReferralCodeCandidate("01711223344", 0);
	const code2 = generateReferralCodeCandidate("01711223344", 1);
	assert.match(code1, /^MB44[A-F0-9]{6}$/);
	assert.notEqual(code1, code2);
	console.log("   Loyalty domain math passed.");
}

function testLoyaltyValidationAndAlerts() {
	console.log("2. Testing Zod validation, order verification rules & alerts...");

	// Public check requires BOTH normalized phone AND valid orderNumber
	const badCheck = LoyaltyValidation.CheckLoyaltyZodSchema.safeParse({
		phone: "+8801711223344",
		orderNumber: "bad",
	});
	assert.equal(badCheck.success, false);

	const goodCheck = LoyaltyValidation.CheckLoyaltyZodSchema.parse({
		phone: "+8801711223344",
		orderNumber: "mb-2026-000123",
	});
	assert.equal(goodCheck.phone, "01711223344");
	assert.equal(goodCheck.orderNumber, "MB-2026-000123");

	// Admin adjustment requires non-zero points & mandatory reason >= 5 chars
	const badAdjReason = LoyaltyValidation.AdminAdjustLoyaltyZodSchema.safeParse({
		phone: "01711223344",
		points: 50,
		reason: "ok",
	});
	assert.equal(badAdjReason.success, false);

	const badAdjZero = LoyaltyValidation.AdminAdjustLoyaltyZodSchema.safeParse({
		phone: "01711223344",
		points: 0,
		reason: "Compensation for delayed parcel",
	});
	assert.equal(badAdjZero.success, false);

	const goodAdj = LoyaltyValidation.AdminAdjustLoyaltyZodSchema.safeParse({
		phone: "01711223344",
		points: -25,
		reason: "Manual correction for duplicate adjustment",
	});
	assert.equal(goodAdj.success, true);

	// Public order with redeemPoints > 0 MUST require loyaltyVerifyOrderNumber
	const missingVerify = OrderValidation.CreateOrderZodSchema.safeParse({
		customerName: "রহিম",
		phone: "01711223344",
		address: "ধানমন্ডি ঢাকা ১২০৯",
		districtId: 1,
		thanaId: 1,
		paymentMethod: PaymentMethod.COD,
		redeemPoints: 50,
		items: [{ productId: "11111111-1111-4111-8111-111111111111", quantity: 1 }],
	});
	assert.equal(missingVerify.success, false);

	const withVerify = OrderValidation.CreateOrderZodSchema.safeParse({
		customerName: "রহিম",
		phone: "01711223344",
		address: "ধানমন্ডি ঢাকা ১২০৯",
		districtId: 1,
		thanaId: 1,
		paymentMethod: PaymentMethod.COD,
		redeemPoints: 50,
		loyaltyVerifyOrderNumber: "MB-2026-000010",
		referralCode: "mb44abc123",
		items: [{ productId: "11111111-1111-4111-8111-111111111111", quantity: 1 }],
	});
	assert.equal(withVerify.success, true);

	// Telegram & WhatsApp order alerts render loyalty & referral discounts
	const alertInput = {
		id: "ord-1",
		orderNumber: "MB-2026-000999",
		customerName: "রহিম",
		phone: "01711223344",
		districtName: "ঢাকা",
		thanaName: "ধানমন্ডি",
		subtotal: 1500,
		discount: 0,
		loyaltyPointsRedeemed: 50,
		loyaltyDiscount: 50,
		referralDiscount: 50,
		deliveryCharge: 70,
		grandTotal: 1470,
		paymentMethod: "COD" as const,
		items: [{ productNameBn: "মধু", quantity: 1 }],
	};
	const tg = buildTelegramOrderMessage(alertInput);
	assert.match(tg, /লয়্যালটি পয়েন্ট ছাড়/);
	assert.match(tg, /রেফারেল ছাড়/);
	const wa = buildTextMessageBody(alertInput);
	assert.match(wa, /লয়্যালটি ছাড়/);
	assert.match(wa, /রেফারেল ছাড়/);
	console.log("   Zod validation & alert formatting passed.");
}

async function testHttpGates() {
	console.log("3. Testing Loyalty HTTP auth & feature gate...");
	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as AddressInfo).port;
	const baseUrl = `http://127.0.0.1:${port}`;

	try {
		const siteConfig = await BrandServices.getPublishedSiteConfig();
		assert.equal(typeof siteConfig.features.loyaltyReferral, "boolean");

		// Admin endpoints must reject unauthenticated requests
		const adminAccounts = await jsonFetch(baseUrl, "/api/v1/admin/loyalty/accounts");
		assert.ok(adminAccounts.status === 401 || adminAccounts.status === 403);

		const adminAdjust = await jsonFetch(baseUrl, "/api/v1/admin/loyalty/adjust", {
			method: "POST",
			body: JSON.stringify({
				phone: "01711223344",
				points: 10,
				reason: "Unauthorized test",
			}),
		});
		assert.ok(adminAdjust.status === 401 || adminAdjust.status === 403);

		if (!siteConfig.features.loyaltyReferral) {
			const checkRes = await jsonFetch(baseUrl, "/api/v1/loyalty/check", {
				method: "POST",
				body: JSON.stringify({
					phone: "01711223344",
					orderNumber: "MB-2026-000001",
				}),
			});
			assert.equal(checkRes.status, 403);
			assert.equal(checkRes.body?.errorCode, "FEATURE_DISABLED");

			const refRes = await jsonFetch(
				baseUrl,
				"/api/v1/loyalty/referral/validate?code=MB44TEST",
			);
			assert.equal(refRes.status, 403);
			assert.equal(refRes.body?.errorCode, "FEATURE_DISABLED");
		}
		console.log("   HTTP auth & feature gate checks passed.");
	} finally {
		server.closeAllConnections?.();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
}

async function main() {
	testLoyaltyDomainMath();
	testLoyaltyValidationAndAlerts();
	await testHttpGates();
	console.log("\nALL LOYALTY & REFERRAL TESTS PASSED.");
}

main()
	.catch((err) => {
		console.error("Test failed:", err);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
