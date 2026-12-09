import assert from "node:assert/strict";
import http from "node:http";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import { buildTelegramOrderMessage } from "../app/module/notification/telegram.service";
import { buildTextMessageBody } from "../app/module/notification/whatsapp.service";
import { computeOrderPricing } from "../app/module/order/order.pricing";
import { jwtUtils } from "../app/utils/jwt";
import {
	AbandonedCartStatus,
	AvailabilityStatus,
	DiscountType,
	OrderSource,
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
	Role,
} from "../generated/prisma/enums";

async function runNotificationBuilderTests() {
	const sampleOrder = {
		id: "ord-manual-test",
		orderNumber: "MB-2026-999999",
		customerName: "রহিম উদ্দিন",
		phone: "01711223344",
		districtName: "ঢাকা",
		thanaName: "ধানমন্ডি",
		subtotal: 1000,
		discount: 0,
		deliveryCharge: 80,
		grandTotal: 1080,
		paymentMethod: "COD" as const,
		orderSource: "FACEBOOK" as const,
		items: [
			{
				productNameBn: "খেজুরের পাটালি গুড়",
				variantName: "১ কেজি",
				quantity: 2,
				freeQuantity: 0,
			},
		],
	};

	const waBody = buildTextMessageBody(sampleOrder);
	assert.ok(
		waBody.includes("ম্যানুয়াল অর্ডার (Facebook Messenger)"),
		"WhatsApp text alert must mark manual order source",
	);

	const tgBody = buildTelegramOrderMessage(sampleOrder);
	assert.ok(
		tgBody.includes("ম্যানুয়াল অর্ডার এসেছে (Facebook)"),
		"Telegram alert must mark manual order source",
	);

	console.log("✔ Manual order notification builder tests passed");
}

