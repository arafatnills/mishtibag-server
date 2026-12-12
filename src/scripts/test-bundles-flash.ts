import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../app";
import { AvailabilityStatus, FlashDiscountType } from "../generated/prisma/enums";
import { prisma } from "../app/lib/prisma";
import { BrandServices } from "../app/module/brand/brand.service";
import {
	computeBundleSummary,
	computeFlashSalePrice,
	pickBestFlashSale,
	resolveProductAndVariantFlashSales,
} from "../app/module/bundle-flash/bundleFlash.pricing";
import { BundleFlashValidation } from "../app/module/bundle-flash/bundleFlash.validation";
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

function testPureFlashSaleMath() {
	console.log("1. Testing pure Flash Sale price & cap logic...");
	const now = new Date("2026-12-12T10:00:00Z");
	const past = new Date("2026-12-12T08:00:00Z");
	const future = new Date("2026-12-12T12:00:00Z");

	const percentSale = computeFlashSalePrice(
		1000,
		{
			id: "fs-1",
			titleBn: "ফ্ল্যাশ অফার ২০%",
			discountType: FlashDiscountType.PERCENT,
			discountValue: 20,
			maxQuantity: 10,
			soldQuantity: 4,
			startsAt: past,
			endsAt: future,
			isActive: true,
		},
		2,
		now,
	);
	assert.equal(percentSale.applied, true);
	assert.equal(percentSale.salePrice, 800);
	assert.equal(percentSale.discountPerUnit, 200);
	assert.equal(percentSale.remainingQuantity, 6);

	// Exceeding remaining cap => not applied
	const overCap = computeFlashSalePrice(
		1000,
		{
			id: "fs-1",
			titleBn: "ফ্ল্যাশ",
			discountType: FlashDiscountType.PERCENT,
			discountValue: 20,
			maxQuantity: 10,
			soldQuantity: 8,
			startsAt: past,
			endsAt: future,
			isActive: true,
		},
		3,
		now,
	);
	assert.equal(overCap.applied, false);
	assert.equal(overCap.salePrice, 1000);

	const fixedAmount = computeFlashSalePrice(
		900,
		{
			id: "fs-2",
			titleBn: "১৫০ টাকা ছাড়",
			discountType: FlashDiscountType.FIXED_AMOUNT,
			discountValue: 150,
			maxQuantity: null,
			soldQuantity: 0,
			startsAt: past,
			endsAt: future,
			isActive: true,
		},
		1,
		now,
	);
	assert.equal(fixedAmount.salePrice, 750);

	const fixedPrice = computeFlashSalePrice(
		900,
		{
			id: "fs-3",
			titleBn: "ফিক্সড ৬৯৯",
			discountType: FlashDiscountType.FIXED_PRICE,
			discountValue: 699,
			maxQuantity: null,
			soldQuantity: 0,
			startsAt: past,
			endsAt: future,
			isActive: true,
		},
		1,
		now,
	);
	assert.equal(fixedPrice.salePrice, 699);
	assert.equal(fixedPrice.discountPerUnit, 201);

	// Expired sale ignored
	const expired = computeFlashSalePrice(
		1000,
		{
			id: "fs-exp",
			titleBn: "শেষ",
			discountType: FlashDiscountType.PERCENT,
			discountValue: 30,
			maxQuantity: null,
			soldQuantity: 0,
			startsAt: new Date("2026-12-10T00:00:00Z"),
			endsAt: past,
			isActive: true,
		},
		1,
		now,
	);
	assert.equal(expired.applied, false);

	// Variant flash sale beats product-wide sale
	const best = pickBestFlashSale(
		[
			{
				id: "fs-prod",
				titleBn: "Product 10%",
				productId: "p1",
				variantId: null,
				discountType: FlashDiscountType.PERCENT,
				discountValue: 10,
				maxQuantity: null,
				soldQuantity: 0,
				startsAt: past,
				endsAt: future,
				isActive: true,
			},
			{
				id: "fs-var",
				titleBn: "Variant 5%",
				productId: "p1",
				variantId: "v1",
				discountType: FlashDiscountType.PERCENT,
				discountValue: 5,
				maxQuantity: null,
				soldQuantity: 0,
				startsAt: past,
				endsAt: future,
				isActive: true,
			},
		],
		{ productId: "p1", variantId: "v1" },
		1000,
		1,
		now,
	);
	assert.equal(best.flashSaleId, "fs-var");
	assert.equal(best.salePrice, 950);

	// Product + per-variant attachment attaches flash sale to variants accurately
	const attached = resolveProductAndVariantFlashSales({
		productId: "p1",
		regularPrice: 500,
		variants: [
			{ id: "v1", price: 600, salePrice: null },
			{ id: "v2", price: 1000, salePrice: 900 },
		],
		sales: [
			{
				id: "fs-prod",
				titleBn: "Product 10%",
				productId: "p1",
				variantId: null,
				discountType: FlashDiscountType.PERCENT,
				discountValue: 10,
				maxQuantity: null,
				soldQuantity: 0,
				startsAt: past,
				endsAt: future,
				isActive: true,
			},
			{
				id: "fs-v2",
				titleBn: "Variant 2 Fixed 700",
				productId: "p1",
				variantId: "v2",
				discountType: FlashDiscountType.FIXED_PRICE,
				discountValue: 700,
				maxQuantity: 5,
				soldQuantity: 1,
				startsAt: past,
				endsAt: future,
				isActive: true,
			},
		],
		now,
	});
	assert.equal(attached.variantsWithFlash[0].flashSale?.salePrice, 540);
	assert.equal(attached.variantsWithFlash[1].flashSale?.flashSaleId, "fs-v2");
	assert.equal(attached.variantsWithFlash[1].flashSale?.salePrice, 700);
	assert.equal(attached.productFlashSale?.salePrice, 540);
	console.log("   Flash sale math passed.");
}

