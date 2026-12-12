import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../app";
import { resolveUnitPriceWithTier } from "../app/module/bulk-pricing/bulkPricing.pricing";
import { BulkPricingValidation } from "../app/module/bulk-pricing/bulkPricing.validation";
import { prisma } from "../app/lib/prisma";
import { BrandServices } from "../app/module/brand/brand.service";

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

function testPureTierResolver() {
	console.log("1. Testing resolveUnitPriceWithTier pure pricing logic...");

	const tiers = [
		{
			variantId: null,
			minQty: 5,
			unitPrice: 750,
			labelBn: "৫+ কেজি",
			labelEn: "5+ kg",
			isActive: true,
		},
		{
			variantId: null,
			minQty: 20,
			unitPrice: 700,
			labelBn: "২০+ কেজি পাইকারি",
			labelEn: "20+ kg Wholesale",
			isActive: true,
		},
		{
			variantId: null,
			minQty: 10,
			unitPrice: 600,
			labelBn: "নিষ্ক্রিয়",
			labelEn: "Inactive",
			isActive: false,
		},
		{
			variantId: "11111111-1111-4111-8111-111111111111",
			minQty: 10,
			unitPrice: 3400,
			labelBn: "৫ কেজি প্যাক (১০+)",
			labelEn: "5kg pack 10+",
			isActive: true,
		},
	];

	// Flag disabled => untouched price, no nextTier
	const off = resolveUnitPriceWithTier({
		baseUnitPrice: 800,
		variantId: null,
		quantity: 25,
		priceTiers: tiers,
		enabled: false,
	});
	assert.equal(off.unitPrice, 800);
	assert.equal(off.appliedTierMinQty, null);
	assert.equal(off.nextTier, null);

	// Qty 3 => base price + nudge to 5+
	const qty3 = resolveUnitPriceWithTier({
		baseUnitPrice: 800,
		variantId: null,
		quantity: 3,
		priceTiers: tiers,
		enabled: true,
	});
	assert.equal(qty3.unitPrice, 800);
	assert.equal(qty3.appliedTierMinQty, null);
	assert.equal(qty3.nextTier?.minQty, 5);
	assert.equal(qty3.nextTier?.qtyNeeded, 2);

	// Qty 5 => 5+ tier applied, inactive 10+ skipped, nextTier is 20+
	const qty5 = resolveUnitPriceWithTier({
		baseUnitPrice: 800,
		variantId: null,
		quantity: 5,
		priceTiers: tiers,
		enabled: true,
	});
	assert.equal(qty5.unitPrice, 750);
	assert.equal(qty5.appliedTierMinQty, 5);
	assert.equal(qty5.nextTier?.minQty, 20);
	assert.equal(qty5.nextTier?.qtyNeeded, 15);

	// Qty 20 => highest tier applied, no nextTier
	const qty20 = resolveUnitPriceWithTier({
		baseUnitPrice: 800,
		variantId: null,
		quantity: 20,
		priceTiers: tiers,
		enabled: true,
	});
	assert.equal(qty20.unitPrice, 700);
	assert.equal(qty20.appliedTierMinQty, 20);
	assert.equal(qty20.appliedTierLabel, "২০+ কেজি পাইকারি");
	assert.equal(qty20.nextTier, null);

	// Variant isolation: variant 1 must NOT receive base product's 700 tier
	const var1 = resolveUnitPriceWithTier({
		baseUnitPrice: 3800,
		variantId: "11111111-1111-4111-8111-111111111111",
		quantity: 10,
		priceTiers: tiers,
		enabled: true,
	});
	assert.equal(var1.unitPrice, 3400);
	assert.equal(var1.appliedTierMinQty, 10);

	// Other variant with no tiers keeps base price
	const var2 = resolveUnitPriceWithTier({
		baseUnitPrice: 1600,
		variantId: "22222222-2222-4222-8222-222222222222",
		quantity: 25,
		priceTiers: tiers,
		enabled: true,
	});
	assert.equal(var2.unitPrice, 1600);
	assert.equal(var2.appliedTierMinQty, null);

	// Price safety: tier unitPrice higher than salePrice must NOT inflate customer price
	const safety = resolveUnitPriceWithTier({
		baseUnitPrice: 650,
		variantId: null,
		quantity: 20,
		priceTiers: tiers,
		enabled: true,
	});
	assert.equal(safety.unitPrice, 650);
	assert.equal(safety.appliedTierMinQty, null);

	console.log("   Pure tier pricing logic passed.");
}

function testValidationSchemas() {
	console.log("2. Testing Bulk Pricing Zod validation schemas...");
	const badMinQty = BulkPricingValidation.CreateBulkTierZodSchema.safeParse({
		productId: "11111111-1111-4111-8111-111111111111",
		minQty: 1,
		unitPrice: 500,
	});
	assert.equal(badMinQty.success, false, "minQty < 2 should fail");

	const validTier = BulkPricingValidation.CreateBulkTierZodSchema.safeParse({
		productId: "11111111-1111-4111-8111-111111111111",
		variantId: null,
		minQty: 10,
		unitPrice: 700,
		labelBn: "১০+ কেজি",
		labelEn: "10+ kg",
	});
	assert.equal(validTier.success, true);

	const badCart = BulkPricingValidation.ValidateBulkCartZodSchema.safeParse({
		items: [{ productId: "not-uuid", quantity: 5 }],
	});
	assert.equal(badCart.success, false);
	console.log("   Validation schemas passed.");
}

async function testHttpGates() {
	console.log("3. Testing Bulk Pricing HTTP auth & feature gate...");
	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as AddressInfo).port;
	const baseUrl = `http://127.0.0.1:${port}`;

	try {
		const siteConfig = await BrandServices.getPublishedSiteConfig();
		assert.equal(
			typeof siteConfig.features.bulkPricing,
			"boolean",
			"bulkPricing flag should be registered",
		);

		// Admin route must reject unauthenticated requests
		const adminRes = await jsonFetch(baseUrl, "/api/v1/admin/bulk-pricing");
		assert.ok(
			adminRes.status === 401 || adminRes.status === 403,
			`Expected 401/403, got ${adminRes.status}`,
		);

		const createRes = await jsonFetch(baseUrl, "/api/v1/admin/bulk-pricing", {
			method: "POST",
			body: JSON.stringify({
				productId: "11111111-1111-4111-8111-111111111111",
				minQty: 5,
				unitPrice: 500,
			}),
		});
		assert.ok(createRes.status === 401 || createRes.status === 403);

		// When feature is OFF (default), public routes must return 403 FEATURE_DISABLED
		if (!siteConfig.features.bulkPricing) {
			const pubRes = await jsonFetch(
				baseUrl,
				"/api/v1/bulk-pricing/validate-cart",
				{
					method: "POST",
					body: JSON.stringify({ items: [] }),
				},
			);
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
	testPureTierResolver();
	testValidationSchemas();
	await testHttpGates();
	console.log("\nALL BULK PRICING TESTS PASSED.");
}

main()
	.catch((err) => {
		console.error("Test failed:", err);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
