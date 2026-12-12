import "dotenv/config";
import assert from "node:assert/strict";
import type http from "node:http";
import bcrypt from "bcryptjs";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import { invalidateBrandCache } from "../app/module/brand/brand.service";
import { computeCoPurchasePairs } from "../app/module/recommendation/recommendation.service";
import { jwtUtils } from "../app/utils/jwt";
import { Role } from "../generated/prisma/enums";

function testPureUnits() {
	console.log("1. Running pure FBT co-purchase calculation tests...");
	const pairs = computeCoPurchasePairs([
		["p1", "p2", "p3"],
		["p1", "p2"],
		["p1", "p2"],
		["p1", "p4"],
		["p5"], // single-item order ignored
	]);

	const p1ToP2 = pairs.find(
		(x) => x.productId === "p1" && x.relatedProductId === "p2",
	);
	const p1ToP3 = pairs.find(
		(x) => x.productId === "p1" && x.relatedProductId === "p3",
	);
	assert.ok(p1ToP2);
	assert.equal(p1ToP2.coOrderCount, 3);
	assert.ok(p1ToP3);
	assert.equal(p1ToP3.coOrderCount, 1);
	assert.ok(p1ToP2.score > p1ToP3.score);
	assert.equal(
		pairs.some((x) => x.productId === "p5" || x.relatedProductId === "p5"),
		false,
	);
	console.log("   Pure FBT calculation tests passed.");
}

async function testHttpGatesAndAuth() {
	console.log("2. Running Recommendation HTTP auth, validation & feature-flag tests...");
	const existingBrand = await prisma.siteBrand.findUnique({ where: { id: 1 } });
	const runId = Date.now();
	const adminPassHash = await bcrypt.hash("RecTestPass#123", 10);
	const adminUser = await prisma.user.create({
		data: {
			name: "Rec Test Admin",
			email: `rec-admin-${runId}@test.local`,
			password: adminPassHash,
			role: Role.ADMIN,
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

		const setRecFlag = async (enabled: boolean) => {
			const row = await prisma.siteBrand.findUnique({ where: { id: 1 } });
			const curFeatures =
				row?.features && typeof row.features === "object"
					? (row.features as Record<string, unknown>)
					: {};
			if (row) {
				await prisma.siteBrand.update({
					where: { id: 1 },
					data: { features: { ...curFeatures, recommendations: enabled } },
				});
			}
			invalidateBrandCache();
		};

		const adminToken = jwtUtils.createToken(
			{
				userId: adminUser.id,
				email: adminUser.email,
				name: adminUser.name,
				role: Role.ADMIN,
			},
			config.jwt_access_secret,
			"10m",
		);
		const customerToken = jwtUtils.createToken(
			{
				userId: "00000000-0000-4000-8000-000000000002",
				email: "cust-rec@test.local",
				name: "Customer Test",
				role: Role.CUSTOMER,
			},
			config.jwt_access_secret,
			"10m",
		);

		// Feature flag OFF blocks public and admin routes with 403
		await setRecFlag(false);
		const pubOff = await fetch(
			`${baseUrl}/recommendations/search-suggest?q=mango`,
		);
		assert.equal(pubOff.status, 403);

		// Admin route without auth returns 401
		const unauthAdmin = await fetch(`${baseUrl}/admin/recommendations`);
		assert.equal(unauthAdmin.status, 401);

		// Customer role on admin route returns 403
		const custAdmin = await fetch(`${baseUrl}/admin/recommendations`, {
			headers: { Authorization: `Bearer ${customerToken}` },
		});
		assert.equal(custAdmin.status, 403);

		// Cron endpoint rejects missing/wrong secret
		const cronUnauth = await fetch(`${baseUrl}/cron/recalculate-fbt`, {
			method: "POST",
		});
		assert.equal(cronUnauth.status, 401);

		// Enable feature flag -> validation failures return 400
		await setRecFlag(true);
		const badSuggest = await fetch(`${baseUrl}/recommendations/search-suggest`);
		assert.equal(badSuggest.status, 400);

		const badFbt = await fetch(`${baseUrl}/recommendations/fbt`);
		assert.equal(badFbt.status, 400);

		const badRecent = await fetch(`${baseUrl}/recommendations/validate-recent`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ids: ["not-a-uuid"] }),
		});
		assert.equal(badRecent.status, 400);

		// Self-pin rejected by Zod validation
		const sameUuid = "00000000-0000-4000-8000-000000000010";
		const selfPin = await fetch(`${baseUrl}/admin/recommendations/pin`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${adminToken}`,
			},
			body: JSON.stringify({
				productId: sameUuid,
				relatedProductId: sameUuid,
				isPinned: true,
			}),
		});
		assert.equal(selfPin.status, 400);

		console.log("   Recommendation HTTP auth, validation & feature-flag tests passed.");
	} finally {
		if (server) {
			server.closeAllConnections?.();
			await new Promise<void>((resolve) => server?.close(() => resolve()));
		}
		await prisma.user.deleteMany({ where: { id: adminUser.id } });
		if (existingBrand) {
			await prisma.siteBrand.updateMany({
				where: { id: 1 },
				data: { features: existingBrand.features as object },
			});
		}
		invalidateBrandCache();
	}
}

async function main() {
	try {
		testPureUnits();
		await testHttpGatesAndAuth();
		console.log("\nALL RECOMMENDATION TESTS PASSED.");
	} finally {
		await prisma.$disconnect();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
