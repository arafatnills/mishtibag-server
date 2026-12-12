import "dotenv/config";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type http from "node:http";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import { invalidateBrandCache } from "../app/module/brand/brand.service";
import {
	buildWhatsAppClickToChatUrl,
	renderNotifyTemplate,
} from "../app/module/notify-request/notifyRequest.service";
import { ProductServices } from "../app/module/product/product.service";
import { Role } from "../generated/prisma/enums";

function testPureUnits() {
	console.log("1. Running Notify Me unit checks...");
	const rendered = renderNotifyTemplate(
		'Hello {customerName}! "{productName}" at {shopName}: {productUrl}',
		{
			customerName: "রহিম",
			productName: "হিমসাগর আম",
			shopName: "মিষ্টিবাগ",
			productUrl: "https://mishtibag-client.vercel.app/products/himsagar/",
		},
	);
	assert.ok(rendered.includes("Hello রহিম!"));
	assert.ok(rendered.includes('"হিমসাগর আম"'));
	assert.ok(rendered.includes("মিষ্টিবাগ"));
	assert.ok(
		rendered.includes("https://mishtibag-client.vercel.app/products/himsagar/"),
	);

	const waUrl = buildWhatsAppClickToChatUrl("01712345678", "Test msg ?");
	assert.ok(waUrl.startsWith("https://wa.me/8801712345678?text="));
	assert.ok(waUrl.includes("Test%20msg%20%3F"));
	console.log("   Unit checks passed.");
}