async function runIntegrationTests() {
	const suffix = Date.now().toString().slice(-6);
	const [category, district, thana, admin] = await Promise.all([
		prisma.category.findFirst({ orderBy: { sortOrder: "asc" } }),
		prisma.district.findFirst({ orderBy: { id: "asc" } }),
		prisma.thana.findFirst({ orderBy: { id: "asc" } }),
		prisma.user.findFirst({ where: { role: Role.ADMIN } }),
	]);
	assert.ok(category && district && thana, "Seed data required");
	const matchedThana =
		(await prisma.thana.findFirst({ where: { districtId: district.id } })) ??
		thana;

	const createdProductIds: string[] = [];
	const createdCouponIds: string[] = [];
	const createdOrderIds: string[] = [];
	const createdCartTokens: string[] = [];
	const testPhone = `017${suffix.padStart(8, "9").slice(0, 8)}`;

	const prevCounter = await prisma.orderCounter.findUnique({
		where: { year: new Date().getFullYear() },
	});

	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as { port: number }).port;
	const baseApi = `http://127.0.0.1:${port}/api/v1`;

	const adminJwt = jwtUtils.createToken(
		{
			userId: admin?.id || "00000000-0000-4000-8000-000000000001",
			email: admin?.email || "admin@mishtibag.com",
			name: admin?.name || "Manual Test Admin",
			role: Role.ADMIN,
		},
		config.jwt_access_secret,
		"15m",
	);

	try {
		// 1. Seed isolated products + variants + Buy 2 Get 1 offer + coupon + abandoned cart
		const availableProd = await prisma.product.create({
			data: {
				nameBn: `টেস্ট আম ${suffix}`,
				nameEn: `Test Mango ${suffix}`,
				slug: `test-manual-mango-${suffix}`,
				basePrice: 400,
				stock: 15,
				effectivePrice: 400,
				categoryId: category.id,
				availabilityStatus: AvailabilityStatus.AVAILABLE,
				variants: {
					create: {
						nameBn: "১ কেজি",
						price: 400,
						stock: 15,
					},
				},
				offers: {
					create: {
						title: "২ কেজিতে ১ কেজি ফ্রি",
						buyQuantity: 2,
						freeQuantity: 1,
						isActive: true,
					},
				},
			},
			include: { variants: true, offers: true },
		});
		createdProductIds.push(availableProd.id);
		const variantId = availableProd.variants[0]?.id ?? null;

		const comingSoonProd = await prisma.product.create({
			data: {
				nameBn: `আসছে পণ্য ${suffix}`,
				nameEn: `Coming Soon ${suffix}`,
				slug: `test-coming-soon-${suffix}`,
				basePrice: 500,
				stock: 0,
				effectivePrice: 500,
				categoryId: category.id,
				availabilityStatus: AvailabilityStatus.COMING_SOON,
			},
		});
		createdProductIds.push(comingSoonProd.id);

		const preOrderProd = await prisma.product.create({
			data: {
				nameBn: `প্রি-অর্ডার টেস্ট ${suffix}`,
				nameEn: `PreOrder Test ${suffix}`,
				slug: `test-preorder-${suffix}`,
				basePrice: 600,
				stock: 0,
				effectivePrice: 600,
				categoryId: category.id,
				availabilityStatus: AvailabilityStatus.PRE_ORDER,
				preOrderLimit: 5,
				preOrderRemaining: 5,
			},
		});
		createdProductIds.push(preOrderProd.id);

		const couponCode = `MAN${suffix}`;
		const coupon = await prisma.coupon.create({
			data: {
				code: couponCode,
				discountType: DiscountType.FIXED,
				discountValue: 100,
				minOrderAmount: 500,
				usageLimit: 1,
				usedCount: 0,
				isActive: true,
			},
		});
		createdCouponIds.push(coupon.id);

		const cartToken = `manual-test-cart-${suffix}`;
		createdCartTokens.push(cartToken);
		await prisma.abandonedCart.create({
			data: {
				clientToken: cartToken,
				phone: testPhone,
				name: "অসম্পূর্ণ ক্রেতা",
				subtotal: 800,
				items: [],
				status: AbandonedCartStatus.ACTIVE,
				lastActivityAt: new Date(Date.now() - 40 * 60 * 1000),
			},
		});

		// 2. Unit checks on shared computeOrderPricing
		const computed = await computeOrderPricing({
			districtId: district.id,
			thanaId: matchedThana.id,
			couponCode,
			deliveryChargeOverride: 55,
			items: [{ productId: availableProd.id, variantId, quantity: 2 }],
		});
		assert.equal(computed.subtotal, 800);
		assert.equal(computed.items[0]?.freeQuantity, 1);
		assert.equal(computed.discount, 100);
		assert.equal(computed.deliveryCharge, 55);
		assert.equal(computed.deliveryChargeOverridden, true);
		assert.equal(computed.grandTotal, 755);

		await assert.rejects(
			() =>
				computeOrderPricing({
					districtId: district.id,
					thanaId: matchedThana.id,
					items: [{ productId: comingSoonProd.id, quantity: 1 }],
				}),
			(err: unknown) =>
				err instanceof Error &&
				(err as { errorCode?: string }).errorCode === "PRODUCT_COMING_SOON",
		);

		await assert.rejects(
			() =>
				computeOrderPricing({
					districtId: district.id,
					thanaId: matchedThana.id,
					items: [
						{ productId: availableProd.id, variantId, quantity: 1 },
						{ productId: preOrderProd.id, quantity: 1 },
					],
				}),
			(err: unknown) =>
				err instanceof Error &&
				(err as { errorCode?: string }).errorCode === "MIXED_PREORDER_CART",
		);
		console.log("✔ Shared computeOrderPricing tests passed");

		// 3. HTTP Auth + Preview + Manual Create + Lookup + Filter checks
		const unauthRes = await fetch(`${baseApi}/admin/orders/manual`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({}),
		});
		assert.equal(unauthRes.status, 401);

		// Lookup unknown phone -> found: false
		const lookupBefore = await fetch(
			`${baseApi}/admin/customers/lookup?phone=${testPhone}`,
			{ headers: { Authorization: `Bearer ${adminJwt}` } },
		);
		assert.equal(lookupBefore.status, 200);
		const lookupBeforeJson = (await lookupBefore.json()) as {
			data: { found: boolean };
		};
		assert.equal(lookupBeforeJson.data.found, false);

		// Missing override reason rejected 400
		const badOverrideRes = await fetch(`${baseApi}/admin/orders/manual`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${adminJwt}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				customerName: "টেস্ট ক্রেতা",
				phone: testPhone,
				address: "বাসা ৫, ধানমন্ডি, ঢাকা",
				districtId: district.id,
				thanaId: matchedThana.id,
				paymentMethod: PaymentMethod.COD,
				orderSource: OrderSource.WHATSAPP,
				deliveryChargeOverride: 40,
				items: [{ productId: availableProd.id, variantId, quantity: 2 }],
			}),
		});
		assert.equal(badOverrideRes.status, 400);

		// Preview matches Create totals identically
		const previewRes = await fetch(`${baseApi}/admin/orders/manual/preview`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${adminJwt}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				districtId: district.id,
				thanaId: matchedThana.id,
				couponCode,
				deliveryChargeOverride: 55,
				items: [{ productId: availableProd.id, variantId, quantity: 2 }],
			}),
		});
		assert.equal(previewRes.status, 200);
		const previewJson = (await previewRes.json()) as {
			data: {
				subtotal: number;
				discount: number;
				grandTotal: number;
				items: Array<{ freeQuantity: number }>;
			};
		};
		assert.equal(previewJson.data.subtotal, 800);
		assert.equal(previewJson.data.discount, 100);
		assert.equal(previewJson.data.grandTotal, 755);
		assert.equal(previewJson.data.items[0]?.freeQuantity, 1);

		const createRes = await fetch(`${baseApi}/admin/orders/manual`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${adminJwt}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				customerName: "টেস্ট ক্রেতা",
				phone: `+88${testPhone}`,
				address: "বাসা ৫, রোড ৯, ধানমন্ডি",
				districtId: district.id,
				thanaId: matchedThana.id,
				couponCode,
				paymentMethod: PaymentMethod.COD,
				paymentStatus: PaymentStatus.UNPAID,
				orderSource: OrderSource.WHATSAPP,
				adminNote: "WhatsApp থেকে নিশ্চিত করা হয়েছে",
				deliveryChargeOverride: 55,
				deliveryOverrideReason: "নিয়মিত ক্রেতা ডিসকাউন্ট",
				items: [{ productId: availableProd.id, variantId, quantity: 2 }],
			}),
		});
		assert.equal(createRes.status, 201);
		const createdJson = (await createRes.json()) as {
			data: {
				id: string;
				orderNumber: string;
				orderStatus: OrderStatus;
				orderSource: OrderSource;
				adminNote: string;
				grandTotal: number;
			};
		};
		const manualOrderId = createdJson.data.id;
		createdOrderIds.push(manualOrderId);
		assert.equal(createdJson.data.orderStatus, OrderStatus.CONFIRMED);
		assert.equal(createdJson.data.orderSource, OrderSource.WHATSAPP);
		assert.equal(createdJson.data.grandTotal, 755);
		assert.equal(createdJson.data.adminNote, "WhatsApp থেকে নিশ্চিত করা হয়েছে");

		// Stock decreased by quantity (2) + free (1) = 3 -> 15 - 3 = 12
		const updatedVar = await prisma.productVariant.findUniqueOrThrow({
			where: { id: variantId as string },
		});
		assert.equal(updatedVar.stock, 12);

		// Coupon usedCount incremented to 1 -> next use rejected
		const couponAfter = await prisma.coupon.findUniqueOrThrow({
			where: { id: coupon.id },
		});
		assert.equal(couponAfter.usedCount, 1);

		// Matching abandoned cart marked RECOVERED
		const cartAfter = await prisma.abandonedCart.findUniqueOrThrow({
			where: { clientToken: cartToken },
		});
		assert.equal(cartAfter.status, AbandonedCartStatus.RECOVERED);
		assert.equal(cartAfter.recoveredOrderId, manualOrderId);

		// No Meta CAPI Purchase log created for manual order
		const metaLogsCount = await prisma.trackingLog.count({
			where: { orderId: manualOrderId },
		});
		assert.equal(metaLogsCount, 0);

		// Lookup known phone -> found: true + matches address
		const lookupAfter = await fetch(
			`${baseApi}/admin/customers/lookup?phone=${testPhone}`,
			{ headers: { Authorization: `Bearer ${adminJwt}` } },
		);
		assert.equal(lookupAfter.status, 200);
		const lookupAfterJson = (await lookupAfter.json()) as {
			data: {
				found: boolean;
				customerName: string;
				districtId: number;
				thanaId: number;
			};
		};
		assert.equal(lookupAfterJson.data.found, true);
		assert.equal(lookupAfterJson.data.customerName, "টেস্ট ক্রেতা");
		assert.equal(lookupAfterJson.data.districtId, district.id);
		assert.equal(lookupAfterJson.data.thanaId, matchedThana.id);

		// Admin orders filter by orderSource=WHATSAPP returns our manual order
		const listRes = await fetch(
			`${baseApi}/orders/admin/all?orderSource=WHATSAPP&search=${createdJson.data.orderNumber}`,
			{ headers: { Authorization: `Bearer ${adminJwt}` } },
		);
		assert.equal(listRes.status, 200);
		const listJson = (await listRes.json()) as {
			data: Array<{ id: string; orderSource: OrderSource }>;
		};
		assert.ok(listJson.data.some((o) => o.id === manualOrderId));

		// Pre-order manual order with optional bKash PAID decrements preOrderRemaining
		const preOrderRes = await fetch(`${baseApi}/admin/orders/manual`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${adminJwt}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				customerName: "প্রি-অর্ডার ক্রেতা",
				phone: testPhone,
				address: "রোড ৩, উত্তরা",
				districtId: district.id,
				thanaId: matchedThana.id,
				paymentMethod: PaymentMethod.BKASH,
				paymentStatus: PaymentStatus.PAID,
				orderSource: OrderSource.PHONE,
				orderStatus: OrderStatus.PENDING,
				items: [{ productId: preOrderProd.id, quantity: 2 }],
			}),
		});
		assert.equal(preOrderRes.status, 201);
		const preOrderJson = (await preOrderRes.json()) as {
			data: {
				id: string;
				isPreOrder: boolean;
				orderStatus: OrderStatus;
				paymentStatus: PaymentStatus;
			};
		};
		createdOrderIds.push(preOrderJson.data.id);
		assert.equal(preOrderJson.data.isPreOrder, true);
		assert.equal(preOrderJson.data.orderStatus, OrderStatus.PENDING);
		assert.equal(preOrderJson.data.paymentStatus, PaymentStatus.PAID);

		const preAfter = await prisma.product.findUniqueOrThrow({
			where: { id: preOrderProd.id },
		});
		assert.equal(preAfter.preOrderRemaining, 3);

		console.log("✔ Manual order integration & HTTP tests passed");
	} finally {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));

		if (createdOrderIds.length > 0) {
			await prisma.notificationLog
				.deleteMany({ where: { orderId: { in: createdOrderIds } } })
				.catch(() => {});
			await prisma.order
				.deleteMany({ where: { id: { in: createdOrderIds } } })
				.catch(() => {});
		}
		if (createdCartTokens.length > 0) {
			await prisma.abandonedCart
				.deleteMany({ where: { clientToken: { in: createdCartTokens } } })
				.catch(() => {});
		}
		if (createdCouponIds.length > 0) {
			await prisma.coupon
				.deleteMany({ where: { id: { in: createdCouponIds } } })
				.catch(() => {});
		}
		if (createdProductIds.length > 0) {
			await prisma.product
				.deleteMany({ where: { id: { in: createdProductIds } } })
				.catch(() => {});
		}
		if (prevCounter) {
			await prisma.orderCounter
				.update({
					where: { year: prevCounter.year },
					data: { lastNumber: prevCounter.lastNumber },
				})
				.catch(() => {});
		}
	}
}

async function main() {
	await runNotificationBuilderTests();
	await runIntegrationTests();
	console.log("✅ All manual order verification tests passed!");
}

main()
	.catch((err) => {
		console.error("Test suite failed:", err);
		process.exit(1);
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
