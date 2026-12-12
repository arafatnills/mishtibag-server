import "dotenv/config";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type http from "node:http";
import app from "../app";
import { prisma } from "../app/lib/prisma";
import { invalidateBrandCache } from "../app/module/brand/brand.service";
import { OgServices } from "../app/module/og/og.service";

function testPureUnits() {
	console.log("1. Running pure OG utility unit tests...");

	// XSS & attribute escaping
	const evil = `Mango "Sweet" & 'Pure' <script>alert(1)</script>`;
	const escaped = OgServices.escapeHtml(evil);
	assert.ok(!escaped.includes("<script>"));
	assert.ok(!escaped.includes('"'));
	assert.ok(escaped.includes("&quot;"));
	assert.ok(escaped.includes("&#39;"));
	assert.ok(escaped.includes("&amp;"));

	// HTML stripping & length clamping
	const htmlDesc = `<p><b>খাঁটি আম</b> ও <i>প্রাকৃতিক স্বাদ</i><script>steal()</script></p> ${"সুস্বাদু ".repeat(30)}`;
	const plain = OgServices.stripHtmlAndClamp(htmlDesc, 160);
	assert.ok(!plain.includes("<p>"));
	assert.ok(!plain.includes("<script>"));
	assert.ok(!plain.includes("steal()"));
	assert.ok(plain.includes("খাঁটি আম"));
	assert.ok(plain.length <= 160);

	// URL resolution to absolute https://
	assert.equal(
		OgServices.toAbsoluteHttpsUrl(
			"/logo.png",
			"https://mishtibag-client.vercel.app",
		),
		"https://mishtibag-client.vercel.app/logo.png",
	);
	assert.equal(
		OgServices.toAbsoluteHttpsUrl(
			"http://res.cloudinary.com/demo/image/upload/v1/a.webp",
			"http://localhost:3000",
		),
		"https://res.cloudinary.com/demo/image/upload/v1/a.webp",
	);
	assert.equal(
		OgServices.resolveCanonicalClientOrigin("http://localhost:3000"),
		"https://mishtibag-client.vercel.app",
	);

	// Cloudinary transformation injection & replacement
	assert.equal(
		OgServices.transformCloudinaryOgImage(
			"https://res.cloudinary.com/demo/image/upload/v1712345678/mishtibag/mango.webp",
		),
		"https://res.cloudinary.com/demo/image/upload/f_jpg,q_auto:good,w_1200,h_630,c_pad,b_auto/v1712345678/mishtibag/mango.webp",
	);
	assert.equal(
		OgServices.transformCloudinaryOgImage(
			"https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_800/v1712345678/mishtibag/gur.png",
		),
		"https://res.cloudinary.com/demo/image/upload/f_jpg,q_auto:good,w_1200,h_630,c_pad,b_auto/v1712345678/mishtibag/gur.png",
	);
	assert.equal(
		OgServices.transformCloudinaryOgImage(
			"https://mishtibag-client.vercel.app/logo.png",
		),
		"https://mishtibag-client.vercel.app/logo.png",
	);

	console.log("   Pure OG utility tests passed.");
}

