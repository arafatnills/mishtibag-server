import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import app from "../app";
import config, {
	normalizeTelegramChatId,
	parseTelegramChatIds,
} from "../app/config";
import { prisma } from "../app/lib/prisma";
import type { INotificationOrderInput } from "../app/module/notification/notification.interface";
import { NotificationServices } from "../app/module/notification/notification.service";
import {
	buildTelegramOrderMessage,
	escapeTelegramHtml,
	maskChatId,
	scrubSecretToken,
	sendTelegramAlert,
} from "../app/module/notification/telegram.service";
import { telegramTestRateLimit } from "../app/ratelimit/rateLimit";
import { jwtUtils } from "../app/utils/jwt";

const FAKE_BOT_TOKEN = "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef12345";

const sampleCodOrder: INotificationOrderInput = {
	id: "00000000-0000-4000-8000-000000000101",
	orderNumber: "MB-2026-009001",
	customerName: 'রহিম <script>alert("xss")</script> & কোং\n\t',
	phone: "01712345678",
	districtName: "রাজশাহী",
	thanaName: "বোয়ালিয়া",
	subtotal: 1200,
	discount: 100,
	deliveryCharge: 60,
	grandTotal: 1160,
	paymentMethod: "COD",
	items: [
		{
			productNameBn: "হিমসাগর আম & লিচু",
			variantName: "৫ কেজি",
			quantity: 2,
			freeQuantity: 1,
		},
	],
};

const sampleBkashOrder: INotificationOrderInput = {
	id: "00000000-0000-4000-8000-000000000102",
	orderNumber: "MB-2026-009002",
	customerName: "করিম মিয়া",
	phone: "01812345678",
	districtName: "ঢাকা",
	thanaName: "মিরপুর",
	subtotal: 800,
	discount: 0,
	deliveryCharge: 80,
	grandTotal: 880,
	paymentMethod: "BKASH",
	payment: { trxId: "BL9X8Y7Z6W" },
	items: [
		{
			productNameBn: "সুন্দরবনের খাঁটি মধু 🍯",
			variantName: null,
			quantity: 1,
			freeQuantity: 0,
		},
	],
};

function makeJsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

