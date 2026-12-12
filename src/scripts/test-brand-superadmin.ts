import "dotenv/config";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import type http from "node:http";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import {
	contrastRatio,
	deriveThemePalette,
	evaluateThemeContrast,
	isValidHexColor,
} from "../app/module/brand/brand.color";
import {
	DEFAULT_BRAND_FEATURES,
	DEFAULT_SITE_BRAND,
	DEFAULT_THEME_PALETTE,
} from "../app/module/brand/brand.defaults";
import {
	BrandServices,
	invalidateBrandCache,
} from "../app/module/brand/brand.service";
import { buildTelegramOrderMessage } from "../app/module/notification/telegram.service";
import { buildTextMessageBody } from "../app/module/notification/whatsapp.service";
import { validateRasterImageBuffer } from "../app/utils/imageValidator";
import {
	consumeRecoveryCode,
	decodeBase32,
	decryptTotpSecret,
	encryptTotpSecret,
	generateBase32Secret,
	generateRecoveryCodes,
	generateTotpCode,
	verifyTotpCode,
	verifyTotpWithStep,
} from "../app/utils/totp";
import { Role } from "../generated/prisma/enums";

function makeTinyPngBuffer(width = 16, height = 16): Buffer {
	const buf = Buffer.alloc(32);
	buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
	buf.writeUInt32BE(13, 8);
	buf.write("IHDR", 12, "ascii");
	buf.writeUInt32BE(width, 16);
	buf.writeUInt32BE(height, 20);
	return buf;
}

