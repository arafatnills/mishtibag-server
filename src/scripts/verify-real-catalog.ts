import "dotenv/config";
import assert from "node:assert/strict";
import { prisma } from "../app/lib/prisma";
import { resolveUnitPriceWithTier } from "../app/module/bulk-pricing/bulkPricing.pricing";
import {
	computeBundleSummary,
	pickBestFlashSale,
} from "../app/module/bundle-flash/bundleFlash.pricing";
import { BundleFlashServices } from "../app/module/bundle-flash/bundleFlash.service";
import { OrderServices } from "../app/module/order/order.service";
import {
	canOrderProductByAvailability,
	computeEffectiveAvailabilityStatus,
} from "../app/module/product/product.availability";
import { ProductServices } from "../app/module/product/product.service";
import { calculateLineOffer } from "../app/utils/helpers";
import { AvailabilityStatus } from "../generated/prisma/enums";
import { buildRealCatalogDataset } from "./reseed-real-catalog";

async function verifyDatasetInMemory() {
	console.log(
		"1. Verifying real catalog dataset rules (in-memory, zero DB writes)...",
	);
	const now = new Date();
	const ds = buildRealCatalogDataset(now);

	assert.ok(ds.categories.length >= 4, "Expected at least 4 categories");
	assert.ok(
		ds.products.length >= 12 && ds.products.length <= 16,
		`Expected 12-16 products, got ${ds.products.length}`,
	);

	const catSlugs = new Set(ds.categories.map((c) => c.slug));
	for (const reqSlug of ["mango", "khejur-gur", "modhu", "combo-gift-packs"]) {
		assert.ok(
			catSlugs.has(reqSlug),
			`Missing required category slug ${reqSlug}`,
		);
	}

	const prodMap = new Map(ds.products.map((p) => [p.slug, p]));
	const skuSet = new Set<string>();
	const variantMap = new Map<
		string,
		{ price: number; salePrice: number | null; stock: number; id: string }
	>();

	for (const p of ds.products) {
		assert.ok(p.nameBn.trim().length > 1 && p.nameEn.trim().length > 1);
		assert.ok(
			catSlugs.has(p.categorySlug),
			`Unknown category ${p.categorySlug}`,
		);
		assert.ok(p.variants.length >= 1, `No variants on ${p.slug}`);

		// Neutral description policy (no fabricated claims)
		const combinedText = `${p.shortDescription} ${p.description}`.toLowerCase();
		assert.equal(combinedText.includes("100% organic"), false);
		assert.equal(combinedText.includes("lab-tested"), false);
		assert.equal(combinedText.includes("ল্যাব-টেস্টেড"), false);

		const effStatus = computeEffectiveAvailabilityStatus(
			{
				availabilityStatus: p.availabilityStatus,
				seasonEndsAt: p.seasonEndsAt ?? null,
			},
			now,
		);
		const totalStock = p.variants.reduce((s, v) => s + v.stock, 0);
		const orderable = canOrderProductByAvailability(
			{
				availabilityStatus: p.availabilityStatus,
				seasonEndsAt: p.seasonEndsAt ?? null,
				stock: totalStock,
				preOrderRemaining: p.preOrderRemaining ?? null,
			},
			now,
		);

		if (p.categorySlug === "mango") {
			assert.ok(
				effStatus === AvailabilityStatus.OUT_OF_SEASON ||
					effStatus === AvailabilityStatus.COMING_SOON,
				`Mango ${p.slug} must be OUT_OF_SEASON or COMING_SOON in Dec, got ${effStatus}`,
			);
			assert.equal(
				orderable,
				false,
				`Mango ${p.slug} must not be orderable off-season`,
			);
		} else {
			assert.ok(
				effStatus === AvailabilityStatus.AVAILABLE ||
					effStatus === AvailabilityStatus.PRE_ORDER,
				`Winter/year-round ${p.slug} must be AVAILABLE or PRE_ORDER`,
			);
			assert.equal(orderable, true, `${p.slug} should be orderable`);
		}

		for (const v of p.variants) {
			assert.equal(skuSet.has(v.sku), false, `Duplicate SKU ${v.sku}`);
			skuSet.add(v.sku);
			const key = `${p.slug}:${v.sku}`;
			variantMap.set(key, {
				id: key,
				price: v.price,
				salePrice: v.salePrice,
				stock: v.stock,
			});
		}

		if (p.priceTiers && p.priceTiers.length > 0) {
			let prevQty = 0;
			let prevPrice = Number.POSITIVE_INFINITY;
			for (const t of p.priceTiers) {
				const v = variantMap.get(`${p.slug}:${t.variantSku}`);
				assert.ok(v, `Missing variant ${t.variantSku} on ${p.slug}`);
				const reg = v.salePrice ?? v.price;
				assert.ok(t.minQty > prevQty, "Tier minQty must strictly increase");
				assert.ok(
					t.unitPrice < reg && t.unitPrice < prevPrice,
					"Tier price must strictly decrease",
				);
				assert.ok(
					t.unitPrice >= Math.round(reg * 0.7),
					"Tier price margin safety",
				);
				prevQty = t.minQty;
				prevPrice = t.unitPrice;
			}

			// Verify real bulk pricing resolver
			const firstTier = p.priceTiers[0];
			const targetVar = variantMap.get(`${p.slug}:${firstTier.variantSku}`);
			assert.ok(targetVar);
			const resolved = resolveUnitPriceWithTier({
				baseUnitPrice: targetVar.salePrice ?? targetVar.price,
				variantId: firstTier.variantSku,
				quantity: firstTier.minQty,
				priceTiers: p.priceTiers.map((t) => ({
					variantId: t.variantSku,
					minQty: t.minQty,
					unitPrice: t.unitPrice,
					labelBn: t.labelBn,
					labelEn: t.labelEn,
					isActive: true,
				})),
				enabled: true,
			});
			assert.equal(resolved.unitPrice, firstTier.unitPrice);
		}
	}

	// Verify bundles via computeBundleSummary
	for (const b of ds.bundles) {
		const bundleItems = b.items.map((item) => {
			const prod = prodMap.get(item.productSlug);
			const variant = variantMap.get(`${item.productSlug}:${item.variantSku}`);
			assert.ok(prod && variant, `Invalid bundle ref in ${b.slug}`);
			return {
				quantity: item.quantity,
				product: {
					id: prod.slug,
					basePrice: variant.price,
					salePrice: variant.salePrice,
					stock: variant.stock,
					isActive: true,
					availabilityStatus: prod.availabilityStatus,
					preOrderRemaining: prod.preOrderRemaining ?? null,
					seasonEndsAt: prod.seasonEndsAt ?? null,
				},
				variant: {
					id: variant.id,
					price: variant.price,
					salePrice: variant.salePrice,
					stock: variant.stock,
					isActive: true,
				},
			};
		});
		const summary = computeBundleSummary(b.bundlePrice, bundleItems, now);
		assert.ok(
			summary.savings > 0,
			`Bundle ${b.slug} savings must be > 0 (regular=${summary.regularTotal}, bundle=${b.bundlePrice})`,
		);
		if (b.slug === "summer-mango-tasting-combo") {
			assert.equal(summary.isOrderable, false);
		} else {
			assert.equal(summary.isOrderable, true);
		}
	}

	// Verify Flash Sales via pickBestFlashSale (1 running, 1 upcoming, 1 ended)
	const flashSalesMapped = ds.flashSales.map((f, idx) => ({
		id: `fs-${idx}`,
		titleBn: f.titleBn,
		titleEn: f.titleEn,
		badgeTextBn: f.badgeTextBn,
		badgeTextEn: f.badgeTextEn,
		productId: f.productSlug ?? null,
		variantId:
			f.productSlug && f.variantSku ? `${f.productSlug}:${f.variantSku}` : null,
		bundleId: f.bundleSlug ?? null,
		discountType: f.discountType,
		discountValue: f.discountValue,
		maxQuantity: f.maxQuantity,
		soldQuantity: f.soldQuantity,
		startsAt: f.startsAt,
		endsAt: f.endsAt,
		isActive: f.isActive,
		sortOrder: f.sortOrder,
	}));

	const runningTarget = variantMap.get("pure-khejur-patali-gur:MB-KPG-1KG");
	assert.ok(runningTarget);
	const runningRes = pickBestFlashSale(
		flashSalesMapped,
		{
			productId: "pure-khejur-patali-gur",
			variantId: "pure-khejur-patali-gur:MB-KPG-1KG",
		},
		runningTarget.salePrice ?? runningTarget.price,
		1,
		now,
	);
	assert.equal(runningRes.applied, true);
	assert.ok(
		runningRes.salePrice < (runningTarget.salePrice ?? runningTarget.price),
	);

	const upcomingRes = pickBestFlashSale(
		flashSalesMapped,
		{
			productId: "sundarban-khalisha-honey",
			variantId: "sundarban-khalisha-honey:MB-SKH-1KG",
		},
		1290,
		1,
		now,
	);
	assert.equal(upcomingRes.applied, false);

	const endedRes = pickBestFlashSale(
		flashSalesMapped,
		{
			productId: "mustard-flower-honey",
			variantId: "mustard-flower-honey:MB-MFH-500G",
		},
		450,
		1,
		now,
	);
	assert.equal(endedRes.applied, false);

	// Verify Buy X Get Y offer math
	for (const offer of ds.offers) {
		const res = calculateLineOffer(
			[
				{
					id: "o-1",
					title: offer.title,
					buyQuantity: offer.buyQuantity,
					freeQuantity: offer.freeQuantity,
					variantId: offer.variantSku ?? null,
					startsAt: null,
					endsAt: null,
					isActive: true,
				},
			],
			offer.variantSku,
			offer.buyQuantity,
		);
		assert.equal(res.freeQuantity, offer.freeQuantity);
	}

	console.log(
		"   All dataset schema, pricing, seasonal, bundle, flash & offer invariants passed!",
	);
}