async function runUnitTests() {
	// 1. Chat ID validation & normalization
	assert.equal(normalizeTelegramChatId("123456789"), "123456789");
	assert.equal(normalizeTelegramChatId("-1001234567890"), "-1001234567890");
	assert.equal(normalizeTelegramChatId("  -987654321  "), "-987654321");
	assert.equal(normalizeTelegramChatId("0"), null);
	assert.equal(normalizeTelegramChatId("01234"), null);
	assert.equal(normalizeTelegramChatId("+8801712345678"), null);
	assert.equal(normalizeTelegramChatId("abc"), null);

	assert.deepEqual(
		parseTelegramChatIds("123456789, -1001234567890, 123456789, invalid"),
		["123456789", "-1001234567890"],
	);

	// 2. Chat ID masking
	assert.equal(maskChatId("123456789"), "12***789");
	assert.equal(maskChatId("-1001234567890"), "-100***890");

	// 3. HTML escaping & token scrubbing
	assert.equal(
		escapeTelegramHtml(`<b>hi</b> & "quoted" 's'\u0007`),
		"&lt;b&gt;hi&lt;/b&gt; &amp; &quot;quoted&quot; &#39;s&#39;",
	);
	const scrubbed = scrubSecretToken(
		`POST https://api.telegram.org/bot${FAKE_BOT_TOKEN}/sendMessage failed`,
		FAKE_BOT_TOKEN,
	);
	assert.ok(!scrubbed.includes(FAKE_BOT_TOKEN));
	assert.ok(scrubbed.includes("bot[REDACTED]"));

	// 4. COD HTML message: escaping, Bangla, emoji, free quantity, no unescaped XSS, admin link
	const codHtml = buildTelegramOrderMessage(sampleCodOrder, {
		clientUrl: "https://mishtibag-client.vercel.app",
	});
	assert.ok(codHtml.includes("নতুন অর্ডার এসেছে"));
	assert.ok(codHtml.includes("<code>#MB-2026-009001</code>"));
	assert.ok(
		codHtml.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"),
	);
	assert.ok(!codHtml.includes("<script>"));
	assert.ok(codHtml.includes("হিমসাগর আম &amp; লিচু (৫ কেজি) x2 (+1 ফ্রি)"));
	assert.ok(codHtml.includes("ডিসকাউন্ট: -100 টাকা"));
	assert.ok(codHtml.includes("<b>সর্বমোট: 1160 টাকা</b>"));
	assert.ok(
		codHtml.includes('href="https://mishtibag-client.vercel.app/admin/orders"'),
	);

	// 5. bKash HTML message: only last 4 chars of TrxID + verification warning
	const bkashHtml = buildTelegramOrderMessage(sampleBkashOrder, {
		clientUrl: "https://mishtibag-client.vercel.app",
	});
	assert.ok(bkashHtml.includes("bKash"));
	assert.ok(bkashHtml.includes("<code>7Z6W</code>"));
	assert.ok(!bkashHtml.includes("BL9X8Y7Z6W"));
	assert.ok(bkashHtml.includes("পেমেন্ট ভেরিফিকেশন বাকি"));
	assert.ok(bkashHtml.includes("🍯"));

	// 6. Long item list truncation keeps HTML <= 4096 chars cleanly
	const hugeOrder: INotificationOrderInput = {
		...sampleCodOrder,
		items: Array.from({ length: 120 }, (_, i) => ({
			productNameBn: `প্রিমিয়াম রাজশাহী হিমসাগর আম প্যাক নম্বর ${i + 1} স্পেশাল বক্স`,
			variantName: "১০ কেজি",
			quantity: 1,
			freeQuantity: 0,
		})),
	};
	const truncatedHtml = buildTelegramOrderMessage(hugeOrder);
	assert.ok(
		truncatedHtml.length <= 4096,
		`Expected <= 4096, got ${truncatedHtml.length}`,
	);
	assert.ok(truncatedHtml.includes("…আরও "));
	assert.ok(truncatedHtml.endsWith("</a>"));

	console.log(
		"PASS: Unit tests (chat ID regex, masking, HTML escape, scrubbing, truncation)",
	);
}