async function testIntegration() {
	console.log("2. Running Notify Me HTTP & DB integration tests...");
	const suffix = crypto.randomUUID().slice(0, 8);
	const existingBrand = await prisma.siteBrand.findUnique({ where: { id: 1 } });
	const existingSettings = await prisma.siteSetting.findUnique({
		where: { id: 1 },
	});

	const adminEmail = `notify-admin-${suffix}@mishtibag.test`;
	const passwordHash = await bcrypt.hash("StrongPass#123", 4);
	const adminUser = await prisma.user.create({
		data: {
			name: "Notify Test Admin",
			email: adminEmail,
			password: passwordHash,
			role: Role.ADMIN,
		},
	});
	const adminToken = jwt.sign(
		{ userId: adminUser.id, email: adminUser.email, role: Role.ADMIN },
		config.jwt_access_secret,
		{ expiresIn: "15m" },
	);

	const cat = await prisma.category.create({
		data: {
			nameBn: `টেস্ট ক্যাটাগরি ${suffix}`,
			nameEn: `Notify Cat ${suffix}`,
			slug: `notify-cat-${suffix}`,
		},
	});

	const comingSoonProd = await prisma.product.create({
		data: {
			nameBn: "আসন্ন আম",
			nameEn: "Upcoming Mango",
			slug: `upcoming-mango-${suffix}`,
			basePrice: 800,
			effectivePrice: 800,
			stock: 0,
			isActive: true,
			availabilityStatus: "COMING_SOON",
			categoryId: cat.id,
		},
	});

	// Pre-order product whose seasonEndsAt already expired -> effective OUT_OF_SEASON
	const expiredSeasonProd = await prisma.product.create({
		data: {
			nameBn: "মৌসুম শেষ গুড়",
			nameEn: "Expired Season Gur",
			slug: `expired-gur-${suffix}`,
			basePrice: 500,
			effectivePrice: 500,
			stock: 10,
			isActive: true,
			availabilityStatus: "PRE_ORDER",
			seasonEndsAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
			categoryId: cat.id,
		},
	});

	const availableOosProd = await prisma.product.create({
		data: {
			nameBn: "স্টক আউট মধু",
			nameEn: "Out of Stock Honey",
			slug: `oos-honey-${suffix}`,
			basePrice: 700,
			effectivePrice: 700,
			stock: 0,
			isActive: true,
			availabilityStatus: "AVAILABLE",
			categoryId: cat.id,
		},
	});

	const availableInStockProd = await prisma.product.create({
		data: {
			nameBn: "স্টকে থাকা পণ্য",
			nameEn: "In Stock Product",
			slug: `instock-${suffix}`,
			basePrice: 400,
			effectivePrice: 400,
			stock: 15,
			isActive: true,
			availabilityStatus: "AVAILABLE",
			categoryId: cat.id,
		},
	});

	let server: http.Server | null = null;
	try {
		server = await new Promise<http.Server>((resolve) => {
			const s = app.listen(0, "127.0.0.1", () => resolve(s));
		});
		const addr = server.address();
		assert.ok(addr && typeof addr !== "string");
		const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

		// Helper to toggle notifyMe feature flag in DB cleanly
		const setNotifyFlag = async (enabled: boolean, siteEnabled = true) => {
			const row = await prisma.siteBrand.upsert({
				where: { id: 1 },
				update: {},
				create: {
					id: 1,
					theme: {
						primary: "#0A7D35",
						accent: "#F2A516",
						background: "#FFFFFF",
						surface: "#F7FDF6",
						border: "#E4ECE3",
						textColor: "#1B2B1F",
						mutedText: "#5F6B62",
						danger: "#BB020E",
						success: "#0A7D35",
					},
					features: {},
				},
			});
			const curFeatures =
				row.features && typeof row.features === "object"
					? (row.features as Record<string, unknown>)
					: {};
			await prisma.siteBrand.update({
				where: { id: 1 },
				data: {
					siteEnabled,
					features: { ...curFeatures, notifyMe: enabled },
				},
			});
			invalidateBrandCache();
		};

		// A. Flag OFF blocks public & admin endpoints
		await setNotifyFlag(false);
		const flagOffPub = await fetch(`${baseUrl}/notify-requests`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: comingSoonProd.id,
				phone: "01711223344",
			}),
		});
		assert.equal(flagOffPub.status, 403);
		const flagOffAdmin = await fetch(`${baseUrl}/admin/notify-requests`, {
			headers: { Authorization: `Bearer ${adminToken}` },
		});
		assert.equal(flagOffAdmin.status, 403);

		// B. Enable notifyMe flag
		await setNotifyFlag(true);
		await prisma.siteSetting.upsert({
			where: { id: 1 },
			update: { notifyAllowOutOfStock: false },
			create: { id: 1, notifyAllowOutOfStock: false },
		});

		// Reject invalid BD phone
		const badPhoneRes = await fetch(`${baseUrl}/notify-requests`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: comingSoonProd.id,
				phone: "12345",
			}),
		});
		assert.equal(badPhoneRes.status, 400);

		// Reject in-stock AVAILABLE product
		const inStockRes = await fetch(`${baseUrl}/notify-requests`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: availableInStockProd.id,
				phone: "01711223344",
			}),
		});
		assert.equal(inStockRes.status, 400);

		// Reject out-of-stock AVAILABLE when notifyAllowOutOfStock is false
		const oosDisabledRes = await fetch(`${baseUrl}/notify-requests`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: availableOosProd.id,
				phone: "01711223344",
			}),
		});
		assert.equal(oosDisabledRes.status, 400);

		// Admin turns notifyAllowOutOfStock = true -> allowed for stock = 0 AVAILABLE
		const patchSettingsRes = await fetch(
			`${baseUrl}/admin/notify-requests/settings`,
			{
				method: "PATCH",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${adminToken}`,
				},
				body: JSON.stringify({ notifyAllowOutOfStock: true }),
			},
		);
		assert.equal(patchSettingsRes.status, 200);

		const oosAllowedRes = await fetch(`${baseUrl}/notify-requests`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: availableOosProd.id,
				phone: "8801711223344",
				channel: "CALL",
			}),
		});
		assert.equal(oosAllowedRes.status, 201);

		// COMING_SOON subscribe + idempotent duplicate (with NULL variantId)
		const create1 = await fetch(`${baseUrl}/notify-requests`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: comingSoonProd.id,
				phone: "01812345678",
				name: "করিম",
				channel: "WHATSAPP",
				language: "bn",
			}),
		});
		assert.equal(create1.status, 201);
		const create1Json = (await create1.json()) as {
			data: { alreadySubscribed: boolean; request: { id: string } };
		};
		assert.equal(create1Json.data.alreadySubscribed, false);

		const dupRes = await fetch(`${baseUrl}/notify-requests`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: comingSoonProd.id,
				phone: "+8801812345678",
				channel: "WHATSAPP",
			}),
		});
		assert.equal(dupRes.status, 200);
		const dupJson = (await dupRes.json()) as {
			data: { alreadySubscribed: boolean };
		};
		assert.equal(dupJson.data.alreadySubscribed, true);

		// Verify DB only has 1 row for (comingSoonProd, null, 01812345678)
		const countForPhone = await prisma.stockNotifyRequest.count({
			where: { productId: comingSoonProd.id, phone: "01812345678" },
		});
		assert.equal(countForPhone, 1);

		// Expired PRE_ORDER -> OUT_OF_SEASON eligible automatically
		const expiredRes = await fetch(`${baseUrl}/notify-requests`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: expiredSeasonProd.id,
				phone: "01912345678",
				channel: "SMS",
				language: "en",
			}),
		});
		assert.equal(expiredRes.status, 201);

		// Summary endpoint check
		const summaryRes = await fetch(`${baseUrl}/admin/notify-requests/summary`, {
			headers: { Authorization: `Bearer ${adminToken}` },
		});
		assert.equal(summaryRes.status, 200);
		const summaryJson = (await summaryRes.json()) as {
			data: Array<{ productId: string; pendingCount: number }>;
			meta: { total: number };
		};
		assert.ok(
			summaryJson.data.some(
				(x) => x.productId === comingSoonProd.id && x.pendingCount === 1,
			),
		);

		// List + search check
		const listRes = await fetch(
			`${baseUrl}/admin/notify-requests?productId=${comingSoonProd.id}&search=01812345678`,
			{
				headers: { Authorization: `Bearer ${adminToken}` },
			},
		);
		assert.equal(listRes.status, 200);
		const listJson = (await listRes.json()) as {
			data: Array<{ id: string; whatsappClickToChat: string }>;
		};
		assert.equal(listJson.data.length, 1);
		assert.ok(
			listJson.data[0].whatsappClickToChat.startsWith(
				"https://wa.me/8801812345678?text=",
			),
		);

		// CSV export check
		const csvRes = await fetch(`${baseUrl}/admin/notify-requests/export`, {
			headers: { Authorization: `Bearer ${adminToken}` },
		});
		assert.equal(csvRes.status, 200);
		assert.ok(csvRes.headers.get("content-type")?.includes("text/csv"));
		const csvBody = await csvRes.text();
		assert.ok(csvBody.includes("01812345678"));

		// Product status change COMING_SOON -> AVAILABLE returns pendingNotifyCount & flag without auto-notifying
		const updatedProd = await ProductServices.updateProduct(comingSoonProd.id, {
			availabilityStatus: "AVAILABLE",
			stock: 20,
		});
		assert.equal(updatedProd.becameAvailableFromUnavailable, true);
		assert.equal(updatedProd.pendingNotifyCount, 1);

		// Admin triggers Notify All -> marks PENDING as NOTIFIED and returns links
		const notifyRes = await fetch(
			`${baseUrl}/admin/notify-requests/products/${comingSoonProd.id}/notify`,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${adminToken}`,
				},
				body: JSON.stringify({ sendWhatsapp: true }),
			},
		);
		assert.equal(notifyRes.status, 200);
		const notifyJson = (await notifyRes.json()) as {
			data: {
				notifiedCount: number;
				links: Array<{ phone: string; whatsappClickToChat: string }>;
			};
		};
		assert.equal(notifyJson.data.notifiedCount, 1);
		assert.equal(notifyJson.data.links[0].phone, "01812345678");

		// Admin PATCH status & DELETE
		const reqId = create1Json.data.request.id;
		const patchRes = await fetch(`${baseUrl}/admin/notify-requests/${reqId}`, {
			method: "PATCH",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${adminToken}`,
			},
			body: JSON.stringify({ status: "CANCELLED" }),
		});
		assert.equal(patchRes.status, 200);

		const delRes = await fetch(`${baseUrl}/admin/notify-requests/${reqId}`, {
			method: "DELETE",
			headers: { Authorization: `Bearer ${adminToken}` },
		});
		assert.equal(delRes.status, 200);

		// Suspended site blocks public notify-requests with 503 SITE_SUSPENDED
		await setNotifyFlag(true, false);
		const suspRes = await fetch(`${baseUrl}/notify-requests`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: expiredSeasonProd.id,
				phone: "01611223344",
			}),
		});
		assert.equal(suspRes.status, 503);

		console.log("   All Notify Me HTTP & DB tests passed.");
	} finally {
		if (server) {
			server.closeAllConnections?.();
			await new Promise<void>((resolve) => server?.close(() => resolve()));
		}
		await prisma.stockNotifyRequest.deleteMany({
			where: {
				productId: {
					in: [
						comingSoonProd.id,
						expiredSeasonProd.id,
						availableOosProd.id,
						availableInStockProd.id,
					],
				},
			},
		});
		await prisma.product.deleteMany({
			where: {
				id: {
					in: [
						comingSoonProd.id,
						expiredSeasonProd.id,
						availableOosProd.id,
						availableInStockProd.id,
					],
				},
			},
		});
		await prisma.category.deleteMany({ where: { id: cat.id } });
		await prisma.user.deleteMany({ where: { id: adminUser.id } });
		if (existingBrand) {
			await prisma.siteBrand.updateMany({
				where: { id: 1 },
				data: {
					siteEnabled: existingBrand.siteEnabled,
					features: existingBrand.features as object,
				},
			});
		}
		if (existingSettings) {
			await prisma.siteSetting.updateMany({
				where: { id: 1 },
				data: {
					notifyAllowOutOfStock: existingSettings.notifyAllowOutOfStock,
				},
			});
		}
		invalidateBrandCache();
	}
}

async function main() {
	try {
		testPureUnits();
		await testIntegration();
		console.log("\nALL NOTIFY-ME TESTS PASSED.");
	} finally {
		await prisma.$disconnect();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
