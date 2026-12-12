import "dotenv/config";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import jwt from "jsonwebtoken";
import {
	AvailabilityStatus,
	OrderSource,
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
	Role,
} from "../generated/prisma/enums";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import {
	checkAndNotifyLowStockForProducts,
	evaluateLowStockTransition,
} from "../app/module/notification/lowStock.service";
import {
	buildDailySummaryMetrics,
	formatDailySummaryHtml,
	sendDailySummaryReport,
} from "../app/module/notification/summary.service";
import {
	formatCsvRow,
	sanitizeCsvCell,
} from "../app/module/report/report.service";
import { resolveDhakaReportRange } from "../app/module/report/report.validation";

function testPureUnits() {
	console.log(
		"Running unit tests: low-stock state machine, CSV sanitizer, date range...",
	);

	// Low-stock transitions
	const s1 = evaluateLowStockTransition(10, 5, null);
	assert.equal(s1.shouldAlert, false);
	assert.equal(s1.nextIsArmed, true);

	const s2 = evaluateLowStockTransition(5, 5, { isArmed: true });
	assert.equal(s2.shouldAlert, true);
	assert.equal(s2.nextIsArmed, false);

	const s3 = evaluateLowStockTransition(3, 5, { isArmed: false });
	assert.equal(
		s3.shouldAlert,
		false,
		"Must NOT re-alert while still below threshold",
	);
	assert.equal(s3.nextIsArmed, false);

	const s4 = evaluateLowStockTransition(8, 5, { isArmed: false });
	assert.equal(s4.shouldAlert, false);
	assert.equal(s4.nextIsArmed, true, "Must re-arm once stock > threshold");

	const s5 = evaluateLowStockTransition(4, 5, { isArmed: true });
	assert.equal(s5.shouldAlert, true, "Must fire again after re-arm");

	// CSV injection & escaping
	assert.equal(sanitizeCsvCell("=CMD('calc')"), "'=CMD('calc')");
	assert.equal(sanitizeCsvCell("+123"), "'+123");
	assert.equal(sanitizeCsvCell("-SUM(A1:A2)"), "'-SUM(A1:A2)");
	assert.equal(sanitizeCsvCell("@IMPORTXML()"), "'@IMPORTXML()");
	assert.equal(sanitizeCsvCell("\t=HYPERLINK()"), "'\t=HYPERLINK()");
	assert.equal(sanitizeCsvCell('Alice, "Bob"'), '"Alice, ""Bob"""');
	assert.equal(sanitizeCsvCell(null), "");
	const csvLine = formatCsvRow(["MB-1", "=HACK()", 'Hello "World", BD']);
	assert.ok(csvLine.includes("'=HACK()"));
	assert.ok(csvLine.endsWith("\r\n"));

	// Dhaka date range validation
	const valid = resolveDhakaReportRange("2026-12-01", "2026-12-10");
	assert.equal(valid.dayCount, 10);
	assert.equal(valid.prevFrom, "2026-11-21");
	assert.equal(valid.prevTo, "2026-11-30");

	assert.throws(() => resolveDhakaReportRange("2026-12-10", "2026-12-01"));
	assert.throws(() => resolveDhakaReportRange("2025-01-01", "2026-12-31")); // > 366 days

	// Daily summary HTML escaping & limit check
	const html = formatDailySummaryHtml({
		date: "2026-12-10",
		previousDate: "2026-12-09",
		totalOrders: 2,
		previousTotalOrders: 1,
		orderDelta: 1,
		salesOrdersCount: 2,
		totalSales: 2000,
		avgOrderValue: 1000,
		codCount: 1,
		codAmount: 1000,
		bkashCount: 1,
		bkashAmount: 1000,
		statusCounts: { CONFIRMED: 2 },
		preOrderCount: 0,
		pendingBkashCount: 1,
		courierBookedToday: 0,
		courierDeliveredCount: 0,
		courierReturnedCount: 0,
		courierAttentionCount: 0,
		abandonedNewCount: 0,
		abandonedRecoveredCount: 0,
		topProducts: [{ nameBn: "<script>আম & মধু</script>", quantity: 3 }],
		topDistricts: [{ name: "ঢাকা <test>", count: 2 }],
		lowStockItems: [{ nameBn: "গুড় & আম", variantName: null, stock: 2 }],
		backup: {
			lastBackupAt: null,
			lastBackupStatus: null,
			isStaleOrMissing: true,
			ageHours: null,
		},
	});
	assert.ok(!html.includes("<script>"));
	assert.ok(html.includes("&lt;script&gt;"));
	assert.ok(html.includes("বিকাশ ভেরিফিকেশন বাকি"));
	assert.ok(html.includes("ব্যাকআপ সতর্কতা"));
	assert.ok(html.length < 4096);
	console.log("✓ Unit checks passed.");
}

