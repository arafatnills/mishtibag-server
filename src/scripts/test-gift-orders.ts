import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../app";
import { OrderStatus, PaymentMethod, PaymentStatus } from "../generated/prisma/enums";
import { prisma } from "../app/lib/prisma";
import { BrandServices } from "../app/module/brand/brand.service";
import { buildSteadfastOrderPayload } from "../app/module/courier/steadfast.mapper";
import { buildTelegramOrderMessage } from "../app/module/notification/telegram.service";
import { buildTextMessageBody } from "../app/module/notification/whatsapp.service";
import { OrderValidation } from "../app/module/order/order.validation";
import { SettingValidation } from "../app/module/setting/setting.validation";

function testSteadfastGiftRouting() {
	console.log("1. Testing Steadfast courier recipient routing for Gift Orders...");

	const giftOrderRes = buildSteadfastOrderPayload({
		id: "ord-gift-1",
		orderNumber: "MB-2026-000888",
		customerName: "Sender Rahim",
		phone: "01711111111",
		address: "Mirpur 10",
		districtName: "ঢাকা",
		thanaName: "মিরপুর",
		grandTotal: 1550,
		paymentMethod: PaymentMethod.BKASH,
		paymentStatus: PaymentStatus.PAID,
		orderStatus: OrderStatus.CONFIRMED,
		isGift: true,
		giftWrapSelected: true,
		giftRecipientName: "Recipient Karim",
		giftRecipientPhone: "+8801822222222",
		giftRecipientAddress: "House 12, Road 3, Nasirabad",
		giftRecipientDistrictName: "চট্টগ্রাম",
		giftRecipientThanaName: "পাঁচলাইশ",
	});

	assert.equal(giftOrderRes.errors.length, 0);
	assert.equal(giftOrderRes.payload.recipient_name, "Recipient Karim");
	assert.equal(giftOrderRes.payload.recipient_phone, "01822222222");
	assert.match(giftOrderRes.payload.recipient_address, /Nasirabad/);
	assert.match(giftOrderRes.payload.recipient_address, /চট্টগ্রাম/);
	assert.equal(giftOrderRes.payload.cod_amount, 0);
	assert.match(giftOrderRes.payload.note || "", /গিফট অর্ডার/);

	const regularRes = buildSteadfastOrderPayload({
		id: "ord-reg-1",
		orderNumber: "MB-2026-000889",
		customerName: "Buyer Nila",
		phone: "01711111111",
		address: "Dhanmondi 27",
		districtName: "ঢাকা",
		thanaName: "ধানমন্ডি",
		grandTotal: 900,
		paymentMethod: PaymentMethod.COD,
		paymentStatus: PaymentStatus.UNPAID,
		orderStatus: OrderStatus.CONFIRMED,
		isGift: false,
	});
	assert.equal(regularRes.payload.recipient_name, "Buyer Nila");
	assert.equal(regularRes.payload.cod_amount, 900);
	console.log("   Steadfast courier gift routing passed.");
}

function testGiftNotifications() {
	console.log("2. Testing Telegram & WhatsApp gift alert formatting...");
	const sampleOrder = {
		id: "ord-gift-1",
		orderNumber: "MB-2026-000888",
		customerName: "Sender Rahim",
		phone: "01711111111",
		districtName: "ঢাকা",
		thanaName: "মিরপুর",
		subtotal: 1400,
		discount: 0,
		deliveryCharge: 100,
		grandTotal: 1550,
		paymentMethod: "COD" as const,
		isGift: true,
		giftWrapSelected: true,
		giftWrapFee: 50,
		giftRecipientName: "Recipient Karim",
		giftRecipientPhone: "01822222222",
		giftRecipientDistrictName: "চট্টগ্রাম",
		giftRecipientThanaName: "পাঁচলাইশ",
		giftMessage: "ঈদ মোবারক! <script>alert(1)</script>",
		items: [{ productNameBn: "আম", quantity: 2 }],
	};

	const tg = buildTelegramOrderMessage(sampleOrder);
	assert.match(tg, /গিফট অর্ডার/);
	assert.match(tg, /Recipient Karim/);
	assert.match(tg, /গিফট র‍্যাপ: 50/);
	assert.ok(!tg.includes("<script>"), "Telegram message must escape HTML");

	const wa = buildTextMessageBody(sampleOrder);
	assert.match(wa, /গিফট প্রাপক: Recipient Karim/);
	assert.match(wa, /গিফট র‍্যাপ: ৳50/);
	console.log("   Telegram & WhatsApp gift alert formatting passed.");
}