function testPureUnits() {
	console.log("Running Brand & Super Admin unit tests...");

	// 1. Hex validation
	assert.equal(isValidHexColor("#0A7D35"), true);
	assert.equal(isValidHexColor("#ffffff"), true);
	assert.equal(isValidHexColor("#fff"), false);
	assert.equal(isValidHexColor("red"), false);
	assert.equal(isValidHexColor("url(javascript:alert(1))"), false);
	assert.equal(isValidHexColor("expression(1)"), false);

	// 2. Deterministic derived palette matching Mishtibag defaults
	const derivedDefault = deriveThemePalette(DEFAULT_THEME_PALETTE);
	assert.equal(derivedDefault.primaryHover, "#076A2C");
	assert.equal(derivedDefault.primaryMid, "#2B9044");
	assert.equal(derivedDefault.secondary, "#E9F7E6");
	assert.equal(derivedDefault.mintAccent, "#CBF9CC");
	assert.equal(derivedDefault.headerTint, "#D8EFD1");
	assert.equal(derivedDefault.accentTint, "#FEF7E6");
	assert.equal(derivedDefault.dangerTint, "#FDECEE");
	assert.equal(derivedDefault.dangerBorder, "#F6C9CD");
	assert.equal(derivedDefault.textDisabled, "#98A39A");

	const d1 = deriveThemePalette({
		...DEFAULT_THEME_PALETTE,
		primary: "#1D4ED8",
		primaryHover: undefined,
	});
	const d2 = deriveThemePalette({
		...DEFAULT_THEME_PALETTE,
		primary: "#1D4ED8",
		primaryHover: undefined,
	});
	assert.deepEqual(d1, d2);
	assert.notEqual(d1.primaryHover, "#1D4ED8");

	// 3. Contrast calculations
	assert.ok(contrastRatio("#FFFFFF", "#0A7D35") >= 4.5);
	assert.ok(contrastRatio("#FFFF00", "#FFFFFF") < 2.0);
	assert.equal(evaluateThemeContrast(DEFAULT_THEME_PALETTE).valid, true);
	const badContrast = evaluateThemeContrast({
		...DEFAULT_THEME_PALETTE,
		primary: "#CCCCCC",
	});
	assert.equal(badContrast.valid, false);
	assert.ok(badContrast.failures.length >= 1);
	assert.ok(badContrast.failures[0].suggestedFix);

	// 4. Image validation
	assert.equal(
		validateRasterImageBuffer(
			Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
			"logo",
		).ok,
		false,
	);
	assert.equal(
		validateRasterImageBuffer(makeTinyPngBuffer(600, 600), "favicon").ok,
		false,
	);
	assert.equal(
		validateRasterImageBuffer(makeTinyPngBuffer(128, 128), "logo").ok,
		true,
	);

	// 5. RFC 6238 SHA-1 Test Vectors (seed = "12345678901234567890" = base32 "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")
	const rfcSeedBase32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
	assert.equal(
		decodeBase32(`${rfcSeedBase32}====`).toString("utf8"),
		"12345678901234567890",
	);
	assert.equal(generateTotpCode(rfcSeedBase32, 59 * 1000), "287082");
	// Leading-zero check from RFC 6238 (t=1111111109 => 07081804 -> 081804)
	assert.equal(generateTotpCode(rfcSeedBase32, 1111111109 * 1000), "081804");
	assert.equal(generateTotpCode(rfcSeedBase32, 1234567890 * 1000), "005924");

	// +/- 1 step window & step-2 rejection & replay prevention
	const tBase = 1_700_000_010_000;
	const codeAtZero = generateTotpCode(rfcSeedBase32, tBase, 30, 0);
	const codePlus1 = generateTotpCode(rfcSeedBase32, tBase, 30, 1);
	const codePlus2 = generateTotpCode(rfcSeedBase32, tBase, 30, 2);
	const stepAtZero = Math.floor(tBase / 1000 / 30);

	assert.equal(verifyTotpCode(rfcSeedBase32, codeAtZero, tBase, 1), true);
	assert.equal(verifyTotpCode(rfcSeedBase32, codePlus1, tBase, 1), true);
	assert.equal(verifyTotpCode(rfcSeedBase32, codePlus2, tBase, 1), false);

	const replayDenied = verifyTotpWithStep(
		rfcSeedBase32,
		codeAtZero,
		tBase,
		1,
		stepAtZero,
	);
	assert.equal(replayDenied.valid, false);

	// 6. AES-256-GCM encryption uses unique IVs and round-trips
	const key = crypto.randomBytes(32);
	const secret = generateBase32Secret();
	const enc1 = encryptTotpSecret(secret, key);
	const enc2 = encryptTotpSecret(secret, key);
	assert.ok(enc1.startsWith("enc:v1:"));
	assert.notEqual(enc1, enc2, "Encryption must never reuse IV");
	assert.equal(decryptTotpSecret(enc1, key), secret);
	assert.equal(decryptTotpSecret(enc2, key), secret);

	// 7. Single-use hashed recovery codes
	const rec = generateRecoveryCodes(8);
	assert.equal(rec.plainCodes.length, 8);
	const firstUse = consumeRecoveryCode(rec.entries, rec.plainCodes[0]);
	assert.equal(firstUse.matched, true);
	const secondUse = consumeRecoveryCode(
		firstUse.updatedEntries,
		rec.plainCodes[0],
	);
	assert.equal(secondUse.matched, false);

	// 8. Secret separation check
	assert.notEqual(
		config.super_admin.jwt_access_secret,
		config.jwt_access_secret,
	);
	assert.notEqual(
		config.super_admin.jwt_refresh_secret,
		config.jwt_refresh_secret,
	);

	// 9. Dynamic brand name inside message builders
	const sampleOrder = {
		id: "ord-1",
		orderNumber: "MB-2026-00001",
		customerName: "Test",
		phone: "01700000000",
		districtName: "ঢাকা",
		thanaName: "ধানমন্ডি",
		subtotal: 500,
		discount: 0,
		deliveryCharge: 80,
		grandTotal: 580,
		paymentMethod: "COD" as const,
		items: [{ productNameBn: "আম", quantity: 1, freeQuantity: 0 }],
	};
	assert.ok(
		buildTextMessageBody(sampleOrder, false, "রসগোল্লা").includes("রসগোল্লা"),
	);
	assert.ok(
		buildTelegramOrderMessage(sampleOrder, { shopName: "স্বাদঘর" }).includes(
			"স্বাদঘর",
		),
	);

	console.log("✓ Unit tests passed.");
}