async function testEndpointIntegration() {
	console.log("2. Running OG endpoint HTTP integration tests...");

	const existingBrand = await prisma.siteBrand.findUnique({ where: { id: 1 } });
	const runSuffix = crypto.randomUUID().slice(0, 8);
	const catSlug = `og-test-cat-${runSuffix}`;
	const activeSlug = `og-test-mango-${runSuffix}`;
	const noImgSlug = `og-test-noimg-${runSuffix}`;
	const draftSlug = `og-test-draft-${runSuffix}`;

	const category = await prisma.category.create({
		data: {
			nameBn: "অস্থায়ী ক্যাটাগরি",
			nameEn: "OG Test Category",
			slug: catSlug,
			isActive: true,
		},
	});

	const activeProduct = await prisma.product.create({
		data: {
			nameBn: "রাজশাহীর হিমসাগর আম",
			nameEn: "Rajshahi Himsagar Mango",
			slug: activeSlug,
			shortDescription:
				'<p>১০০% ফরমালিনমুক্ত <strong>তাজা আম</strong></p><script>alert("xss")</script>',
			description: "সরাসরি বাগান থেকে সংগ্রহ করা আম",
			basePrice: 1400,
			salePrice: 1250,
			effectivePrice: 1250,
			stock: 20,
			isActive: true,
			categoryId: category.id,
			images: {
				create: [
					{
						url: "http://res.cloudinary.com/mishtibag-test/image/upload/f_auto,q_auto,w_800/v1710000001/mishtibag/himsagar.webp",
						alt: "হিমসাগর আম ছবি",
						sortOrder: 0,
					},
				],
			},
		},
	});

	await prisma.product.create({
		data: {
			nameBn: `টেস্ট "XSS" <img src=x onerror=alert(1)> পণ্য`,
			nameEn: "XSS Test Product",
			slug: noImgSlug,
			shortDescription: `<b>বিশুদ্ধ</b> মধু "অফার" & 'সেরা'`,
			description: "খাঁটি মধু",
			basePrice: 800,
			effectivePrice: 800,
			stock: 10,
			isActive: true,
			categoryId: category.id,
		},
	});

	await prisma.product.create({
		data: {
			nameBn: "গোপন ড্রাফট পণ্য",
			nameEn: "Secret Unpublished Product",
			slug: draftSlug,
			shortDescription: "Should never leak",
			description: "Hidden draft",
			basePrice: 999,
			effectivePrice: 999,
			stock: 5,
			isActive: false,
			categoryId: category.id,
		},
	});

	let server: http.Server | null = null;
	try {
		server = await new Promise<http.Server>((resolve) => {
			const s = app.listen(0, "127.0.0.1", () => resolve(s));
		});
		const addr = server.address();
		assert.ok(addr && typeof addr !== "string");
		const baseUrl = `http://127.0.0.1:${addr.port}`;

		// Ensure site is LIVE first
		await prisma.siteBrand.updateMany({
			where: { id: 1 },
			data: { siteEnabled: true },
		});
		invalidateBrandCache();

		// A. Standard slug preview with Facebook crawler UA
		const resFb = await fetch(`${baseUrl}/og/product/${activeSlug}`, {
			headers: { "User-Agent": "facebookexternalhit/1.1" },
		});
		assert.equal(resFb.status, 200);
		assert.ok(
			resFb.headers.get("content-type")?.includes("text/html"),
			"Expected HTML response",
		);
		const htmlFb = await resFb.text();
		assert.ok(htmlFb.includes('<meta property="og:type" content="product" />'));
		assert.ok(htmlFb.includes("রাজশাহীর হিমসাগর আম"));
		assert.ok(htmlFb.includes("৳1250"));
		assert.ok(htmlFb.includes("১০০% ফরমালিনমুক্ত তাজা আম"));
		assert.ok(!htmlFb.includes("<script>alert"));
		assert.ok(
			htmlFb.includes(
				"https://res.cloudinary.com/mishtibag-test/image/upload/f_jpg,q_auto:good,w_1200,h_630,c_pad,b_auto/v1710000001/mishtibag/himsagar.webp",
			),
		);
		assert.ok(
			htmlFb.includes('<meta property="og:image:width" content="1200" />'),
		);
		assert.ok(
			htmlFb.includes('<meta property="og:image:height" content="630" />'),
		);
		assert.ok(
			htmlFb.includes(
				'<meta name="twitter:card" content="summary_large_image" />',
			),
		);
		assert.ok(htmlFb.includes(`/products/${activeSlug}/`));

		// B. WhatsApp UA + trailing tracking query params (fbclid & utm)
		const resWa = await fetch(
			`${baseUrl}/og/product/${activeSlug}?fbclid=IwAR_test_123&utm_source=whatsapp`,
			{
				headers: { "User-Agent": "WhatsApp/2.23.20.0 A" },
			},
		);
		assert.equal(resWa.status, 200);
		const htmlWa = await resWa.text();
		assert.ok(!htmlWa.includes("fbclid="));
		assert.ok(htmlWa.includes(`/products/${activeSlug}/`));

		// C. Lookup by UUID + TelegramBot UA
		const resId = await fetch(`${baseUrl}/og/product/${activeProduct.id}`, {
			headers: { "User-Agent": "TelegramBot (like TwitterBot)" },
		});
		assert.equal(resId.status, 200);
		const htmlId = await resId.text();
		assert.ok(htmlId.includes("রাজশাহীর হিমসাগর আম"));

		// D. /og/product/view?slug=<slug>
		const resView = await fetch(
			`${baseUrl}/og/product/view?slug=${encodeURIComponent(activeSlug)}`,
			{
				headers: { "User-Agent": "Twitterbot/1.0" },
			},
		);
		assert.equal(resView.status, 200);
		const htmlView = await resView.text();
		assert.ok(htmlView.includes("রাজশাহীর হিমসাগর আম"));

		// E. Product without image + XSS escaping check
		const resNoImg = await fetch(`${baseUrl}/og/product/${noImgSlug}`, {
			headers: { "User-Agent": "LinkedInBot/1.0" },
		});
		assert.equal(resNoImg.status, 200);
		const htmlNoImg = await resNoImg.text();
		assert.ok(!htmlNoImg.includes("<img src=x"));
		assert.ok(htmlNoImg.includes("&lt;img src=x onerror=alert(1)&gt;"));
		assert.ok(htmlNoImg.includes('property="og:image" content="https://'));
		assert.ok(htmlNoImg.includes("/logo.png"));

		// F. Inactive / Draft product MUST NOT leak -> fallback to website OG
		const resDraft = await fetch(`${baseUrl}/og/product/${draftSlug}`, {
			headers: { "User-Agent": "Discordbot/2.0" },
		});
		assert.equal(resDraft.status, 200);
		const htmlDraft = await resDraft.text();
		assert.ok(!htmlDraft.includes("Secret Unpublished Product"));
		assert.ok(!htmlDraft.includes("গোপন ড্রাফট পণ্য"));
		assert.ok(
			htmlDraft.includes('<meta property="og:type" content="website" />'),
		);

		// G. Missing slug fallback
		const resMissing = await fetch(`${baseUrl}/og/product/does-not-exist-999`, {
			headers: { "User-Agent": "Slackbot-LinkExpanding 1.0" },
		});
		assert.equal(resMissing.status, 200);
		const htmlMissing = await resMissing.text();
		assert.ok(
			htmlMissing.includes('<meta property="og:type" content="website" />'),
		);

		// H. SITE_SUSPENDED mode MUST NOT leak any product info
		await prisma.siteBrand.updateMany({
			where: { id: 1 },
			data: { siteEnabled: false },
		});
		invalidateBrandCache();
		const resSusp = await fetch(`${baseUrl}/og/product/${activeSlug}`, {
			headers: { "User-Agent": "facebookexternalhit/1.1" },
		});
		assert.equal(resSusp.status, 200);
		assert.equal(resSusp.headers.get("cache-control"), "no-store");
		const htmlSusp = await resSusp.text();
		assert.ok(!htmlSusp.includes("রাজশাহীর হিমসাগর আম"));
		assert.ok(!htmlSusp.includes("himsagar.webp"));
		assert.ok(
			htmlSusp.includes('<meta property="og:type" content="website" />'),
		);

		console.log("   All OG endpoint integration tests passed.");
	} finally {
		if (server) {
			await new Promise<void>((resolve) => server?.close(() => resolve()));
		}
		await prisma.product.deleteMany({
			where: { slug: { in: [activeSlug, noImgSlug, draftSlug] } },
		});
		await prisma.category.deleteMany({ where: { slug: catSlug } });
		if (existingBrand) {
			await prisma.siteBrand.updateMany({
				where: { id: 1 },
				data: { siteEnabled: existingBrand.siteEnabled },
			});
		}
		invalidateBrandCache();
	}
}

async function main() {
	try {
		testPureUnits();
		await testEndpointIntegration();
		console.log("\nALL DYNAMIC OG TESTS PASSED.");
	} finally {
		await prisma.$disconnect();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