function testBackupScriptsDryRun() {
	console.log("Running backup script dry-run tests with mocked tools...");
	const serverRoot = path.resolve(import.meta.dirname, "../..");
	const scriptsDir = path.join(serverRoot, "scripts/backup");

	for (const scriptName of [
		"backup-db.sh",
		"restore-db.sh",
		"verify-backup.sh",
	]) {
		execFileSync("bash", ["-n", path.join(scriptsDir, scriptName)]);
	}

	// Refuse restore into neon.tech without explicit double-confirm
	let restoreRefused = false;
	const dummyFile = path.join(os.tmpdir(), `dummy-${Date.now()}.dump.gpg`);
	fs.writeFileSync(dummyFile, "not-a-real-dump");
	try {
		execFileSync(
			"bash",
			[
				path.join(scriptsDir, "restore-db.sh"),
				dummyFile,
				"postgresql://user:pass@ep-test.us-east-1.aws.neon.tech/neondb",
			],
			{ stdio: "pipe" },
		);
	} catch (err) {
		restoreRefused = true;
		const stderr = String((err as { stderr?: Buffer }).stderr || "");
		assert.ok(
			stderr.includes("REFUSED"),
			`Expected REFUSED message, got: ${stderr}`,
		);
	} finally {
		if (fs.existsSync(dummyFile)) fs.unlinkSync(dummyFile);
	}
	assert.ok(
		restoreRefused,
		"restore-db.sh must refuse neon.tech targets by default",
	);

	// Mock pg_dump & age in temp bin dir to verify pooler stripping, checksum, retention & cleanup
	const mockRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mb-backup-test-"));
	const mockBin = path.join(mockRoot, "bin");
	const mockOut = path.join(mockRoot, "out");
	const capturedUrlFile = path.join(mockRoot, "captured_url.txt");
	fs.mkdirSync(mockBin);

	try {
		const fakePgDump = `#!/usr/bin/env bash
set -e
URL=""
OUT=""
for arg in "$@"; do
  case "$arg" in
    --dbname=*) URL="\${arg#--dbname=}" ;;
    --file=*) OUT="\${arg#--file=}" ;;
  esac
done
printf '%s' "$URL" > "${capturedUrlFile}"
printf 'PGDMP_MOCK_DATA' > "$OUT"
`;
		fs.writeFileSync(path.join(mockBin, "pg_dump"), fakePgDump, {
			mode: 0o755,
		});

		// Pre-populate 8 old daily files to test 7-daily retention pruning
		fs.mkdirSync(mockOut, { recursive: true });
		for (let i = 1; i <= 8; i++) {
			const fname = `mishtibag_2026-12-0${i}_000000.dump.gpg`;
			fs.writeFileSync(path.join(mockOut, fname), "old");
			fs.writeFileSync(path.join(mockOut, `${fname}.sha256`), "old");
		}

		execFileSync(
			"bash",
			[
				path.join(scriptsDir, "backup-db.sh"),
				"--source",
				"test_suite",
				"--output-dir",
				mockOut,
			],
			{
				env: {
					...process.env,
					PATH: `${mockBin}:${process.env.PATH || ""}`,
					DATABASE_URL:
						"postgresql://u:p@ep-abc-xyz-pooler.c-16.us-east-1.aws.neon.tech/neondb?sslmode=require",
					BACKUP_PASSPHRASE: "test-passphrase-value-for-suite",
					BACKUP_AGE_PUBLIC_KEY: "",
					BACKUP_HEARTBEAT_URL: "",
				},
				stdio: "pipe",
			},
		);

		const recordedUrl = fs.readFileSync(capturedUrlFile, "utf8");
		assert.ok(
			!recordedUrl.includes("-pooler."),
			`Expected -pooler removed from host, got: ${recordedUrl}`,
		);
		assert.ok(recordedUrl.includes("ep-abc-xyz.c-16.us-east-1.aws.neon.tech"));

		const artifacts = fs
			.readdirSync(mockOut)
			.filter((n) => n.startsWith("mishtibag_") && n.endsWith(".dump.gpg"));
		assert.equal(
			artifacts.length,
			7,
			"Retention should keep exactly 7 daily backups",
		);
		const unencrypted = fs
			.readdirSync(mockOut)
			.filter((n) => n.endsWith(".dump"));
		assert.equal(unencrypted.length, 0, "Zero unencrypted .dump files allowed");

		// Confirm sha256sum passes inside mockOut
		const newest = artifacts.sort().pop()!;
		execFileSync("sha256sum", ["-c", `${newest}.sha256`], { cwd: mockOut });
	} finally {
		fs.rmSync(mockRoot, { recursive: true, force: true });
	}
	console.log("✓ Backup script dry-run checks passed.");
}