async function testEndpointAndSecurityIntegration() {
	console.log("Running hardened Super Admin & Site Mode HTTP tests...");
	const ts = Date.now();
	const testStart = new Date(ts - 2000);
	const existingBrand = await prisma.siteBrand.findUnique({ where: { id: 1 } });

	const adminEmail = `test-admin-${ts}@mishtibag.test`;
	const saEmail = `test-sa-${ts}@mishtibag.test`;
	const saPass1 = `Strong#Owner1!${ts}`;
	const saPass2 = `Strong#Owner2!${ts}`;
	const adminPass = `Admin#Test1!${ts}`;

	// Create isolated Admin + Customer accounts
	const adminUser = await prisma.user.create({
		data: {
			name: "Test Shop Admin",
			email: adminEmail,
			password: await bcrypt.hash(adminPass, 6),
			role: Role.ADMIN,
		},
	});
	const custUser = await prisma.user.create({
		data: {
			name: "Test Customer",
			email: `cust-${ts}@mishtibag.test`,
			password: await bcrypt.hash(adminPass, 6),
			role: Role.CUSTOMER,
		},
	});

	// 1. Test super-admin:create CLI (reject weak, create strong, refuse duplicate, allow --rotate-password)
	let weakRejected = false;
	try {
		execFileSync(
			"npx",
			[
				"tsx",
				"src/scripts/create-super-admin.ts",
				"--email",
				saEmail,
				"--password",
				"weak123",
			],
			{ env: process.env, stdio: "pipe" },
		);
	} catch {
		weakRejected = true;
	}
	assert.equal(weakRejected, true, "Weak password must be rejected");

	const cliCreateOut = execFileSync(
		"npx",
		[
			"tsx",
			"src/scripts/create-super-admin.ts",
			"--email",
			saEmail,
			"--name",
			"Owner Test",
			"--password",
			saPass1,
		],
		{ env: process.env, encoding: "utf8" },
	);
	assert.ok(!cliCreateOut.includes(saPass1), "CLI must never print password");

	let duplicateRejected = false;
	try {
		execFileSync(
			"npx",
			[
				"tsx",
				"src/scripts/create-super-admin.ts",
				"--email",
				saEmail,
				"--password",
				saPass2,
			],
			{ env: process.env, stdio: "pipe" },
		);
	} catch {
		duplicateRejected = true;
	}
	assert.equal(
		duplicateRejected,
		true,
		"Second run without --rotate-password must be refused",
	);

	execFileSync(
		"npx",
		[
			"tsx",
			"src/scripts/create-super-admin.ts",
			"--email",
			saEmail,
			"--password",
			saPass2,
			"--rotate-password",
		],
		{ env: process.env, stdio: "pipe" },
	);

	const saUser = await prisma.user.findUnique({ where: { email: saEmail } });
	assert.ok(saUser);

	const server = await new Promise<http.Server>((resolve) => {
		const s = app.listen(0, "127.0.0.1", () => {
			s.keepAliveTimeout = 30_000;
			resolve(s);
		});
	});
	const addr = server.address() as { port: number };
	const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

	const adminToken = jwt.sign(
		{
			userId: adminUser.id,
			email: adminUser.email,
			name: adminUser.name,
			role: Role.ADMIN,
		},
		config.jwt_access_secret,
		{ expiresIn: "15m" },
	);
	const customerToken = jwt.sign(
		{
			userId: custUser.id,
			email: custUser.email,
			name: custUser.name,
			role: Role.CUSTOMER,
		},
		config.jwt_access_secret,
		{ expiresIn: "15m" },
	);

	try {
		// 2. Super Admin rejected on public /auth/login
		const wrongSurfaceLogin = await fetch(`${baseUrl}/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email: saEmail, password: saPass2 }),
		});
		assert.equal(wrongSurfaceLogin.status, 401);

		// 3. First-login 2FA enrollment flow (cannot skip enrollment)
		const firstLogin = await fetch(`${baseUrl}/super-admin/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email: saEmail, password: saPass2 }),
		});
		assert.equal(firstLogin.status, 200);
		const firstJson = (await firstLogin.json()) as {
			data: { requires2faEnrollment: boolean; enrollmentToken: string };
		};
		assert.equal(firstJson.data.requires2faEnrollment, true);
		const enrollToken = firstJson.data.enrollmentToken;

		// Enrollment token CANNOT access /super-admin/brand (returns masked 404)
		const blockedBeforeEnroll = await fetch(`${baseUrl}/super-admin/brand`, {
			headers: { Authorization: `Bearer ${enrollToken}` },
		});
		assert.equal(blockedBeforeEnroll.status, 404);

		const setupRes = await fetch(`${baseUrl}/super-admin/auth/2fa/setup`, {
			method: "POST",
			headers: { Authorization: `Bearer ${enrollToken}` },
		});
		assert.equal(setupRes.status, 200);
		const setupJson = (await setupRes.json()) as {
			data: { secret: string; otpAuthUri: string };
		};
		assert.ok(setupJson.data.otpAuthUri.includes("otpauth://totp/"));

		// Verify DB secret is encrypted (not plaintext base32)
		const dbSaAfterSetup = await prisma.user.findUnique({
			where: { id: saUser.id },
		});
		assert.ok(dbSaAfterSetup?.twoFactorSecret?.startsWith("enc:v1:"));

		const totpSecret = setupJson.data.secret;
		const enrollCode = generateTotpCode(totpSecret, Date.now());
		const enableRes = await fetch(`${baseUrl}/super-admin/auth/2fa/enable`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${enrollToken}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ code: enrollCode }),
		});
		assert.equal(enableRes.status, 200);
		const enableJson = (await enableRes.json()) as {
			data: {
				twoFactorEnabled: boolean;
				recoveryCodes: string[];
				accessToken: string;
				refreshToken: string;
			};
		};
		assert.equal(enableJson.data.twoFactorEnabled, true);
		assert.equal(enableJson.data.recoveryCodes.length, 8);
		let superToken = enableJson.data.accessToken;
		let superRefresh = enableJson.data.refreshToken;

		// Repeat 2FA setup while already enabled MUST be rejected (409)
		const repeatSetup = await fetch(`${baseUrl}/super-admin/auth/2fa/setup`, {
			method: "POST",
			headers: { Authorization: `Bearer ${superToken}` },
		});
		assert.equal(repeatSetup.status, 409);

		// 4. Refresh token rotation: first refresh succeeds, reusing old refreshToken returns 404
		const ref1 = await fetch(`${baseUrl}/super-admin/auth/refresh`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ refreshToken: superRefresh }),
		});
		assert.equal(ref1.status, 200);
		const ref1Json = (await ref1.json()) as {
			data: { accessToken: string; refreshToken: string };
		};
		const oldRefresh = superRefresh;
		superToken = ref1Json.data.accessToken;
		superRefresh = ref1Json.data.refreshToken;

		const reuseOldRefresh = await fetch(`${baseUrl}/super-admin/auth/refresh`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ refreshToken: oldRefresh }),
		});
		assert.equal(reuseOldRefresh.status, 404);

		// 5. Recovery code single-use login & replay protection
		const loginStep1 = await fetch(`${baseUrl}/super-admin/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email: saEmail, password: saPass2 }),
		});
		assert.equal(
			((await loginStep1.json()) as { data: { requires2fa: boolean } }).data
				.requires2fa,
			true,
		);

		const recCode = enableJson.data.recoveryCodes[0];
		const recLoginOk = await fetch(`${baseUrl}/super-admin/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				email: saEmail,
				password: saPass2,
				recoveryCode: recCode,
			}),
		});
		assert.equal(recLoginOk.status, 200);
		const recLoginJson = (await recLoginOk.json()) as {
			data: { accessToken: string; refreshToken: string };
		};
		superToken = recLoginJson.data.accessToken;
		superRefresh = recLoginJson.data.refreshToken;

		// Reusing same recovery code must fail
		const recReplay = await fetch(`${baseUrl}/super-admin/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				email: saEmail,
				password: saPass2,
				recoveryCode: recCode,
			}),
		});
		assert.equal(recReplay.status, 401);

		// 6. Strict 404 masking across unauth / ADMIN / CUSTOMER / wrong method / tampered token + audit logged
		const unknownRes = await fetch(`${baseUrl}/does-not-exist-${ts}`);
		assert.equal(unknownRes.status, 404);
		const unknownJson = (await unknownRes.json()) as { message: string };

		for (const check of [
			{ path: "/super-admin/brand", method: "GET", headers: undefined },
			{
				path: "/super-admin/brand",
				method: "POST",
				headers: { Authorization: `Bearer ${adminToken}` },
			},
			{
				path: "/super-admin/site/mode",
				method: "PUT",
				headers: { Authorization: `Bearer ${adminToken}` },
			},
			{
				path: "/super-admin/audit-logs",
				method: "GET",
				headers: { Authorization: `Bearer ${customerToken}` },
			},
			{
				path: "/super-admin/auth/refresh",
				method: "POST",
				headers: { Authorization: `Bearer ${adminToken}` },
			},
			{
				path: "/super-admin/brand",
				method: "GET",
				headers: { Authorization: "Bearer malformed.token.value" },
			},
		]) {
			const r = await fetch(`${baseUrl}${check.path}`, {
				method: check.method,
				headers: check.headers,
			});
			assert.equal(r.status, 404);
			const j = (await r.json()) as { message: string };
			assert.equal(j.message, unknownJson.message);
		}

		// SUPER_ADMIN token must NOT access normal admin routes (e.g. orders, dashboard, reports)
		const saBlockedAdminOrders = await fetch(`${baseUrl}/orders/admin/all`, {
			headers: { Authorization: `Bearer ${superToken}` },
		});
		assert.equal(saBlockedAdminOrders.status, 401);
		const saBlockedDashboard = await fetch(`${baseUrl}/analytics/dashboard`, {
			headers: { Authorization: `Bearer ${superToken}` },
		});
		assert.equal(saBlockedDashboard.status, 401);

		// 7. Meta Pixel dual access (ADMIN = 200, SUPER_ADMIN = 200, CUSTOMER = 403, unauth = 401)
		const pixelAdmin = await fetch(`${baseUrl}/admin/tracking/meta/status`, {
			headers: { Authorization: `Bearer ${adminToken}` },
		});
		assert.equal(pixelAdmin.status, 200);
		const pixelSa = await fetch(`${baseUrl}/admin/tracking/meta/status`, {
			headers: { Authorization: `Bearer ${superToken}` },
		});
		assert.equal(pixelSa.status, 200);
		const pixelCust = await fetch(`${baseUrl}/admin/tracking/meta/status`, {
			headers: { Authorization: `Bearer ${customerToken}` },
		});
		assert.equal(pixelCust.status, 403);
		const pixelAnon = await fetch(`${baseUrl}/admin/tracking/meta/status`);
		assert.equal(pixelAnon.status, 401);

		// 8. Site Mode switch (requires typed SUSPEND confirmation, strips HTML, keeps internalReason private)
		const noConfirmSuspend = await fetch(`${baseUrl}/super-admin/site/mode`, {
			method: "PUT",
			headers: {
				Authorization: `Bearer ${superToken}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ mode: "SUSPENDED", confirmText: "NO" }),
		});
		assert.equal(noConfirmSuspend.status, 400);

		const suspendOk = await fetch(`${baseUrl}/super-admin/site/mode`, {
			method: "PUT",
			headers: {
				Authorization: `Bearer ${superToken}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				mode: "SUSPENDED",
				confirmText: "SUSPEND",
				title: "<b>বন্ধ আছে</b>",
				titleEn: "<script>alert(1)</script>Store Offline",
				message: "শীঘ্রই ফিরছি",
				messageEn: "Back soon",
				internalReason: "SECRET_INTERNAL_OWNER_NOTE",
			}),
		});
		assert.equal(suspendOk.status, 200);

		const pubStatus = await fetch(`${baseUrl}/site/status`);
		assert.equal(pubStatus.status, 200);
		assert.ok(pubStatus.headers.get("cache-control")?.includes("max-age=5"));
		const pubStatusText = await pubStatus.text();
		assert.ok(!pubStatusText.includes("<b>"));
		assert.ok(!pubStatusText.includes("<script>"));
		assert.ok(!pubStatusText.includes("SECRET_INTERNAL_OWNER_NOTE"));
		const pubStatusJson = JSON.parse(pubStatusText) as {
			data: { mode: string; suspended: boolean; title: string };
		};
		assert.equal(pubStatusJson.data.mode, "SUSPENDED");
		assert.equal(pubStatusJson.data.suspended, true);
		assert.equal(pubStatusJson.data.title, "বন্ধ আছে");

		// 9. Table-driven siteGate checks while SUSPENDED (with CORS header check!)
		const clientOrigin = config.frontend_url[0];
		for (const blockedPath of [
			"/products",
			"/products/",
			"/products//",
			"/PRODUCTS",
			"/categories",
			"/offers",
			"/locations/districts",
			"/delivery/zones",
			"/settings",
			"/banners",
			"/testimonials",
			"/orders/track?orderNumber=MB-2026-00001",
		]) {
			const res = await fetch(`${baseUrl}${blockedPath}`, {
				headers: { Origin: clientOrigin },
			});
			assert.equal(res.status, 503, `Expected 503 on ${blockedPath}`);
			assert.equal(
				res.headers.get("access-control-allow-origin"),
				clientOrigin,
				`Expected CORS header on 503 for ${blockedPath}`,
			);
			const body = (await res.json()) as { code: string; title: string };
			assert.equal(body.code, "SITE_SUSPENDED");
			assert.ok(body.title);
		}

		// Customer login blocked while SUSPENDED
		const custLoginSusp = await fetch(`${baseUrl}/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email: custUser.email, password: adminPass }),
		});
		assert.equal(custLoginSusp.status, 503);

		// Shop Admin endpoints + login + shared routes with valid ADMIN token keep working!
		const adminLoginOk = await fetch(`${baseUrl}/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email: adminEmail, password: adminPass }),
		});
		assert.equal(adminLoginOk.status, 200);

		const adminSharedSettings = await fetch(`${baseUrl}/settings`, {
			headers: { Authorization: `Bearer ${adminToken}` },
		});
		assert.equal(adminSharedSettings.status, 200);

		const adminSharedProducts = await fetch(`${baseUrl}/products/admin/all`, {
			headers: { Authorization: `Bearer ${adminToken}` },
		});
		assert.equal(adminSharedProducts.status, 200);

		const healthRes = await fetch(`${baseUrl}/health`);
		assert.equal(healthRes.status, 200);

		const unknownWhileSusp = await fetch(`${baseUrl}/unknown-route-${ts}`);
		assert.equal(unknownWhileSusp.status, 404);

		// 10. Emergency CLI sets site back LIVE cleanly
		execFileSync("npx", ["tsx", "src/scripts/site-mode.ts", "live"], {
			env: process.env,
			stdio: "pipe",
		});
		invalidateBrandCache();
		const restoredLive = await fetch(`${baseUrl}/products`, {
			headers: { Connection: "close" },
		});
		assert.equal(restoredLive.status, 200);

		// 11. Fail-open test when DB read throws inside getSiteStatusFailOpen()
		invalidateBrandCache();
		const origUpsert = prisma.siteBrand.upsert.bind(prisma.siteBrand);
		(prisma.siteBrand as unknown as { upsert: () => Promise<never> }).upsert =
			async () => {
				throw new Error("Simulated DB outage");
			};
		const failOpenStatus = await BrandServices.getSiteStatusFailOpen();
		assert.equal(failOpenStatus.mode, "LIVE");
		assert.equal(failOpenStatus.suspended, false);
		prisma.siteBrand.upsert = origUpsert;

		// 12. Lockout after 5 failed attempts (skip 15min sleep in DB by asserting lockedUntil set, then verify unlock when expired)
		for (let i = 0; i < 5; i++) {
			const badPw = await fetch(`${baseUrl}/super-admin/auth/login`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ email: saEmail, password: "WrongPassword#123" }),
			});
			assert.equal(badPw.status, 401);
		}
		const dbLocked = await prisma.user.findUnique({ where: { id: saUser.id } });
		assert.ok(dbLocked?.lockedUntil && dbLocked.lockedUntil > new Date());

		// Even right password fails while lockedUntil is active
		const lockedAttempt = await fetch(`${baseUrl}/super-admin/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				email: saEmail,
				password: saPass2,
				totpCode: generateTotpCode(totpSecret, Date.now() + 60_000),
			}),
		});
		assert.equal(lockedAttempt.status, 401);

		// Expire lock cleanly and verify unlock works
		await prisma.user.update({
			where: { id: saUser.id },
			data: { lockedUntil: new Date(Date.now() - 1000) },
		});
		const unlockedOk = await fetch(`${baseUrl}/super-admin/auth/login`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				email: saEmail,
				password: saPass2,
				totpCode: generateTotpCode(totpSecret, Date.now() + 30_000),
			}),
		});
		assert.equal(unlockedOk.status, 200);
		superToken = (
			(await unlockedOk.json()) as { data: { accessToken: string } }
		).data.accessToken;

		const auditLogs = await fetch(`${baseUrl}/super-admin/audit-logs`, {
			headers: { Authorization: `Bearer ${superToken}` },
		});
		assert.equal(auditLogs.status, 200);
		const auditJson = (await auditLogs.json()) as {
			data: Array<{ action: string }>;
		};
		assert.ok(
			auditJson.data.some(
				(a) => a.action === "SUPER_ADMIN_UNAUTHORIZED_ATTEMPT",
			),
		);
		assert.ok(
			auditJson.data.some((a) => a.action === "SUPER_ADMIN_LOGIN_LOCKED_OUT"),
		);
		assert.ok(auditJson.data.some((a) => a.action === "SITE_MODE_SUSPENDED"));

		console.log("✓ Endpoint & security integration tests passed.");
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()));

		await prisma.auditLog.deleteMany({
			where: { createdAt: { gte: testStart } },
		});
		await prisma.siteBrandVersion.deleteMany({
			where: { createdAt: { gte: testStart } },
		});
		await prisma.user.deleteMany({
			where: { id: { in: [adminUser.id, custUser.id, saUser.id] } },
		});

		if (existingBrand) {
			await prisma.siteBrand.update({
				where: { id: 1 },
				data: {
					version: existingBrand.version,
					siteEnabled: existingBrand.siteEnabled,
					suspendedTitle: existingBrand.suspendedTitle,
					suspendedTitleEn: existingBrand.suspendedTitleEn,
					suspendedMessage: existingBrand.suspendedMessage,
					suspendedMessageEn: existingBrand.suspendedMessageEn,
					suspendedReason: existingBrand.suspendedReason,
					suspendedUpdatedAt: existingBrand.suspendedUpdatedAt,
					shopName: existingBrand.shopName,
					shopNameEn: existingBrand.shopNameEn,
					tagline: existingBrand.tagline,
					taglineEn: existingBrand.taglineEn,
					logoUrl: existingBrand.logoUrl,
					logoAlt: existingBrand.logoAlt,
					logoAltEn: existingBrand.logoAltEn,
					faviconUrl: existingBrand.faviconUrl,
					ogImageUrl: existingBrand.ogImageUrl,
					phone: existingBrand.phone,
					whatsappNumber: existingBrand.whatsappNumber,
					email: existingBrand.email,
					address: existingBrand.address,
					addressEn: existingBrand.addressEn,
					facebookUrl: existingBrand.facebookUrl,
					instagramUrl: existingBrand.instagramUrl,
					youtubeUrl: existingBrand.youtubeUrl,
					tiktokUrl: existingBrand.tiktokUrl,
					theme: existingBrand.theme as object,
					radius: existingBrand.radius,
					buttonStyle: existingBrand.buttonStyle,
					headerStyle: existingBrand.headerStyle,
					features: existingBrand.features as object,
					draftConfig: existingBrand.draftConfig as object,
					updatedById: existingBrand.updatedById,
					publishedAt: existingBrand.publishedAt,
				},
			});
		} else {
			await prisma.siteBrand.deleteMany({ where: { id: 1 } });
		}
		invalidateBrandCache();
	}
}

async function main() {
	try {
		testPureUnits();
		await testEndpointAndSecurityIntegration();
		console.log("\nALL SUPER ADMIN & SITE MODE HARDENING TESTS PASSED.");
	} finally {
		await prisma.$disconnect();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