function testGiftValidation() {
	console.log("3. Testing Gift order Zod validation...");

	// isGift=true without recipient fields => fail
	const missingRecipient = OrderValidation.CreateOrderZodSchema.safeParse({
		customerName: "রহিম",
		phone: "01712345678",
		address: "মিরপুর ১০, ঢাকা",
		districtId: 1,
		thanaId: 1,
		paymentMethod: "COD",
		isGift: true,
		items: [{ productId: "11111111-1111-4111-8111-111111111111", quantity: 1 }],
	});
	assert.equal(missingRecipient.success, false);

	// Valid gift order with +880 recipient phone normalization
	const validGift = OrderValidation.CreateOrderZodSchema.safeParse({
		customerName: "রহিম",
		phone: "01712345678",
		address: "মিরপুর ১০, ঢাকা",
		districtId: 1,
		thanaId: 1,
		paymentMethod: "COD",
		isGift: true,
		giftWrapSelected: true,
		giftHidePrices: true,
		giftMessage: "জন্মদিনের শুভেচ্ছা!",
		giftRecipientName: "করিম",
		giftRecipientPhone: "+8801812345678",
		giftRecipientAddress: "আগ্রাবাদ, চট্টগ্রাম",
		giftRecipientDistrictId: 2,
		giftRecipientThanaId: 20,
		items: [{ productId: "11111111-1111-4111-8111-111111111111", quantity: 1 }],
	});
	assert.equal(validGift.success, true);
	if (validGift.success) {
		assert.equal(validGift.data.giftRecipientPhone, "01812345678");
	}

	const settingParsed = SettingValidation.UpdateSiteSettingZodSchema.safeParse({
		giftWrapEnabled: true,
		giftWrapFee: 75,
		giftWrapLabelBn: "প্রিমিয়াম গিফট বক্স",
		giftWrapLabelEn: "Premium Gift Box",
	});
	assert.equal(settingParsed.success, true);
	console.log("   Gift Zod validation passed.");
}

async function testFeatureFlagAndGate() {
	console.log("4. Testing giftOption feature flag registration & gate...");
	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as AddressInfo).port;
	const baseUrl = `http://127.0.0.1:${port}`;

	try {
		const siteConfig = await BrandServices.getPublishedSiteConfig();
		assert.equal(typeof siteConfig.features.giftOption, "boolean");

		if (!siteConfig.features.giftOption) {
			const res = await fetch(`${baseUrl}/api/v1/orders`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					customerName: "রহিম",
					phone: "01712345678",
					address: "মিরপুর ১০, ঢাকা",
					districtId: 1,
					thanaId: 1,
					paymentMethod: "COD",
					isGift: true,
					giftRecipientName: "করিম",
					giftRecipientPhone: "01812345678",
					giftRecipientAddress: "আগ্রাবাদ, চট্টগ্রাম",
					giftRecipientDistrictId: 2,
					giftRecipientThanaId: 20,
					items: [
						{ productId: "11111111-1111-4111-8111-111111111111", quantity: 1 },
					],
				}),
			});
			const body = (await res.json().catch(() => null)) as Record<
				string,
				unknown
			> | null;
			assert.equal(res.status, 403);
			assert.equal(body?.errorCode, "FEATURE_DISABLED");
		}
		console.log("   giftOption feature gate checks passed.");
	} finally {
		server.closeAllConnections?.();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
}

async function main() {
	testSteadfastGiftRouting();
	testGiftNotifications();
	testGiftValidation();
	await testFeatureFlagAndGate();
	console.log("\nALL GIFT ORDER TESTS PASSED.");
}

main()
	.catch((err) => {
		console.error("Test failed:", err);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