async function runMockedFetchTests() {
	const baseOverride = {
		botToken: FAKE_BOT_TOKEN,
		chatIds: ["123456789", "-1001234567890"],
		apiBase: "https://api.telegram.org",
	};

	// 1. Multi-chat success + URL never leaks into return payload
	const seenUrls: string[] = [];
	const okRes = await sendTelegramAlert(sampleCodOrder, {
		configOverride: baseOverride,
		fetchFn: async (url, init) => {
			seenUrls.push(String(url));
			const body = JSON.parse(String(init?.body || "{}")) as {
				parse_mode?: string;
				chat_id?: string;
			};
			assert.equal(body.parse_mode, "HTML");
			return makeJsonResponse(200, {
				ok: true,
				result: { message_id: body.chat_id === "123456789" ? 101 : 102 },
			});
		},
	});
	assert.equal(okRes.success, true);
	assert.equal(okRes.results.length, 2);
	assert.equal(okRes.results[0].chatId, "12***789");
	assert.equal(okRes.results[1].chatId, "-100***890");
	assert.equal(seenUrls.length, 2);
	assert.ok(!JSON.stringify(okRes).includes(FAKE_BOT_TOKEN));

	// 2. Partial failure (1 chat 403, 1 chat 200) -> overall success true, both logged in results
	const partialRes = await sendTelegramAlert(sampleCodOrder, {
		configOverride: baseOverride,
		fetchFn: async (_url, init) => {
			const body = JSON.parse(String(init?.body || "{}")) as {
				chat_id?: string;
			};
			if (body.chat_id === "123456789") {
				return makeJsonResponse(403, {
					ok: false,
					error_code: 403,
					description: "Forbidden: bot was blocked by the user",
				});
			}
			return makeJsonResponse(200, { ok: true, result: { message_id: 202 } });
		},
	});
	assert.equal(partialRes.success, true);
	assert.equal(partialRes.results[0].errorCode, "FORBIDDEN");
	assert.equal(partialRes.results[1].success, true);

	// 3. Single-chat error modes (401, 403, 400, 429 long, network leak)
	const singleOverride = {
		botToken: FAKE_BOT_TOKEN,
		chatIds: ["123456789"],
		apiBase: "https://api.telegram.org",
	};

	const errorCases: Array<{
		name: string;
		expectedCode: string;
		fetchFn: typeof fetch;
	}> = [
		{
			name: "401 unauthorized",
			expectedCode: "UNAUTHORIZED",
			fetchFn: async () =>
				makeJsonResponse(401, {
					ok: false,
					error_code: 401,
					description: "Unauthorized",
				}),
		},
		{
			name: "403 forbidden",
			expectedCode: "FORBIDDEN",
			fetchFn: async () =>
				makeJsonResponse(403, {
					ok: false,
					error_code: 403,
					description: "Forbidden: bot can't initiate conversation with a user",
				}),
		},
		{
			name: "400 bad request",
			expectedCode: "BAD_REQUEST",
			fetchFn: async () =>
				makeJsonResponse(400, {
					ok: false,
					error_code: 400,
					description: "Bad Request: chat not found",
				}),
		},
		{
			name: "429 retry_after > 3",
			expectedCode: "RATE_LIMITED",
			fetchFn: async () =>
				makeJsonResponse(429, {
					ok: false,
					error_code: 429,
					description: "Too Many Requests: retry after 15",
					parameters: { retry_after: 15 },
				}),
		},
		{
			name: "network error scrubs token",
			expectedCode: "NETWORK_ERROR",
			fetchFn: async () => {
				throw new Error(
					`request to https://api.telegram.org/bot${FAKE_BOT_TOKEN}/sendMessage failed`,
				);
			},
		},
	];

	for (const tc of errorCases) {
		const res = await sendTelegramAlert(sampleCodOrder, {
			configOverride: singleOverride,
			fetchFn: tc.fetchFn,
		});
		assert.equal(res.success, false, `${tc.name} should fail`);
		assert.equal(res.errorCode, tc.expectedCode, `${tc.name} errorCode`);
		assert.ok(
			!JSON.stringify(res).includes(FAKE_BOT_TOKEN),
			`${tc.name} leaked bot token!`,
		);
	}

	// 4. 429 retry_after <= 3 retries once and succeeds
	let retryAttempts = 0;
	const retryRes = await sendTelegramAlert(sampleCodOrder, {
		configOverride: singleOverride,
		fetchFn: async () => {
			retryAttempts += 1;
			if (retryAttempts === 1) {
				return makeJsonResponse(429, {
					ok: false,
					error_code: 429,
					description: "Too Many Requests",
					parameters: { retry_after: 1 },
				});
			}
			return makeJsonResponse(200, { ok: true, result: { message_id: 777 } });
		},
	});
	assert.equal(retryAttempts, 2);
	assert.equal(retryRes.success, true);
	assert.equal(retryRes.messageId, "777");

	// 5. Timeout handling
	const timeoutRes = await sendTelegramAlert(sampleCodOrder, {
		configOverride: singleOverride,
		timeoutMs: 25,
		fetchFn: (_url, init) =>
			new Promise((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => {
					const err = new Error("Aborted");
					err.name = "AbortError";
					reject(err);
				});
			}),
	});
	assert.equal(timeoutRes.success, false);
	assert.equal(timeoutRes.errorCode, "TIMEOUT");

	console.log(
		"PASS: Mocked Telegram fetch tests (200, partial, 401/403/400/429 retry, timeout, token scrub)",
	);
}

