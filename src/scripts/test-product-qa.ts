import "dotenv/config";
import assert from "node:assert/strict";
import type http from "node:http";
import bcrypt from "bcryptjs";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import { invalidateBrandCache } from "../app/module/brand/brand.service";
import {
	containsBlockedWord,
	sanitizeQaText,
	toPublicQaDto,
} from "../app/module/product-qa/productQa.service";
import { jwtUtils } from "../app/utils/jwt";
import { Role } from "../generated/prisma/enums";

function testPureUnits() {
	console.log("1. Running pure Product Q&A unit tests...");
	const cleaned = sanitizeQaText("  <b>হিমসাগর</b>\t\nকবে\u0000পাবো?  ", 80);
	assert.equal(cleaned, "হিমসাগর কবে পাবো?");
	assert.ok(!cleaned.includes("<b>"));

	assert.equal(containsBlockedWord("এটি ফ্রি স্ক্যাম অফার", "spam, স্ক্যাম"), true);
	assert.equal(containsBlockedWord("কত দিনে ডেলিভারি হবে?", "spam, স্ক্যাম"), false);

	const dto = toPublicQaDto({
		id: "qa-1",
		productId: "prod-1",
		customerName: "রহিম",
		question: "এটি কি ফরমালিন মুক্ত?",
		answer: "জি, ১০০% ফরমালিন ও কার্বাইড মুক্ত।",
		answeredAt: new Date("2026-06-01T10:00:00Z"),
		createdAt: new Date("2026-06-01T09:00:00Z"),
		// simulate extra sensitive fields passed in object
		...({ phone: "01712345678", ipAddress: "1.2.3.4" } as Record<
			string,
			unknown
		>),
	} as Parameters<typeof toPublicQaDto>[0]);

	assert.equal("phone" in dto, false);
	assert.equal("ipAddress" in dto, false);
	assert.equal(dto.customerName, "রহিম");
	console.log("   Pure Product Q&A unit tests passed.");
}

async function testHttpGatesAndValidation() {
	console.log("2. Running Product Q&A HTTP auth, validation & spam tests...");
	const existingBrand = await prisma.siteBrand.findUnique({ where: { id: 1 } });
	const runId = Date.now();
	const adminPassHash = await bcrypt.hash("QaTestPass#123", 10);
	const adminUser = await prisma.user.create({
		data: {
			name: "QA Test Admin",
			email: `qa-admin-${runId}@test.local`,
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

		const setQaFlag = async (enabled: boolean) => {
			const row = await prisma.siteBrand.findUnique({ where: { id: 1 } });
			const curFeatures =
				row?.features && typeof row.features === "object"
					? (row.features as Record<string, unknown>)
					: {};
			if (row) {
				await prisma.siteBrand.update({
					where: { id: 1 },
					data: { features: { ...curFeatures, productQa: enabled } },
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
				email: "cust-qa@test.local",
				name: "Customer Test",
				role: Role.CUSTOMER,
			},
			config.jwt_access_secret,
			"10m",
		);

		const sampleProdId = "00000000-0000-4000-8000-000000000010";

		// Flag OFF blocks public and admin routes
		await setQaFlag(false);
		const pubOff = await fetch(`${baseUrl}/product-qa/product/${sampleProdId}`);
		assert.equal(pubOff.status, 403);

		const adminOff = await fetch(`${baseUrl}/admin/product-qa`, {
			headers: { Authorization: `Bearer ${adminToken}` },
		});
		assert.equal(adminOff.status, 403);

		// Auth checks
		const unauthAdmin = await fetch(`${baseUrl}/admin/product-qa`);
		assert.equal(unauthAdmin.status, 401);

		const custAdmin = await fetch(`${baseUrl}/admin/product-qa`, {
			headers: { Authorization: `Bearer ${customerToken}` },
		});
		assert.equal(custAdmin.status, 403);

		// Enable flag -> validation & honeypot
		await setQaFlag(true);
		const shortQ = await fetch(`${baseUrl}/product-qa`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: sampleProdId,
				customerName: "রহিম",
				question: "hi",
			}),
		});
		assert.equal(shortQ.status, 400);

		const badPhone = await fetch(`${baseUrl}/product-qa`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: sampleProdId,
				customerName: "রহিম",
				phone: "1234",
				question: "এটি কি তাজা আম?",
			}),
		});
		assert.equal(badPhone.status, 400);

		const honeypotHit = await fetch(`${baseUrl}/product-qa`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				productId: sampleProdId,
				customerName: "Spam Bot",
				question: "Buy cheap links now please",
				website: "https://spam.example.com",
			}),
		});
		assert.equal(honeypotHit.status, 400);

		console.log("   Product Q&A HTTP auth, validation & spam tests passed.");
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
		await testHttpGatesAndValidation();
		console.log("\nALL PRODUCT Q&A TESTS PASSED.");
	} finally {
		await prisma.$disconnect();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