async function verifyExistingDbReadPaths() {
	console.log(
		"2. Verifying read-only API service queries & banner link alignment...",
	);
	const ds = buildRealCatalogDataset(new Date());
	const newProdSlugs = new Set(ds.products.map((p) => p.slug));
	const newCatSlugs = new Set(ds.categories.map((c) => c.slug));

	const [prodsRes, bundlesRes, flashRes, ordersRes, banners] =
		await Promise.all([
			ProductServices.getPublicProducts({ page: "1", limit: "20" }),
			BundleFlashServices.getPublicBundles({ page: "1", limit: "10" }),
			BundleFlashServices.getPublicFlashSales(),
			OrderServices.getAllOrdersAdmin({ page: "1", limit: "5" }),
			prisma.banner.findMany({ select: { title: true, link: true } }),
		]);

	assert.ok(Array.isArray(prodsRes.data));
	assert.ok(Array.isArray(bundlesRes.items));
	assert.ok(Array.isArray(flashRes.items));
	assert.ok(Array.isArray(ordersRes.data));

	// Verify first existing order detail + public tracking + invoice items load cleanly
	if (ordersRes.data.length > 0) {
		const firstOrder = ordersRes.data[0];
		const [detail, tracked] = await Promise.all([
			OrderServices.getOrderByIdAdmin(firstOrder.id),
			OrderServices.trackOrder({
				phone: firstOrder.phone,
				orderNumber: firstOrder.orderNumber,
				page: 1,
				limit: 10,
			}),
		]);
		assert.equal(detail.order.id, firstOrder.id);
		assert.ok(
			tracked.orders.length >= 1,
			"Order tracking by phone + orderNumber should succeed",
		);
	}

	// Verify existing banners won't point to dead slugs after reseed
	for (const b of banners) {
		if (!b.link) continue;
		if (b.link.startsWith("/products/")) {
			const slug = b.link.replace("/products/", "").replace(/\/$/, "");
			assert.ok(
				newProdSlugs.has(slug),
				`Banner "${b.title}" points to missing product slug "${slug}"`,
			);
		} else if (b.link.startsWith("/categories/")) {
			const slug = b.link.replace("/categories/", "").replace(/\/$/, "");
			assert.ok(
				newCatSlugs.has(slug),
				`Banner "${b.title}" points to missing category slug "${slug}"`,
			);
		}
	}

	console.log(
		`   Existing DB read checks passed (orders=${ordersRes.meta.total}, banners checked=${banners.length}).`,
	);
}

async function main() {
	await verifyDatasetInMemory();
	await verifyExistingDbReadPaths();
	console.log("\nALL CATALOG VERIFICATION CHECKS PASSED.");
}

main()
	.catch((err) => {
		console.error("Verification failed:", err);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