async function runDbIsolationAndDedupeTests() {
	const existingOrder = await prisma.order.findFirst({
		select: { id: true, orderNumber: true },
	});
	if (!existingOrder) {
		console.log("SKIP: DB channel isolation test (no order rows in dev DB)");
		return;
	}

	const originalSettings = await prisma.siteSetting.findUnique({
		where: { id: 1 },
		select: {
			whatsappAlertsEnabled: true,
			telegramAlertsEnabled: true,
			telegramExtraChatIds: true,
		},
	});

	const beforeLogIds = new Set(
		(
			await prisma.notificationLog.findMany({
				where: { orderId: existingOrder.id },
				select: { id: true },
			})
		).map((r) => r.id),
	);

	// Skip duplicate test if that order already has a SENT TELEGRAM log in dev DB
	const existingTgSent = await prisma.notificationLog.findFirst({
		where: {
			orderId: existingOrder.id,
			type: "NEW_ORDER",
			channel: "TELEGRAM",
			status: "SENT",
		},
		select: { id: true },
	});

	const origToken = config.telegram.botToken;
	try {
		if (!config.telegram.botToken) {
			config.telegram.botToken = FAKE_BOT_TOKEN;
		}
		await prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {
				telegramAlertsEnabled: true,
				telegramExtraChatIds: "123456789",
			},
			create: {
				id: 1,
				telegramAlertsEnabled: true,
				telegramExtraChatIds: "123456789",
			},
		});

		const orderInput: INotificationOrderInput = {
			...sampleCodOrder,
			id: existingOrder.id,
			orderNumber: existingOrder.orderNumber,
		};

		if (!existingTgSent) {
			let telegramCalls = 0;
			// Parallel execution where WhatsApp fails completely but Telegram succeeds cleanly
			await NotificationServices.notifyNewOrder(orderInput, {
				whatsappFetchFn: async () => {
					throw new Error("Simulated WhatsApp outage");
				},
				telegramFetchFn: async () => {
					telegramCalls += 1;
					return makeJsonResponse(200, {
						ok: true,
						result: { message_id: 9001 },
					});
				},
			});

			// Second dispatch must be deduped for TELEGRAM
			await NotificationServices.notifyNewOrder(orderInput, {
				whatsappFetchFn: async () => {
					throw new Error("Simulated WhatsApp outage");
				},
				telegramFetchFn: async () => {
					telegramCalls += 1;
					return makeJsonResponse(200, {
						ok: true,
						result: { message_id: 9002 },
					});
				},
			});

			assert.equal(telegramCalls, 1, "Telegram SENT must be deduped per order");
			const sentCount = await prisma.notificationLog.count({
				where: {
					orderId: existingOrder.id,
					type: "NEW_ORDER",
					channel: "TELEGRAM",
					status: "SENT",
				},
			});
			assert.equal(sentCount, 1);
		}

		// Disabled in settings -> SKIPPED log
		await prisma.siteSetting.update({
			where: { id: 1 },
			data: { telegramAlertsEnabled: false },
		});
		await NotificationServices.notifyNewOrder(orderInput, {
			whatsappFetchFn: async () => makeJsonResponse(401, {}),
			telegramFetchFn: async () => {
				throw new Error("Should not call Telegram when disabled");
			},
		});
		const skippedLog = await prisma.notificationLog.findFirst({
			where: {
				orderId: existingOrder.id,
				channel: "TELEGRAM",
				status: "SKIPPED",
				errorCode: "DISABLED_IN_SETTINGS",
			},
		});
		assert.ok(skippedLog, "Expected SKIPPED log when Telegram is disabled");

		console.log(
			"PASS: Parallel channel isolation & Telegram dedupe/SKIPPED logging",
		);
	} finally {
		config.telegram.botToken = origToken;
		if (originalSettings) {
			await prisma.siteSetting.update({
				where: { id: 1 },
				data: {
					whatsappAlertsEnabled: originalSettings.whatsappAlertsEnabled,
					telegramAlertsEnabled: originalSettings.telegramAlertsEnabled,
					telegramExtraChatIds: originalSettings.telegramExtraChatIds,
				},
			});
		}
		const afterLogs = await prisma.notificationLog.findMany({
			where: { orderId: existingOrder.id },
			select: { id: true },
		});
		const createdIds = afterLogs
			.map((l) => l.id)
			.filter((id) => !beforeLogIds.has(id));
		if (createdIds.length > 0) {
			await prisma.notificationLog.deleteMany({
				where: { id: { in: createdIds } },
			});
		}
	}
}

