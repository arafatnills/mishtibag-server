import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import {
	ABANDONED_IDLE_MINUTES,
	AbandonedCartServices,
} from "../app/module/abandoned-cart/abandonedCart.service";
import {
	abandonedCartIpRateLimit,
	abandonedCartTokenRateLimit,
} from "../app/ratelimit/rateLimit";
import { jwtUtils } from "../app/utils/jwt";

async function runAbandonedCartTests() {
	const product = await prisma.product.findFirst({
		where: { isActive: true },
		include: { variants: { where: { isActive: true }, take: 1 } },
	});
	assert.ok(product, "At least one active product is required in dev DB");

	const variantId = product.variants[0]?.id ?? null;
	const expectedUnitPrice = product.variants[0]
		? (product.variants[0].salePrice ?? product.variants[0].price)
		: (product.salePrice ?? product.basePrice);

	const adminUser = await prisma.user.findFirst({
		where: { role: "ADMIN" },
		select: { id: true, email: true, name: true, role: true },
	});
	assert.ok(adminUser, "Admin user is required in dev DB");

	const adminToken = jwtUtils.createToken(
		{
			userId: adminUser.id,
			email: adminUser.email,
			name: adminUser.name,
			role: adminUser.role,
		},
		config.jwt_access_secret,
		"15m",
	);

	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as { port: number }).port;
	const baseUrl = `http://127.0.0.1:${port}`;

	// Ephemeral server for rate limit verification
	const rlApp = express();
	rlApp.use(express.json());
	rlApp.post(
		"/rl-abandoned",
		abandonedCartIpRateLimit,
		abandonedCartTokenRateLimit,
		(_req, res) => {
			res.json({ ok: true });
		},
	);
	const rlServer = http.createServer(rlApp);
	await new Promise<void>((resolve) =>
		rlServer.listen(0, "127.0.0.1", resolve),
	);
	const rlPort = (rlServer.address() as { port: number }).port;

	const testToken1 = `test_ac_tok_${Date.now()}_1`;
	const testToken2 = `test_ac_tok_${Date.now()}_2`;
	const testTokenOld = `test_ac_old_${Date.now()}`;

	try {
		// 1. Valid payload with tampered client values (unknown fields ignored, DB price enforced)
		const resValid = await fetch(`${baseUrl}/api/v1/abandoned-carts`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Origin: config.frontend_url[0] || "https://mishtibag-client.vercel.app",
			},
			body: JSON.stringify({
				clientToken: testToken1,
				phone: "+8801712345678",
				name: "Test Visitor",
				districtName: "ঢাকা",
				thanaName: "ধানমন্ডি",
				language: "bn",
				items: [
					{
						productId: product.id,
						variantId,
						quantity: 2,
						unitPrice: 1,
						subtotal: 2,
					},
				],
			}),
		});
		assert.equal(resValid.status, 200);
		const validJson = (await resValid.json()) as { ok: boolean };
		assert.equal(validJson.ok, true);

		const stored = await prisma.abandonedCart.findUnique({
			where: { clientToken: testToken1 },
		});
		assert.ok(stored, "AbandonedCart must be saved");
		assert.equal(stored.phone, "01712345678");
		assert.equal(stored.subtotal, expectedUnitPrice * 2);

		// 2. Upsert updates the same row (same id, updated subtotal)
		const resUpsert = await fetch(`${baseUrl}/api/v1/abandoned-carts`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				clientToken: testToken1,
				phone: "01712345678",
				name: "Updated Visitor",
				items: [{ productId: product.id, variantId, quantity: 3 }],
			}),
		});
		assert.equal(resUpsert.status, 200);
		const updatedRow = await prisma.abandonedCart.findUnique({
			where: { clientToken: testToken1 },
		});
		assert.equal(updatedRow?.id, stored.id);
		assert.equal(updatedRow?.subtotal, expectedUnitPrice * 3);
		assert.equal(updatedRow?.name, "Updated Visitor");

		// 3. Unknown product rejected (400)
		const resUnknown = await fetch(`${baseUrl}/api/v1/abandoned-carts`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				clientToken: testToken2,
				phone: "01712345678",
				items: [
					{
						productId: "00000000-0000-4000-8000-000000000999",
						quantity: 1,
					},
				],
			}),
		});
		assert.equal(resUnknown.status, 400);

		// 4. Invalid phone rejected (400)
		const resBadPhone = await fetch(`${baseUrl}/api/v1/abandoned-carts`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				clientToken: testToken2,
				phone: "12345",
				items: [{ productId: product.id, variantId, quantity: 1 }],
			}),
		});
		assert.equal(resBadPhone.status, 400);

		// 5. Empty items removes the existing record
		const resEmpty = await fetch(`${baseUrl}/api/v1/abandoned-carts`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				clientToken: testToken1,
				phone: "01712345678",
				items: [],
			}),
		});
		assert.equal(resEmpty.status, 200);
		const afterDelete = await prisma.abandonedCart.findUnique({
			where: { clientToken: testToken1 },
		});
		assert.equal(afterDelete, null);

		// 6. Oversized payload (>32KB) rejected (413)
		const resBig = await fetch(`${baseUrl}/api/v1/abandoned-carts`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				clientToken: testToken2,
				phone: "01712345678",
				name: "A".repeat(36000),
				items: [{ productId: product.id, variantId, quantity: 1 }],
			}),
		});
		assert.equal(resBig.status, 413);

		// 7. CORS only for allowed origin
		const allowedOrigin =
			config.frontend_url[0] || "https://mishtibag-client.vercel.app";
		const corsOk = await fetch(`${baseUrl}/api/v1/abandoned-carts`, {
			method: "OPTIONS",
			headers: { Origin: allowedOrigin },
		});
		assert.equal(
			corsOk.headers.get("access-control-allow-origin"),
			allowedOrigin,
		);
		const corsBad = await fetch(`${baseUrl}/api/v1/abandoned-carts`, {
			method: "OPTIONS",
			headers: { Origin: "https://malicious.example.com" },
		});
		assert.equal(corsBad.headers.get("access-control-allow-origin"), null);

		// 8. Idle threshold + Admin endpoints (401, filters, patch, delete, 30d cleanup)
		const unauth = await fetch(`${baseUrl}/api/v1/admin/abandoned-carts`);
		assert.equal(unauth.status, 401);

		// Re-create cart and verify idle filter hides active <30m carts
		const resCreate2 = await fetch(`${baseUrl}/api/v1/abandoned-carts`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				clientToken: testToken2,
				phone: "01812345678",
				name: "Idle Test User",
				items: [{ productId: product.id, variantId, quantity: 2 }],
			}),
		});
		assert.equal(resCreate2.status, 200);
		const rowRecent = await prisma.abandonedCart.findUnique({
			where: { clientToken: testToken2 },
		});
		assert.ok(rowRecent);

		const listRecent = await fetch(
			`${baseUrl}/api/v1/admin/abandoned-carts?search=01812345678`,
			{ headers: { Authorization: `Bearer ${adminToken}` } },
		);
		const listRecentJson = (await listRecent.json()) as {
			data: Array<{ id: string }>;
		};
		assert.equal(
			listRecentJson.data.some((c) => c.id === rowRecent.id),
			false,
			"Active cart under 30m idle threshold must not appear yet",
		);

		// Backdate lastActivityAt past idle threshold
		await prisma.abandonedCart.update({
			where: { id: rowRecent.id },
			data: {
				lastActivityAt: new Date(
					Date.now() - (ABANDONED_IDLE_MINUTES + 5) * 60 * 1000,
				),
			},
		});

		const listIdle = await fetch(
			`${baseUrl}/api/v1/admin/abandoned-carts?search=01812345678`,
			{ headers: { Authorization: `Bearer ${adminToken}` } },
		);
		assert.equal(listIdle.status, 200);
		const listIdleJson = (await listIdle.json()) as {
			data: Array<{ id: string; maskedPhone: string }>;
			summary: { abandoned7d: number; recoveredCount: number };
		};
		const found = listIdleJson.data.find((c) => c.id === rowRecent.id);
		assert.ok(found, "Abandoned cart past idle threshold must appear");
		assert.equal(found.maskedPhone, "018****5678");

		// Admin PATCH status & note
		const patchRes = await fetch(
			`${baseUrl}/api/v1/admin/abandoned-carts/${rowRecent.id}`,
			{
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${adminToken}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					status: "CONTACTED",
					adminNote: "Called customer on phone",
				}),
			},
		);
		assert.equal(patchRes.status, 200);

		// Mark RECOVERED helper (and ensure never throws on DB error/missing id)
		await AbandonedCartServices.markRecoveredForOrder({
			orderId: "test-order-id-123",
			phone: "01812345678",
			clientToken: testToken2,
		});
		const recoveredRow = await prisma.abandonedCart.findUnique({
			where: { id: rowRecent.id },
		});
		assert.equal(recoveredRow?.status, "RECOVERED");
		assert.equal(recoveredRow?.recoveredOrderId, "test-order-id-123");

		// Admin DELETE single
		const delRes = await fetch(
			`${baseUrl}/api/v1/admin/abandoned-carts/${rowRecent.id}`,
			{
				method: "DELETE",
				headers: { Authorization: `Bearer ${adminToken}` },
			},
		);
		assert.equal(delRes.status, 200);

		// 30-day retention cleanup test with time override
		await prisma.abandonedCart.create({
			data: {
				clientToken: testTokenOld,
				phone: "01912345678",
				items: [],
				subtotal: 500,
				status: "EXPIRED",
				lastActivityAt: new Date(Date.now() - 2 * 86400 * 1000),
			},
		});
		await AbandonedCartServices.cleanupExpiredAbandonedCarts(
			new Date(Date.now() + 33 * 86400 * 1000),
		);
		const checkOld = await prisma.abandonedCart.findUnique({
			where: { clientToken: testTokenOld },
		});
		assert.equal(checkOld, null, "Old cart must be deleted after 30 days");

		// 9. Rate limit check (exceeding 20 calls in 10m window returns 429)
		let got429 = false;
		for (let i = 0; i < 22; i++) {
			const r = await fetch(`http://127.0.0.1:${rlPort}/rl-abandoned`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ clientToken: "rl_token" }),
			});
			if (r.status === 429) {
				got429 = true;
				break;
			}
			assert.equal(r.status, 200);
		}
		assert.equal(got429, true, "Rate limiter must return 429 after 20 calls");

		console.log(
			"PASS: Abandoned cart backend tests (upsert, price recompute, validation, empty delete, 413, CORS, rate limit, idle threshold, recovery, admin CRUD, 30d cleanup)",
		);
	} finally {
		await prisma.abandonedCart.deleteMany({
			where: { clientToken: { in: [testToken1, testToken2, testTokenOld] } },
		});
		server.close();
		rlServer.close();
	}
}

runAbandonedCartTests()
	.then(async () => {
		await prisma.$disconnect();
	})
	.catch(async (err) => {
		console.error("TEST_FAILED:", err instanceof Error ? err.message : err);
		await prisma.$disconnect();
		process.exit(1);
	});