function testPureBundleSummary() {
	console.log("2. Testing pure Bundle summary & stock calculation...");
	const now = new Date();
	const summary = computeBundleSummary(
		2800,
		[
			{
				quantity: 3,
				product: {
					id: "p-mango",
					isActive: true,
					basePrice: 500,
					salePrice: null,
					stock: 10,
					availabilityStatus: AvailabilityStatus.AVAILABLE,
				},
			},
			{
				quantity: 1,
				product: {
					id: "p-honey",
					isActive: true,
					basePrice: 1800,
					salePrice: 1700,
					stock: 5,
					availabilityStatus: AvailabilityStatus.AVAILABLE,
				},
			},
		],
		now,
	);
	// Regular total: 3*500 + 1*1700 = 3200; savings = 400; stock = min(floor(10/3)=3, floor(5/1)=5) = 3
	assert.equal(summary.regularTotal, 3200);
	assert.equal(summary.savings, 400);
	assert.equal(summary.availableStock, 3);
	assert.equal(summary.isOrderable, true);

	// Out of season component => unorderable
	const oos = computeBundleSummary(
		1000,
		[
			{
				quantity: 1,
				product: {
					id: "p-oos",
					isActive: true,
					basePrice: 1200,
					salePrice: null,
					stock: 50,
					availabilityStatus: AvailabilityStatus.OUT_OF_SEASON,
				},
			},
		],
		now,
	);
	assert.equal(oos.isOrderable, false);
	assert.equal(oos.availableStock, 0);
	console.log("   Bundle summary passed.");
}

function testValidationSchemas() {
	console.log("3. Testing Bundle & Flash Sale Zod schemas...");
	const badDates = BundleFlashValidation.CreateFlashSaleZodSchema.safeParse({
		titleBn: "ভুল সময়",
		productId: "11111111-1111-4111-8111-111111111111",
		discountType: "PERCENT",
		discountValue: 15,
		startsAt: "2026-12-15T10:00:00Z",
		endsAt: "2026-12-14T10:00:00Z",
	});
	assert.equal(badDates.success, false, "endsAt <= startsAt must fail");

	const bothTargets = BundleFlashValidation.CreateFlashSaleZodSchema.safeParse({
		titleBn: "দুটো টার্গেট",
		productId: "11111111-1111-4111-8111-111111111111",
		bundleId: "22222222-2222-4222-8222-222222222222",
		discountType: "FIXED_AMOUNT",
		discountValue: 100,
		startsAt: "2026-12-14T10:00:00Z",
		endsAt: "2026-12-15T10:00:00Z",
	});
	assert.equal(bothTargets.success, false, "productId + bundleId must fail");

	const validBundleOrder = OrderValidation.CreateOrderZodSchema.safeParse({
		customerName: "রহিম",
		phone: "01712345678",
		address: "মিরপুর ১০, ঢাকা",
		districtId: 1,
		thanaId: 1,
		paymentMethod: "COD",
		items: [
			{
				bundleId: "22222222-2222-4222-8222-222222222222",
				quantity: 1,
			},
		],
	});
	assert.equal(validBundleOrder.success, true);
	console.log("   Validation schemas passed.");
}

async function testHttpGates() {
	console.log("4. Testing Bundle & Flash Sale HTTP auth & feature gate...");
	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as AddressInfo).port;
	const baseUrl = `http://127.0.0.1:${port}`;

	try {
		const siteConfig = await BrandServices.getPublishedSiteConfig();
		assert.equal(typeof siteConfig.features.bundlesFlashSales, "boolean");

		// Admin auth checks
		const adminBundles = await jsonFetch(baseUrl, "/api/v1/admin/bundles");
		assert.ok(adminBundles.status === 401 || adminBundles.status === 403);

		const adminFlash = await jsonFetch(baseUrl, "/api/v1/admin/flash-sales");
		assert.ok(adminFlash.status === 401 || adminFlash.status === 403);

		// Public routes gated when flag is OFF
		if (!siteConfig.features.bundlesFlashSales) {
			const pubBundles = await jsonFetch(baseUrl, "/api/v1/bundles");
			assert.equal(pubBundles.status, 403);
			assert.equal(pubBundles.body?.errorCode, "FEATURE_DISABLED");

			const pubFlash = await jsonFetch(baseUrl, "/api/v1/flash-sales");
			assert.equal(pubFlash.status, 403);
			assert.equal(pubFlash.body?.errorCode, "FEATURE_DISABLED");
		}
		console.log("   HTTP auth & feature gate checks passed.");
	} finally {
		server.closeAllConnections?.();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
}

async function main() {
	testPureFlashSaleMath();
	testPureBundleSummary();
	testValidationSchemas();
	await testHttpGates();
	console.log("\nALL BUNDLE & FLASH SALE TESTS PASSED.");
}

main()
	.catch((err) => {
		console.error("Test failed:", err);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