async function runAdminEndpointTests() {
	const adminUser = await prisma.user.findFirst({
		where: { role: "ADMIN" },
		select: { id: true, email: true, name: true, role: true },
	});
	assert.ok(adminUser, "Admin user required in dev DB");

	const token = jwtUtils.createToken(
		{
			userId: adminUser.id,
			email: adminUser.email,
			name: adminUser.name,
			role: adminUser.role,
		},
		config.jwt_access_secret,
		"15m",
	);
	const customerToken = jwtUtils.createToken(
		{
			userId: "00000000-0000-4000-8000-000000000999",
			email: "user@example.com",
			name: "Customer",
			role: "CUSTOMER",
		},
		config.jwt_access_secret,
		"15m",
	);

	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const addr = server.address() as { port: number };
	const baseUrl = `http://127.0.0.1:${addr.port}`;

	const rlApp = express();
	rlApp.post("/rl-test", telegramTestRateLimit, (_req, res) => {
		res.json({ ok: true });
	});
	const rlServer = http.createServer(rlApp);
	await new Promise<void>((resolve) =>
		rlServer.listen(0, "127.0.0.1", resolve),
	);
	const rlPort = (rlServer.address() as { port: number }).port;

	const origSettings = await prisma.siteSetting.findUnique({
		where: { id: 1 },
		select: { telegramAlertsEnabled: true, telegramExtraChatIds: true },
	});

	try {
		// 1. Auth guards
		assert.equal(
			(await fetch(`${baseUrl}/api/v1/admin/notifications/telegram/status`))
				.status,
			401,
		);
		assert.equal(
			(
				await fetch(`${baseUrl}/api/v1/admin/notifications/telegram/status`, {
					headers: { Authorization: `Bearer ${customerToken}` },
				})
			).status,
			403,
		);

		// 2. Status returns safely without leaking secrets
		const statusRes = await fetch(
			`${baseUrl}/api/v1/admin/notifications/telegram/status`,
			{ headers: { Authorization: `Bearer ${token}` } },
		);
		assert.equal(statusRes.status, 200);
		assert.equal(statusRes.headers.get("cache-control"), "no-store");
		const statusText = await statusRes.text();
		if (config.telegram.botToken) {
			assert.ok(!statusText.includes(config.telegram.botToken));
		}

		// 3. Paginated logs endpoint
		const logsRes = await fetch(
			`${baseUrl}/api/v1/admin/notifications/telegram/logs?page=1&limit=10`,
			{ headers: { Authorization: `Bearer ${token}` } },
		);
		assert.equal(logsRes.status, 200);
		const logsJson = (await logsRes.json()) as {
			meta?: { page: number; limit: number };
		};
		assert.equal(logsJson.meta?.page, 1);

		// 4. Validation 400 on invalid chat ID and empty PATCH
		const badChatPatch = await fetch(
			`${baseUrl}/api/v1/admin/notifications/telegram/settings`,
			{
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ telegramExtraChatIds: ["not-a-chat-id"] }),
			},
		);
		assert.equal(badChatPatch.status, 400);

		const emptyPatch = await fetch(
			`${baseUrl}/api/v1/admin/notifications/telegram/settings`,
			{
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({}),
			},
		);
		assert.equal(emptyPatch.status, 400);

		// 5. Valid toggle + extra chat ID save & restore
		const okPatch = await fetch(
			`${baseUrl}/api/v1/admin/notifications/telegram/settings`,
			{
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					telegramAlertsEnabled: !origSettings?.telegramAlertsEnabled,
					telegramExtraChatIds: ["-1001234567890"],
				}),
			},
		);
		assert.equal(okPatch.status, 200);
		const patchJson = (await okPatch.json()) as {
			data: { maskedExtraChatIds: string[] };
		};
		assert.ok(patchJson.data.maskedExtraChatIds.includes("-100***890"));

		// Restore original settings before test alert
		if (origSettings) {
			await prisma.siteSetting.update({
				where: { id: 1 },
				data: {
					telegramAlertsEnabled: origSettings.telegramAlertsEnabled,
					telegramExtraChatIds: origSettings.telegramExtraChatIds,
				},
			});
		}

		// 6. Live /test endpoint check (run BEFORE exhausting the shared telegramTestRateLimit bucket)
		const beforeTestLogIds = new Set(
			(
				await prisma.notificationLog.findMany({
					where: { channel: "TELEGRAM", type: "TEST_ALERT" },
					select: { id: true },
				})
			).map((r) => r.id),
		);
		const testRes = await fetch(
			`${baseUrl}/api/v1/admin/notifications/telegram/test`,
			{
				method: "POST",
				headers: { Authorization: `Bearer ${token}` },
			},
		);
		assert.equal(testRes.status, 200);
		const testJson = (await testRes.json()) as {
			data?: { success: boolean; errorCode?: string; errorMessage?: string };
		};
		console.log(
			`TELEGRAM_LIVE_TEST: http=${testRes.status} success=${testJson.data?.success} errorCode=${testJson.data?.errorCode ?? "none"} reason=${testJson.data?.errorMessage ?? "ok"}`,
		);

		const afterTestLogs = await prisma.notificationLog.findMany({
			where: { channel: "TELEGRAM", type: "TEST_ALERT" },
			select: { id: true },
		});
		const createdTestIds = afterTestLogs
			.map((l) => l.id)
			.filter((id) => !beforeTestLogIds.has(id));
		if (!testJson.data?.success && createdTestIds.length > 0) {
			await prisma.notificationLog.deleteMany({
				where: { id: { in: createdTestIds } },
			});
		}

		// 7. Rate limiter: 4 remaining hits (1 used by /test above) succeed, 6th returns 429
		for (let i = 0; i < 4; i++) {
			const r = await fetch(`http://127.0.0.1:${rlPort}/rl-test`, {
				method: "POST",
			});
			assert.equal(r.status, 200);
		}
		const limited = await fetch(`http://127.0.0.1:${rlPort}/rl-test`, {
			method: "POST",
		});
		assert.equal(limited.status, 429);

		console.log(
			"PASS: Admin endpoint tests (auth, status, logs, validation, rate limit, test endpoint)",
		);
	} finally {
		if (origSettings) {
			await prisma.siteSetting.update({
				where: { id: 1 },
				data: {
					telegramAlertsEnabled: origSettings.telegramAlertsEnabled,
					telegramExtraChatIds: origSettings.telegramExtraChatIds,
				},
			});
		}
		server.close();
		rlServer.close();
	}
}

async function main() {
	await runUnitTests();
	await runMockedFetchTests();
	await runDbIsolationAndDedupeTests();
	await runAdminEndpointTests();
	await prisma.$disconnect();
}

main().catch(async (err) => {
	console.error("TEST_FAILED:", err instanceof Error ? err.message : err);
	await prisma.$disconnect();
	process.exit(1);
});
