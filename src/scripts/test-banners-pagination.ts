import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import { jwtUtils } from "../app/utils/jwt";

async function run() {
	const createdBannerIds: string[] = [];
	const initialSetting = await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
	});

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

	try {
		console.log("1. Testing public endpoints & pagination edge cases...");

		// Health
		const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
		assert.equal(healthRes.status, 200);

		// Public GET /banners
		const pubBanners = await apiFetch("/banners");
		assert.equal(pubBanners.status, 200);
		assert.ok(pubBanners.json?.success === true);
		const pubData = pubBanners.json?.data as {
			banners: Array<Record<string, unknown>>;
			autoplay: { enabled: boolean; seconds: number };
		};
		assert.ok(Array.isArray(pubData.banners));
		assert.equal(typeof pubData.autoplay.enabled, "boolean");
		assert.ok(pubData.autoplay.seconds >= 2 && pubData.autoplay.seconds <= 10);
		for (const b of pubData.banners) {
			assert.equal(
				"imagePublicId" in b,
				false,
				"Public banners must not expose imagePublicId",
			);
			assert.equal(
				"mobileImagePublicId" in b,
				false,
				"Public banners must not expose mobileImagePublicId",
			);
		}

		// Public products pagination & edge cases
		for (const q of [
			"/products?page=1&limit=4",
			"/products?page=0&limit=4",
			"/products?page=abc&limit=4",
			"/products?page=9999&limit=4",
			"/products?limit=999",
		]) {
			const r = await apiFetch(q);
			assert.equal(r.status, 200, `Failed ${q}`);
			const meta = r.json?.meta as Record<string, number>;
			assert.ok(meta.page >= 1);
			assert.ok(meta.limit >= 1 && meta.limit <= 100);
		}

		// Public offers pagination
		const offersRes = await apiFetch("/offers?page=1&limit=6");
		assert.equal(offersRes.status, 200);
		assert.ok(offersRes.json?.meta, "Public offers should return meta");

		// Public districts optional pagination & checkout list
		const districtsAll = await apiFetch("/locations/districts");
		assert.equal(districtsAll.status, 200);
		assert.ok(Array.isArray(districtsAll.json?.data));
		const districtsPaged = await apiFetch(
			"/locations/districts?page=1&limit=10",
		);
		assert.equal(districtsPaged.status, 200);
		assert.ok(districtsPaged.json);
		assert.equal((districtsPaged.json.data as unknown[]).length <= 10, true);
		assert.ok(districtsPaged.json.meta);

		console.log("2. Testing auth protections (401/403)...");
		const unauthAdminBanners = await apiFetch("/banners/admin/all");
		assert.equal(unauthAdminBanners.status, 401);

		const customerToken = jwtUtils.createToken(
			{
				userId: "00000000-0000-4000-8000-000000000099",
				email: "customer@test.local",
				role: "CUSTOMER",
			},
			config.jwt_access_secret,
			"5m",
		);
		const forbiddenAdminBanners = await apiFetch("/banners/admin/all", {
			token: customerToken,
		});
		assert.equal(forbiddenAdminBanners.status, 403);

		// Mint admin token in-memory from active ADMIN user
		const adminUser = await prisma.user.findFirst({
			where: { role: "ADMIN" },
			select: { id: true, email: true, role: true },
		});
		assert.ok(adminUser, "At least one ADMIN user must exist in DB");

		const adminToken = jwtUtils.createToken(
			{
				userId: adminUser.id,
				email: adminUser.email,
				role: adminUser.role,
			},
			config.jwt_access_secret,
			"5m",
		);

		console.log("3. Testing admin paginated endpoints...");
		const adminEndpoints = [
			"/banners/admin/all?page=1&limit=5",
			"/orders/admin/all?page=1&limit=5",
			"/products/admin/all?page=1&limit=5",
			"/categories/admin/all?page=1&limit=5",
			"/offers/admin/all?page=1&limit=5",
			"/coupons/admin/all?page=1&limit=5",
			"/delivery/admin/zones?page=1&limit=5",
			"/customers/admin/all?page=1&limit=5",
			"/contacts/admin/all?page=1&limit=5",
			"/testimonials/admin/all?page=1&limit=5",
			"/admin/abandoned-carts?page=1&limit=5",
			"/admin/notifications/whatsapp/logs?page=1&limit=5",
			"/admin/tracking/meta/logs?page=1&limit=5",
			"/payments/admin/all?page=1&limit=5",
		];

		for (const ep of adminEndpoints) {
			const res = await apiFetch(ep, { token: adminToken });
			assert.equal(res.status, 200, `Admin endpoint failed: ${ep}`);
			assert.ok(Array.isArray(res.json?.data), `${ep} data not array`);
			assert.ok(res.json?.meta, `${ep} missing meta`);
		}

		// Customer orders paginated endpoint
		const custOrdersRes = await apiFetch(
			"/customers/admin/01700000000/orders?page=1&limit=5",
			{ token: adminToken },
		);
		assert.equal(custOrdersRes.status, 200);
		assert.ok(custOrdersRes.json?.meta);

		console.log("4. Testing Banner validation, CRUD, schedule, and reorder...");

		// Validation errors (bad URL / bad schedule)
		const badLink = await apiFetch("/banners", {
			method: "POST",
			token: adminToken,
			body: JSON.stringify({
				title: "Test Bad Link",
				imageUrl: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
				link: "javascript:alert(1)",
			}),
		});
		assert.equal(badLink.status, 400);

		const badSchedule = await apiFetch("/banners", {
			method: "POST",
			token: adminToken,
			body: JSON.stringify({
				title: "Test Bad Schedule",
				imageUrl: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
				startsAt: "2026-12-10T00:00:00.000Z",
				endsAt: "2026-12-01T00:00:00.000Z",
			}),
		});
		assert.equal(badSchedule.status, 400);

		const badAutoplay = await apiFetch("/banners/admin/autoplay", {
			method: "PATCH",
			token: adminToken,
			body: JSON.stringify({ bannerAutoplaySeconds: 99 }),
		});
		assert.equal(badAutoplay.status, 400);

		const existingBannerCount = await prisma.banner.count();
		if (existingBannerCount <= 7) {
			const nowMs = Date.now();
			const past = new Date(nowMs - 86400_000).toISOString();
			const future = new Date(nowMs + 86400_000 * 7).toISOString();
			const nextWeek = new Date(nowMs + 86400_000 * 14).toISOString();

			// Create active scheduled banner
			const c1 = await apiFetch("/banners", {
				method: "POST",
				token: adminToken,
				body: JSON.stringify({
					title: "__TEST_ACTIVE_BANNER_1__",
					titleEn: "Test Active 1",
					subtitle: "সাবটাইটেল",
					imageUrl: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
					mobileImageUrl:
						"https://res.cloudinary.com/demo/image/upload/sample.jpg",
					altText: "টেস্ট ব্যানার ১",
					link: "/shop",
					buttonText: "কিনুন",
					isActive: true,
					startsAt: past,
					endsAt: future,
				}),
			});
			assert.equal(c1.status, 201);
			assert.ok(c1.json);
			const b1Id = (c1.json.data as { id: string }).id;
			createdBannerIds.push(b1Id);

			// Create future scheduled banner (should NOT appear in public GET /banners)
			const c2 = await apiFetch("/banners", {
				method: "POST",
				token: adminToken,
				body: JSON.stringify({
					title: "__TEST_FUTURE_BANNER_2__",
					imageUrl: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
					isActive: true,
					startsAt: future,
					endsAt: nextWeek,
				}),
			});
			assert.equal(c2.status, 201);
			assert.ok(c2.json);
			const b2Id = (c2.json.data as { id: string }).id;
			createdBannerIds.push(b2Id);

			// Create second active banner for reorder test
			const c3 = await apiFetch("/banners", {
				method: "POST",
				token: adminToken,
				body: JSON.stringify({
					title: "__TEST_ACTIVE_BANNER_3__",
					imageUrl: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
					link: "https://example.com/promo",
					isActive: true,
				}),
			});
			assert.equal(c3.status, 201);
			assert.ok(c3.json);
			const b3Id = (c3.json.data as { id: string }).id;
			createdBannerIds.push(b3Id);

			// Verify public GET /banners includes b1 & b3, excludes b2
			const pubCheck = await apiFetch("/banners");
			assert.ok(pubCheck.json);
			const pubIds = (
				pubCheck.json.data as { banners: Array<{ id: string }> }
			).banners.map((b) => b.id);
			assert.ok(pubIds.includes(b1Id), "Active banner 1 should be public");
			assert.ok(pubIds.includes(b3Id), "Active banner 3 should be public");
			assert.equal(
				pubIds.includes(b2Id),
				false,
				"Future scheduled banner 2 must NOT be public",
			);

			// Partial PATCH preserves title & mobileImageUrl unless explicitly cleared
			const p1 = await apiFetch(`/banners/${b1Id}`, {
				method: "PATCH",
				token: adminToken,
				body: JSON.stringify({ buttonTextEn: "Shop Now" }),
			});
			assert.equal(p1.status, 200);
			const p1Data = p1.json?.data as Record<string, unknown>;
			assert.equal(p1Data.title, "__TEST_ACTIVE_BANNER_1__");
			assert.equal(p1Data.buttonTextEn, "Shop Now");
			assert.ok(p1Data.mobileImageUrl);

			// Explicit clear mobileImageUrl -> null
			const p1Clear = await apiFetch(`/banners/${b1Id}`, {
				method: "PATCH",
				token: adminToken,
				body: JSON.stringify({ mobileImageUrl: null }),
			});
			assert.equal(p1Clear.status, 200);
			assert.ok(p1Clear.json);
			assert.equal(
				(p1Clear.json.data as Record<string, unknown>).mobileImageUrl,
				null,
			);

			// Reorder b3 before b1
			const reorderRes = await apiFetch("/banners/admin/reorder", {
				method: "PATCH",
				token: adminToken,
				body: JSON.stringify({
					items: [
						{ id: b3Id, sortOrder: 90 },
						{ id: b1Id, sortOrder: 91 },
					],
				}),
			});
			assert.equal(reorderRes.status, 200);
			const reorderedPub = await apiFetch("/banners");
			assert.ok(reorderedPub.json);
			const reorderedIds = (
				reorderedPub.json.data as { banners: Array<{ id: string }> }
			).banners.map((b) => b.id);
			assert.ok(
				reorderedIds.indexOf(b3Id) < reorderedIds.indexOf(b1Id),
				"Reordered banner 3 should appear before banner 1",
			);

			// Autoplay update
			const apRes = await apiFetch("/banners/admin/autoplay", {
				method: "PATCH",
				token: adminToken,
				body: JSON.stringify({
					bannerAutoplayEnabled: false,
					bannerAutoplaySeconds: 5,
				}),
			});
			assert.equal(apRes.status, 200);
			const pubAfterAp = await apiFetch("/banners");
			assert.ok(pubAfterAp.json);
			const apData = (
				pubAfterAp.json.data as {
					autoplay: { enabled: boolean; seconds: number };
				}
			).autoplay;
			assert.equal(apData.enabled, false);
			assert.equal(apData.seconds, 5);
		}

		console.log("ALL SERVER TESTS PASSED!");
	} finally {
		if (createdBannerIds.length > 0) {
			await prisma.banner.deleteMany({
				where: { id: { in: createdBannerIds } },
			});
		}
		await prisma.siteSetting.update({
			where: { id: 1 },
			data: {
				bannerAutoplayEnabled: initialSetting.bannerAutoplayEnabled,
				bannerAutoplaySeconds: initialSetting.bannerAutoplaySeconds,
			},
		});
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await prisma.$disconnect();
	}
}

run().catch((err) => {
	console.error("Test failure:", err);
	process.exit(1);
});