async function testServerIntegration() {
	console.log("Running DB & HTTP integration tests...");

	// Save siteSetting snapshot to restore cleanly in finally
	const origSetting = await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
	});

	const ts = Date.now();
	const createdOrderIds: string[] = [];
	const createdProductIds: string[] = [];
	const createdCategoryIds: string[] = [];
	const createdLogIds: string[] = [];

	const adminUser = await prisma.user.findFirst({
		where: { role: Role.ADMIN },
	});
	assert.ok(adminUser, "Admin user must exist in DB");

	const accessToken = jwt.sign(
		{
			userId: adminUser.id,
			email: adminUser.email,
			name: adminUser.name,
			role: adminUser.role,
		},
		config.jwt_access_secret,
		{ expiresIn: "15m" },
	);

	const server = await new Promise<http.Server>((resolve) => {
		const s = app.listen(0, "127.0.0.1", () => resolve(s));
	});
	const addr = server.address() as { port: number };
	const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

	try {
		// 1. Setup synthetic category, AVAILABLE product (low stock), PRE_ORDER product (low stock), and orders
		const cat = await prisma.category.create({
			data: {
				nameBn: `টেস্ট ক্যাটাগরি ${ts}`,
				nameEn: `Test Cat ${ts}`,
				slug: `test-cat-rep-${ts}`,
			},
		});
		createdCategoryIds.push(cat.id);

		const availProd = await prisma.product.create({
			data: {
				nameBn: `টেস্ট হিমসাগর <আম> & গুঁড়`,
				nameEn: `Test Mango ${ts}`,
				slug: `test-mango-rep-${ts}`,
				basePrice: 500,
				effectivePrice: 500,
				stock: 4,
				lowStockThreshold: 5,
				categoryId: cat.id,
				isActive: true,
				availabilityStatus: AvailabilityStatus.AVAILABLE,
			},
		});
		createdProductIds.push(availProd.id);

		const preOrderProd = await prisma.product.create({
			data: {
				nameBn: `টেস্ট প্রি-অর্ডার আম ${ts}`,
				nameEn: `Test Preorder ${ts}`,
				slug: `test-preorder-rep-${ts}`,
				basePrice: 600,
				effectivePrice: 600,
				stock: 0,
				lowStockThreshold: 5,
				categoryId: cat.id,
				isActive: true,
				availabilityStatus: AvailabilityStatus.PRE_ORDER,
			},
		});
		createdProductIds.push(preOrderProd.id);

		const location = await prisma.thana.findFirst({
			include: { district: true },
		});
		assert.ok(location, "District/Thana location data must exist");

		// Order 1: CONFIRMED today (valid sales = 1000)
		const ord1 = await prisma.order.create({
			data: {
				orderNumber: `MB-TEST-REP1-${ts}`,
				customerName: "=MALICIOUS_CSV_NAME",
				phone: "01700000001",
				address: "Test Addr 1",
				districtId: location.districtId,
				thanaId: location.id,
				districtName: location.district.nameBn,
				thanaName: location.nameBn,
				subtotal: 900,
				deliveryCharge: 100,
				grandTotal: 1000,
				paymentMethod: PaymentMethod.COD,
				paymentStatus: PaymentStatus.UNPAID,
				orderStatus: OrderStatus.CONFIRMED,
				orderSource: OrderSource.WHATSAPP,
				items: {
					create: {
						productId: availProd.id,
						productNameBn: availProd.nameBn,
						productNameEn: availProd.nameEn,
						unitLabel: "কেজি",
						unitPrice: 450,
						quantity: 2,
						freeQuantity: 0,
						lineTotal: 900,
					},
				},
			},
		});
		createdOrderIds.push(ord1.id);

		// Order 2: CANCELLED today (excluded from sales = 9999)
		const ord2 = await prisma.order.create({
			data: {
				orderNumber: `MB-TEST-REP2-${ts}`,
				customerName: "Cancelled Buyer",
				phone: "01700000002",
				address: "Test Addr 2",
				districtId: location.districtId,
				thanaId: location.id,
				districtName: location.district.nameBn,
				thanaName: location.nameBn,
				subtotal: 9899,
				deliveryCharge: 100,
				grandTotal: 9999,
				paymentMethod: PaymentMethod.BKASH,
				paymentStatus: PaymentStatus.PENDING_VERIFICATION,
				orderStatus: OrderStatus.CANCELLED,
				orderSource: OrderSource.WEBSITE,
				items: {
					create: {
						productId: availProd.id,
						productNameBn: availProd.nameBn,
						productNameEn: availProd.nameEn,
						unitLabel: "কেজি",
						unitPrice: 9899,
						quantity: 1,
						freeQuantity: 0,
						lineTotal: 9899,
					},
				},
			},
		});
		createdOrderIds.push(ord2.id);

		// 2. Test Low-Stock service with mocked Telegram fetch
		const tgCalls: Array<{ url: string; text: string }> = [];
		const fakeFetch: typeof fetch = (async (input, init) => {
			const body = init?.body ? JSON.parse(String(init.body)) : {};
			tgCalls.push({ url: String(input), text: body.text || "" });
			return new Response(
				JSON.stringify({ ok: true, result: { message_id: 777 } }),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			);
		}) as typeof fetch;

		await prisma.siteSetting.update({
			where: { id: 1 },
			data: {
				telegramAlertsEnabled: true,
				lowStockAlertsEnabled: true,
				telegramExtraChatIds: "123456789",
			},
		});

		if (config.telegram.botToken) {
			const firstAlert = await checkAndNotifyLowStockForProducts(
				[availProd.id, preOrderProd.id],
				{ fetchFn: fakeFetch },
			);
			assert.equal(
				firstAlert.alertedCount,
				1,
				"Only AVAILABLE product triggers alert, PRE_ORDER ignored",
			);
			assert.ok(
				tgCalls.some(
					(c) =>
						c.text.includes("স্টক কমে গেছে") && !c.text.includes("প্রি-অর্ডার"),
				),
			);

			// Repeat call while stock stays 4 <= 5 -> must NOT re-alert
			const prevCalls = tgCalls.length;
			const repeatAlert = await checkAndNotifyLowStockForProducts(
				[availProd.id],
				{
					fetchFn: fakeFetch,
				},
			);
			assert.equal(repeatAlert.alertedCount, 0);
			assert.equal(tgCalls.length, prevCalls);

			// Restock to 10 -> re-arm
			await prisma.product.update({
				where: { id: availProd.id },
				data: { stock: 10 },
			});
			const rearmRes = await checkAndNotifyLowStockForProducts([availProd.id], {
				fetchFn: fakeFetch,
			});
			assert.equal(rearmRes.rearmedCount, 1);

			// Drop stock again -> alerts again
			await prisma.product.update({
				where: { id: availProd.id },
				data: { stock: 2 },
			});
			const secondAlert = await checkAndNotifyLowStockForProducts(
				[availProd.id],
				{
					fetchFn: fakeFetch,
				},
			);
			assert.equal(secondAlert.alertedCount, 1);
		} else {
			console.log(
				"  (Skipping Telegram live-mock assertion because TELEGRAM_BOT_TOKEN is unset)",
			);
		}

		// 3. Daily summary idempotency & cron auth
		const todayKey = new Intl.DateTimeFormat("en-CA", {
			timeZone: "Asia/Dhaka",
		}).format(new Date());
		const metrics = await buildDailySummaryMetrics(todayKey);
		assert.ok(metrics.totalOrders >= 2);
		assert.ok(metrics.totalSales >= 1000);

		const unauthCron = await fetch(`${baseUrl}/cron/daily-summary`, {
			method: "POST",
		});
		assert.equal(unauthCron.status, 401);

		// 4. Backup heartbeat auth & FAILED notification log
		const unauthHb = await fetch(`${baseUrl}/webhooks/backup-heartbeat`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ status: "SUCCESS", sizeBytes: 1234 }),
		});
		assert.equal(unauthHb.status, 401);

		const okHb = await fetch(`${baseUrl}/webhooks/backup-heartbeat`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${config.backup.heartbeatToken}`,
			},
			body: JSON.stringify({
				status: "SUCCESS",
				sizeBytes: 20480,
				source: "test_ci",
			}),
		});
		assert.equal(okHb.status, 200);

		const healthRes = await fetch(`${baseUrl}/admin/backup/health`, {
			headers: { Authorization: `Bearer ${accessToken}` },
		});
		assert.equal(healthRes.status, 200);
		const healthJson = (await healthRes.json()) as {
			data: {
				lastBackupStatus: string;
				lastBackupSizeBytes: number;
				isStaleOrMissing: boolean;
			};
		};
		assert.equal(healthJson.data.lastBackupStatus, "SUCCESS");
		assert.equal(healthJson.data.lastBackupSizeBytes, 20480);
		assert.equal(healthJson.data.isStaleOrMissing, false);

		// 5. Reports overview, reversed range rejection & CSV BOM + formula defense
		const badRange = await fetch(
			`${baseUrl}/admin/reports/overview?dateFrom=2026-12-10&dateTo=2026-12-01`,
			{ headers: { Authorization: `Bearer ${accessToken}` } },
		);
		assert.equal(badRange.status, 400);

		const ovRes = await fetch(
			`${baseUrl}/admin/reports/overview?dateFrom=${todayKey}&dateTo=${todayKey}`,
			{ headers: { Authorization: `Bearer ${accessToken}` } },
		);
		assert.equal(ovRes.status, 200);
		const ovJson = (await ovRes.json()) as {
			data: { summary: { cancelledCount: number; validOrdersCount: number } };
		};
		assert.ok(ovJson.data.summary.cancelledCount >= 1);
		assert.ok(ovJson.data.summary.validOrdersCount >= 1);

		const csvRes = await fetch(
			`${baseUrl}/admin/reports/export/orders?dateFrom=${todayKey}&dateTo=${todayKey}`,
			{ headers: { Authorization: `Bearer ${accessToken}` } },
		);
		assert.equal(csvRes.status, 200);
		assert.ok(csvRes.headers.get("content-type")?.includes("text/csv"));
		assert.ok(
			csvRes.headers.get("content-disposition")?.includes("attachment"),
		);
		const csvBuf = Buffer.from(await csvRes.arrayBuffer());
		assert.deepEqual(
			[csvBuf[0], csvBuf[1], csvBuf[2]],
			[0xef, 0xbb, 0xbf],
			"CSV must start with UTF-8 BOM bytes EF BB BF",
		);
		const csvText = csvBuf.toString("utf8");
		assert.ok(
			csvText.includes("'=MALICIOUS_CSV_NAME"),
			"CSV must prefix dangerous formula cells with single quote",
		);

		// Also verify summary send-now helper with fakeFetch if token exists
		if (config.telegram.botToken) {
			const sumRes = await sendDailySummaryReport({
				date: todayKey,
				force: true,
				fetchFn: fakeFetch,
			});
			assert.equal(sumRes.success, true);
		}

		// Collect synthetic notification logs from this test run for cleanup
		const testLogs = await prisma.notificationLog.findMany({
			where: { createdAt: { gte: new Date(ts - 5000) } },
			select: { id: true },
		});
		createdLogIds.push(...testLogs.map((l) => l.id));

		console.log("✓ DB & HTTP integration checks passed.");
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()));

		await prisma.lowStockAlertState.deleteMany({
			where: { productId: { in: createdProductIds } },
		});
		await prisma.exportLog.deleteMany({
			where: { createdAt: { gte: new Date(ts - 5000) } },
		});
		if (createdLogIds.length > 0) {
			await prisma.notificationLog.deleteMany({
				where: { id: { in: createdLogIds } },
			});
		}
		if (createdOrderIds.length > 0) {
			await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
		}
		if (createdProductIds.length > 0) {
			await prisma.product.deleteMany({
				where: { id: { in: createdProductIds } },
			});
		}
		if (createdCategoryIds.length > 0) {
			await prisma.category.deleteMany({
				where: { id: { in: createdCategoryIds } },
			});
		}
		await prisma.siteSetting.update({
			where: { id: 1 },
			data: {
				telegramAlertsEnabled: origSetting.telegramAlertsEnabled,
				telegramExtraChatIds: origSetting.telegramExtraChatIds,
				lowStockAlertsEnabled: origSetting.lowStockAlertsEnabled,
				dailySummaryEnabled: origSetting.dailySummaryEnabled,
				lastDailySummaryDate: origSetting.lastDailySummaryDate,
				lastDailySummaryAt: origSetting.lastDailySummaryAt,
				lastBackupAt: origSetting.lastBackupAt,
				lastBackupStatus: origSetting.lastBackupStatus,
				lastBackupSizeBytes: origSetting.lastBackupSizeBytes,
				lastBackupSource: origSetting.lastBackupSource,
			},
		});
	}
}

async function main() {
	try {
		testPureUnits();
		testBackupScriptsDryRun();
		await testServerIntegration();
		console.log("\nALL SERVER TESTS PASSED.");
	} finally {
		await prisma.$disconnect();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
