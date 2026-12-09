import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import { buildTelegramOrderMessage } from "../app/module/notification/telegram.service";
import { buildTextMessageBody } from "../app/module/notification/whatsapp.service";
import { jwtUtils } from "../app/utils/jwt";

async function run() {
	const createdProductIds: string[] = [];
	const createdOrderIds: string[] = [];

	const admin = await prisma.user.findFirst({
		where: { role: "ADMIN" },
		select: { id: true, email: true, name: true, role: true },
	});
	assert.ok(admin, "At least one admin must exist in local DB");
	const category = await prisma.category.findFirst({
		where: { isActive: true },
		select: { id: true, slug: true },
	});
	assert.ok(category, "At least one active category must exist in local DB");
	const district = await prisma.district.findFirst({
		include: { thanas: { take: 1 } },
	});
	assert.ok(
		district && district.thanas.length > 0,
		"District & Thana required",
	);
	const thana = district.thanas[0];

	const adminToken = jwtUtils.createToken(
		{
			userId: admin.id,
			email: admin.email,
			name: admin.name,
			role: admin.role,
		},
		config.jwt_access_secret,
		"15m",
	);

	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as AddressInfo).port;
	const baseUrl = `http://127.0.0.1:${port}/api/v1`;

	const apiFetch = async (
		path: string,
		init?: RequestInit & { token?: string },
	) => {
		const headers = new Headers(init?.headers);
		if (init?.token) {
			headers.set("Authorization", `Bearer ${init.token}`);
		}
		if (
			init?.body &&
			typeof init.body === "string" &&
			!headers.has("Content-Type")
		) {
			headers.set("Content-Type", "application/json");
		}
		const res = await fetch(`${baseUrl}${path}`, {
			...init,
			headers,
		});
		const json = (await res.json().catch(() => null)) as Record<
			string,
			unknown
		> | null;
		return { status: res.status, headers: res.headers, json };
	};

	const createJsonProduct = async (payload: Record<string, unknown>) => {
		const fd = new FormData();
		fd.append("data", JSON.stringify(payload));
		return apiFetch("/products", {
			method: "POST",
			token: adminToken,
			body: fd,
		});
	};

	const patchJsonProduct = async (
		id: string,
		payload: Record<string, unknown>,
	) => {
		const fd = new FormData();
		fd.append("data", JSON.stringify(payload));
		return apiFetch(`/products/${id}`, {
			method: "PATCH",
			token: adminToken,
			body: fd,
		});
	};

	try {
		console.log("1. Testing WhatsApp & Telegram alert builders...");
		const baseOrderSample = {
			id: "ord-1",
			orderNumber: "MB-2026-999001",
			customerName: "করিম",
			phone: "01711111111",
			districtName: "রাজশাহী",
			thanaName: "পবা",
			subtotal: 500,
			discount: 0,
			deliveryCharge: 80,
			grandTotal: 580,
			paymentMethod: "COD" as const,
			payment: null,
			items: [
				{
					productNameBn: "হিমসাগর আম",
					variantName: "১ কেজি",
					quantity: 1,
					freeQuantity: 0,
					lineTotal: 500,
				},
			],
		};

		const regularWa = buildTextMessageBody(baseOrderSample);
		const regularTg = buildTelegramOrderMessage(baseOrderSample);
		assert.equal(regularWa.includes("প্রি-অর্ডার"), false);
		assert.equal(regularTg.includes("প্রি-অর্ডার"), false);

		const preOrderSample = {
			...baseOrderSample,
			isPreOrder: true,
			expectedDeliveryFrom: "2026-06-10T00:00:00.000Z",
			expectedDeliveryTo: "2026-06-15T00:00:00.000Z",
		};
		const preWa = buildTextMessageBody(preOrderSample);
		const preTg = buildTelegramOrderMessage(preOrderSample);
		assert.ok(preWa.includes("প্রি-অর্ডার"));
		assert.ok(preWa.includes("আনুমানিক ডেলিভারি"));
		assert.ok(preTg.includes("প্রি-অর্ডার"));
		assert.ok(preTg.includes("আনুমানিক ডেলিভারি"));

		console.log("2. Testing admin auth guard & product validation...");
		const unauthProd = await apiFetch("/products/admin/all");
		assert.ok(unauthProd.status === 401 || unauthProd.status === 403);
		const unauthOrders = await apiFetch("/orders/admin/all");
		assert.ok(unauthOrders.status === 401 || unauthOrders.status === 403);

		const badDateRes = await createJsonProduct({
			nameBn: "টেস্ট তারিখ ভুল",
			nameEn: "Test Bad Dates",
			categoryId: category.id,
			basePrice: 300,
			availabilityStatus: "PRE_ORDER",
			expectedDeliveryFrom: "2026-06-20",
			expectedDeliveryTo: "2026-06-10",
		});
		assert.equal(badDateRes.status, 400);

		const badLimitRes = await createJsonProduct({
			nameBn: "টেস্ট সীমা ভুল",
			nameEn: "Test Bad Limit",
			categoryId: category.id,
			basePrice: 300,
			availabilityStatus: "PRE_ORDER",
			preOrderLimit: -5,
		});
		assert.equal(badLimitRes.status, 400);

		console.log(
			"3. Creating AVAILABLE, PRE_ORDER, expired PRE_ORDER, COMING_SOON & OUT_OF_SEASON products...",
		);
		const suffix = Date.now();
		const availRes = await createJsonProduct({
			nameBn: "সাধারণ টেস্ট পণ্য",
			nameEn: "Regular Test Product",
			slug: `test-regular-${suffix}`,
			categoryId: category.id,
			basePrice: 400,
			stock: 20,
			availabilityStatus: "AVAILABLE",
			isActive: true,
		});
		assert.equal(availRes.status, 201);
		const availProd = availRes.json?.data as Record<string, unknown>;
		createdProductIds.push(String(availProd.id));

		const preRes = await createJsonProduct({
			nameBn: "মৌসুমি হিমসাগর টেস্ট",
			nameEn: "Seasonal Himsagar Test",
			slug: `test-preorder-${suffix}`,
			categoryId: category.id,
			basePrice: 500,
			stock: 0,
			availabilityStatus: "PRE_ORDER",
			expectedDeliveryFrom: "2026-06-10T06:00:00+06:00",
			expectedDeliveryTo: "2026-06-15T23:59:59+06:00",
			preOrderLimit: 2,
			preOrderNote: "প্রথম বাগানের আম",
			preOrderNoteEn: "First orchard batch",
			isActive: true,
		});
		assert.equal(preRes.status, 201);
		const preProd = preRes.json?.data as Record<string, unknown>;
		createdProductIds.push(String(preProd.id));
		assert.equal(preProd.preOrderRemaining, 2);

		// Partial PATCH must NOT wipe pre-order fields
		const patchKeepRes = await patchJsonProduct(String(preProd.id), {
			nameBn: "মৌসুমি হিমসাগর টেস্ট আপডেট",
		});
		assert.equal(patchKeepRes.status, 200);
		const patchedPre = patchKeepRes.json?.data as Record<string, unknown>;
		assert.equal(patchedPre.preOrderLimit, 2);
		assert.equal(patchedPre.preOrderNote, "প্রথম বাগানের আম");
		assert.ok(patchedPre.expectedDeliveryFrom);

		const expiredPreRes = await createJsonProduct({
			nameBn: "মেয়াদোত্তীর্ণ প্রি-অর্ডার",
			nameEn: "Expired Preorder Test",
			slug: `test-expired-preorder-${suffix}`,
			categoryId: category.id,
			basePrice: 450,
			availabilityStatus: "PRE_ORDER",
			seasonEndsAt: "2020-01-01T00:00:00Z",
			isActive: true,
		});
		assert.equal(expiredPreRes.status, 201);
		const expiredPre = expiredPreRes.json?.data as Record<string, unknown>;
		createdProductIds.push(String(expiredPre.id));

		const comingSoonRes = await createJsonProduct({
			nameBn: "শীঘ্রই আসছে টেস্ট",
			nameEn: "Coming Soon Test",
			slug: `test-coming-soon-${suffix}`,
			categoryId: category.id,
			basePrice: 350,
			availabilityStatus: "COMING_SOON",
			isActive: true,
		});
		assert.equal(comingSoonRes.status, 201);
		const comingSoon = comingSoonRes.json?.data as Record<string, unknown>;
		createdProductIds.push(String(comingSoon.id));

		console.log("4. Verifying public DTOs & availability filtering...");
		const pubExpired = await apiFetch(`/products/${expiredPre.slug}`);
		assert.equal(pubExpired.status, 200);
		const pubExpiredData = (
			pubExpired.json?.data as { product?: Record<string, unknown> } | undefined
		)?.product;
		assert.ok(pubExpiredData);
		assert.equal(pubExpiredData.availabilityStatus, "OUT_OF_SEASON");
		assert.equal(pubExpiredData.canOrder, false);

		const pubPre = await apiFetch(`/products/${preProd.slug}`);
		assert.equal(pubPre.status, 200);
		const pubPreData = (
			pubPre.json?.data as { product?: Record<string, unknown> } | undefined
		)?.product;
		assert.ok(pubPreData);
		assert.equal(pubPreData.availabilityStatus, "PRE_ORDER");
		assert.equal(pubPreData.canOrder, true);
		assert.equal(pubPreData.hasPreOrderLimit, true);
		assert.equal(pubPreData.preOrderFewLeft, true);
		assert.equal("preOrderLimit" in pubPreData, false);
		assert.equal("preOrderRemaining" in pubPreData, false);

		const listPre = await apiFetch("/products?availability=preorder&limit=50");
		assert.equal(listPre.status, 200);
		const listPreItems = (listPre.json?.data as Array<{ id: string }>) || [];
		assert.ok(listPreItems.some((item) => item.id === preProd.id));
		assert.equal(
			listPreItems.some((item) => item.id === expiredPre.id),
			false,
			"Expired PRE_ORDER must not appear in ?availability=preorder",
		);

		console.log(
			"5. Testing order creation, rejections, mixed-cart, concurrency & cancel restoration...",
		);
		const baseCheckoutPayload = {
			customerName: "টেস্ট ক্রেতা",
			phone: "01712345678",
			address: "টেস্ট বাসা ১০",
			districtId: district.id,
			thanaId: thana.id,
			paymentMethod: "COD",
		};

		// Reject COMING_SOON
		const csOrder = await apiFetch("/orders", {
			method: "POST",
			body: JSON.stringify({
				...baseCheckoutPayload,
				items: [{ productId: comingSoon.id, quantity: 1 }],
			}),
		});
		assert.equal(csOrder.status, 400);
		assert.equal(csOrder.json?.errorCode, "PRODUCT_COMING_SOON");

		// Reject expired-season (OUT_OF_SEASON)
		const expiredOrder = await apiFetch("/orders", {
			method: "POST",
			body: JSON.stringify({
				...baseCheckoutPayload,
				items: [{ productId: expiredPre.id, quantity: 1 }],
			}),
		});
		assert.equal(expiredOrder.status, 400);
		assert.equal(expiredOrder.json?.errorCode, "PRODUCT_OUT_OF_SEASON");

		// Reject mixed cart
		const mixedOrder = await apiFetch("/orders", {
			method: "POST",
			body: JSON.stringify({
				...baseCheckoutPayload,
				items: [
					{ productId: availProd.id, quantity: 1 },
					{ productId: preProd.id, quantity: 1 },
				],
			}),
		});
		assert.equal(mixedOrder.status, 400);
		assert.equal(mixedOrder.json?.errorCode, "MIXED_PREORDER_CART");

		// Regular AVAILABLE order unchanged
		const regOrderRes = await apiFetch("/orders", {
			method: "POST",
			body: JSON.stringify({
				...baseCheckoutPayload,
				items: [{ productId: availProd.id, quantity: 1 }],
			}),
		});
		assert.equal(regOrderRes.status, 201);
		const regOrder = regOrderRes.json?.data as Record<string, unknown>;
		createdOrderIds.push(String(regOrder.id));
		assert.equal(regOrder.isPreOrder, false);

		// First PRE_ORDER succeeds + ignores tampered unitPrice
		const firstPreOrderRes = await apiFetch("/orders", {
			method: "POST",
			body: JSON.stringify({
				...baseCheckoutPayload,
				items: [{ productId: preProd.id, quantity: 1, unitPrice: 1 }],
			}),
		});
		assert.equal(firstPreOrderRes.status, 201);
		const firstPreOrder = firstPreOrderRes.json?.data as Record<
			string,
			unknown
		>;
		createdOrderIds.push(String(firstPreOrder.id));
		assert.equal(firstPreOrder.isPreOrder, true);
		assert.equal(firstPreOrder.subtotal, 500, "Server must enforce DB price");
		assert.ok(firstPreOrder.expectedDeliveryFrom);

		// Concurrent pre-order requests competing for last spot (preOrderRemaining == 1)
		const [raceA, raceB] = await Promise.all([
			apiFetch("/orders", {
				method: "POST",
				body: JSON.stringify({
					...baseCheckoutPayload,
					items: [{ productId: preProd.id, quantity: 1 }],
				}),
			}),
			apiFetch("/orders", {
				method: "POST",
				body: JSON.stringify({
					...baseCheckoutPayload,
					items: [{ productId: preProd.id, quantity: 1 }],
				}),
			}),
		]);
		const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
		assert.deepEqual(
			statuses,
			[201, 409],
			`Expected one 201 and one 409 in concurrency race, got ${statuses.join(",")}`,
		);
		const raceWinner = raceA.status === 201 ? raceA : raceB;
		const raceLoser = raceA.status === 409 ? raceA : raceB;
		const winnerData = raceWinner.json?.data as
			| Record<string, unknown>
			| undefined;
		assert.ok(winnerData?.id);
		createdOrderIds.push(String(winnerData.id));
		assert.equal(raceLoser.json?.errorCode, "PREORDER_LIMIT_EXCEEDED");

		const dbAfterRace = await prisma.product.findUnique({
			where: { id: String(preProd.id) },
			select: { preOrderRemaining: true },
		});
		assert.equal(dbAfterRace?.preOrderRemaining, 0);

		// Cancel first pre-order -> preOrderRemaining restored to 1
		const cancelRes = await apiFetch(
			`/orders/admin/${firstPreOrder.id}/status`,
			{
				method: "PATCH",
				token: adminToken,
				body: JSON.stringify({ orderStatus: "CANCELLED" }),
			},
		);
		assert.equal(cancelRes.status, 200);
		const dbAfterCancel = await prisma.product.findUnique({
			where: { id: String(preProd.id) },
			select: { preOrderRemaining: true },
		});
		assert.equal(dbAfterCancel?.preOrderRemaining, 1);

		console.log(
			"6. Verifying admin filters & public tracking pre-order metadata...",
		);
		const adminPreOrders = await apiFetch(
			"/orders/admin/all?isPreOrder=true&page=1",
			{
				token: adminToken,
			},
		);
		assert.equal(adminPreOrders.status, 200);
		const adminPreItems =
			(adminPreOrders.json?.data as Array<Record<string, unknown>>) || [];
		assert.ok(adminPreItems.every((o) => o.isPreOrder === true));
		assert.ok(adminPreItems.some((o) => o.id === firstPreOrder.id));

		const adminPreProds = await apiFetch(
			"/products/admin/all?availability=preorder&page=1",
			{ token: adminToken },
		);
		assert.equal(adminPreProds.status, 200);
		const adminProdItems =
			(adminPreProds.json?.data as Array<{ id: string }>) || [];
		assert.ok(adminProdItems.some((p) => p.id === preProd.id));

		const trackRes = await apiFetch(
			`/orders/track?orderNumber=${encodeURIComponent(String(firstPreOrder.orderNumber))}`,
		);
		assert.equal(trackRes.status, 200);
		const tracked = ((
			trackRes.json?.data as { orders: Array<Record<string, unknown>> }
		)?.orders || [])[0];
		assert.ok(tracked);
		assert.equal(tracked.isPreOrder, true);
		assert.ok(tracked.expectedDeliveryFrom);

		// Clearing optional fields via PATCH
		const clearPatch = await patchJsonProduct(String(preProd.id), {
			preOrderNote: "",
			preOrderNoteEn: null,
		});
		assert.equal(clearPatch.status, 200);
		const cleared = clearPatch.json?.data as Record<string, unknown>;
		assert.equal(cleared.preOrderNote, null);
		assert.equal(cleared.preOrderNoteEn, null);

		console.log("ALL PRE-ORDER BACKEND TESTS PASSED!");
	} finally {
		if (createdOrderIds.length > 0) {
			await prisma.notificationLog.deleteMany({
				where: { orderId: { in: createdOrderIds } },
			});
			await prisma.orderStatusHistory.deleteMany({
				where: { orderId: { in: createdOrderIds } },
			});
			await prisma.payment.deleteMany({
				where: { orderId: { in: createdOrderIds } },
			});
			await prisma.orderItem.deleteMany({
				where: { orderId: { in: createdOrderIds } },
			});
			await prisma.order.deleteMany({
				where: { id: { in: createdOrderIds } },
			});
		}
		if (createdProductIds.length > 0) {
			await prisma.product.deleteMany({
				where: { id: { in: createdProductIds } },
			});
		}
		server.close();
		await prisma.$disconnect();
	}
}

run().catch((err) => {
	console.error("Test failed:", err);
	process.exit(1);
});
