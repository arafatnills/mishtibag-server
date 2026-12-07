import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import app from "../app";
import config, {
	normalizeWhatsAppNumber,
	parseWhatsAppAdminNumbers,
} from "../app/config";
import { prisma } from "../app/lib/prisma";
import type { IWhatsAppOrderInput } from "../app/module/notification/notification.interface";
import { NotificationServices } from "../app/module/notification/notification.service";
import {
	buildTemplateParameters,
	buildTextMessageBody,
	sanitizeTemplateParam,
	sendWhatsAppAlert,
	sendWhatsAppSimpleTemplate,
} from "../app/module/notification/whatsapp.service";
import { whatsappTestRateLimit } from "../app/ratelimit/rateLimit";
import { jwtUtils } from "../app/utils/jwt";

const FAKE_SECRET = "EAA_SUPER_SECRET_TEST_TOKEN_DO_NOT_LEAK";

const sampleCodOrder: IWhatsAppOrderInput = {
	id: "00000000-0000-4000-8000-000000000001",
	orderNumber: "MB-2026-000999",
	customerName: "রহিম\nআহমেদ\t      চৌধুরী " + "ক".repeat(140),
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
			productNameBn: "হিমসাগর আম",
			variantName: "৫ কেজি",
			quantity: 2,
			freeQuantity: 1,
		},
	],
};

const sampleBkashOrder: IWhatsAppOrderInput = {
	id: "00000000-0000-4000-8000-000000000002",
	orderNumber: "MB-2026-001000",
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
			productNameBn: "সুন্দরবনের খাঁটি মধু",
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
	// 1. Number normalization
	assert.equal(normalizeWhatsAppNumber("01772162533"), "8801772162533");
	assert.equal(normalizeWhatsAppNumber("+8801772162533"), "8801772162533");
	assert.equal(normalizeWhatsAppNumber("8801772162533"), "8801772162533");
	assert.equal(normalizeWhatsAppNumber("01772-162-533"), "8801772162533");
	assert.equal(normalizeWhatsAppNumber("invalid-phone"), null);
	assert.equal(normalizeWhatsAppNumber("012345"), null);
	assert.deepEqual(
		parseWhatsAppAdminNumbers(
			"01772162533, +8801772162533, 8801812345678, bad",
		),
		["8801772162533", "8801812345678"],
	);

	// 2. Text builder: COD + free items + no full address
	const codText = buildTextMessageBody(sampleCodOrder);
	assert.ok(codText.includes("MB-2026-000999"));
	assert.ok(codText.includes("হিমসাগর আম (৫ কেজি) × 2 (+1 ফ্রি)"));
	assert.ok(codText.includes("ডিসকাউন্ট: -৳100"));
	assert.ok(codText.includes("সর্বমোট: ৳1160"));
	assert.ok(codText.includes("ক্যাশ অন ডেলিভারি"));

	// 3. Text builder: bKash (last 4 chars of TrxID only)
	const bkashText = buildTextMessageBody(sampleBkashOrder);
	assert.ok(bkashText.includes("বিকাশ"));
	assert.ok(bkashText.includes("পেমেন্ট ভেরিফিকেশন বাকি"));
	assert.ok(bkashText.includes("****7Z6W"));
	assert.ok(!bkashText.includes("BL9X8Y7Z6W"));

	// 4. Template parameters: order, sanitization, length cap
	const sanitized = sanitizeTemplateParam("A\nB\tC      D");
	assert.equal(sanitized, "A B C D");
	const params = buildTemplateParameters(sampleCodOrder);
	assert.equal(params.length, 6);
	assert.equal(params[0].text, "MB-2026-000999");
	assert.ok(params[1].text.length <= 120);
	assert.ok(!/[\r\n\t]/.test(params[1].text));
	assert.ok(!/\s{5,}/.test(params[1].text));
	assert.equal(params[2].text, "01712345678");
	assert.equal(params[3].text, "রাজশাহী");
	assert.equal(params[4].text, "1160");
	assert.equal(params[5].text, "ক্যাশ অন ডেলিভারি");

	console.log(
		"PASS: Unit tests (normalization, text builder, template sanitization)",
	);
}

async function runMockedFetchTests() {
	const baseOverride = {
		accessToken: FAKE_SECRET,
		phoneNumberId: "1527714293752291",
		adminNumbers: ["8801772162533"],
		templateName: "",
	};

	// Success
	const okRes = await sendWhatsAppAlert(sampleCodOrder, {
		configOverride: baseOverride,
		fetchFn: async () =>
			makeJsonResponse(200, { messages: [{ id: "wamid.mock123" }] }),
	});
	assert.equal(okRes.success, true);
	assert.equal(okRes.messageId, "wamid.mock123");

	// Error cases
	const cases: Array<{
		name: string;
		fetchFn: typeof fetch;
		expectedCode: string;
	}> = [
		{
			name: "invalid token",
			fetchFn: async () =>
				makeJsonResponse(401, {
					error: { code: 190, message: "Invalid OAuth" },
				}),
			expectedCode: "190",
		},
		{
			name: "template not approved",
			fetchFn: async () =>
				makeJsonResponse(400, {
					error: { code: 132001, message: "Template name does not exist" },
				}),
			expectedCode: "132001",
		},
		{
			name: "recipient not allowed",
			fetchFn: async () =>
				makeJsonResponse(400, {
					error: {
						code: 131030,
						message: "Recipient phone number not in allowed list",
					},
				}),
			expectedCode: "131030",
		},
		{
			name: "24h window closed",
			fetchFn: async () =>
				makeJsonResponse(400, {
					error: { code: 131047, message: "Re-engagement message" },
				}),
			expectedCode: "131047",
		},
		{
			name: "rate limit",
			fetchFn: async () =>
				makeJsonResponse(429, {
					error: { code: 130429, message: "Rate limit hit" },
				}),
			expectedCode: "130429",
		},
		{
			name: "network error",
			fetchFn: async () => {
				throw new Error(`ECONNREFUSED ${FAKE_SECRET}`);
			},
			expectedCode: "NETWORK_ERROR",
		},
	];

	for (const tc of cases) {
		const res = await sendWhatsAppAlert(sampleCodOrder, {
			configOverride: baseOverride,
			fetchFn: tc.fetchFn,
		});
		assert.equal(res.success, false, `${tc.name} should fail`);
		assert.equal(res.errorCode, tc.expectedCode, `${tc.name} errorCode`);
		assert.ok(
			!JSON.stringify(res).includes(FAKE_SECRET),
			`${tc.name} must not leak secret`,
		);
	}

	// Timeout test
	const timeoutRes = await sendWhatsAppAlert(sampleCodOrder, {
		configOverride: baseOverride,
		timeoutMs: 25,
		fetchFn: (_url, init) =>
			new Promise((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => {
					const err = new Error("The operation was aborted");
					err.name = "AbortError";
					reject(err);
				});
			}),
	});
	assert.equal(timeoutRes.success, false);
	assert.equal(timeoutRes.errorCode, "TIMEOUT");

	console.log(
		"PASS: Mocked WhatsApp fetch tests (success, 6 error modes, timeout, no secret leak)",
	);
}

async function runDbReliabilityTests() {
	// Ensure we have a real order or use orderId = null? Wait: FK requires valid orderId if non-null!
	// Let's find any existing order or create a dummy order only if none exists? Better: check if any order exists in dev DB.
	const existingOrder = await prisma.order.findFirst({
		select: { id: true, orderNumber: true },
	});
	if (!existingOrder) {
		console.log(
			"SKIP: DB duplicate-protection test (no existing order in dev DB)",
		);
		return;
	}

	const testOrderInput: IWhatsAppOrderInput = {
		...sampleCodOrder,
		id: existingOrder.id,
		orderNumber: existingOrder.orderNumber,
	};

	const createdLogIds: string[] = [];
	const beforeLogs = await prisma.notificationLog.findMany({
		where: { orderId: existingOrder.id },
		select: { id: true },
	});
	const beforeSet = new Set(beforeLogs.map((l) => l.id));

	try {
		// 1. Failing fetch never throws
		await NotificationServices.notifyNewOrder(testOrderInput, {
			fetchFn: async () =>
				makeJsonResponse(401, { error: { code: 190, message: "Bad token" } }),
		});

		// 2. Two succeeding calls -> at most ONE SENT log
		await NotificationServices.notifyNewOrder(testOrderInput, {
			fetchFn: async () =>
				makeJsonResponse(200, { messages: [{ id: "wamid.dup1" }] }),
		});
		await NotificationServices.notifyNewOrder(testOrderInput, {
			fetchFn: async () =>
				makeJsonResponse(200, { messages: [{ id: "wamid.dup2" }] }),
		});

		const sentCount = await prisma.notificationLog.count({
			where: {
				orderId: existingOrder.id,
				type: "NEW_ORDER",
				channel: "WHATSAPP",
				status: "SENT",
			},
		});
		assert.equal(sentCount, 1, "Order must have at most 1 SENT WhatsApp log");

		console.log("PASS: DB failure isolation & duplicate SENT protection");
	} finally {
		const afterLogs = await prisma.notificationLog.findMany({
			where: { orderId: existingOrder.id },
			select: { id: true },
		});
		for (const l of afterLogs) {
			if (!beforeSet.has(l.id)) createdLogIds.push(l.id);
		}
		if (createdLogIds.length > 0) {
			await prisma.notificationLog.deleteMany({
				where: { id: { in: createdLogIds } },
			});
		}
	}
}

async function runAdminEndpointTests() {
	const adminUser = await prisma.user.findFirst({
		where: { role: "ADMIN" },
		select: { id: true, email: true, name: true, role: true },
	});
	assert.ok(adminUser, "Admin user must exist in dev DB");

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

	const server = http.createServer(app);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const addr = server.address() as { port: number };
	const baseUrl = `http://127.0.0.1:${addr.port}`;

	// Separate mini server to verify whatsappTestRateLimit without calling Meta 6 times
	const rlApp = express();
	rlApp.post("/rl-test", whatsappTestRateLimit, (_req, res) => {
		res.json({ ok: true });
	});
	const rlServer = http.createServer(rlApp);
	await new Promise<void>((resolve) =>
		rlServer.listen(0, "127.0.0.1", resolve),
	);
	const rlPort = (rlServer.address() as { port: number }).port;

	try {
		// 1. Unauthenticated -> 401
		const unauth = await fetch(
			`${baseUrl}/api/v1/admin/notifications/whatsapp/status`,
		);
		assert.equal(unauth.status, 401);

		// 2. Authenticated status -> 200 & no secret
		const statusRes = await fetch(
			`${baseUrl}/api/v1/admin/notifications/whatsapp/status`,
			{ headers: { Authorization: `Bearer ${token}` } },
		);
		assert.equal(statusRes.status, 200);
		const statusText = await statusRes.text();
		assert.ok(
			!config.whatsapp.accessToken ||
				!statusText.includes(config.whatsapp.accessToken),
			"Status response must never contain accessToken",
		);
		const statusJson = JSON.parse(statusText) as {
			data: { enabled: boolean };
		};
		const originalEnabled = statusJson.data.enabled;

		// 3. Invalid PATCH -> 400
		const badPatch = await fetch(
			`${baseUrl}/api/v1/admin/notifications/whatsapp/settings`,
			{
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ whatsappExtraNumbers: ["invalid"] }),
			},
		);
		assert.equal(badPatch.status, 400);

		// 4. Toggle PATCH -> 200, then restore
		const togglePatch = await fetch(
			`${baseUrl}/api/v1/admin/notifications/whatsapp/settings`,
			{
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ whatsappAlertsEnabled: !originalEnabled }),
			},
		);
		assert.equal(togglePatch.status, 200);

		await fetch(`${baseUrl}/api/v1/admin/notifications/whatsapp/settings`, {
			method: "PATCH",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ whatsappAlertsEnabled: originalEnabled }),
		});

		// 5. Rate limit -> 6th request returns 429
		for (let i = 0; i < 5; i++) {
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
			"PASS: Admin endpoint tests (auth, 400 validation, toggle, no secret leak, rate limit)",
		);

		// 6. ONE live admin test alert + ONE live hello_world template test
		const liveRes = await fetch(
			`${baseUrl}/api/v1/admin/notifications/whatsapp/test`,
			{
				method: "POST",
				headers: { Authorization: `Bearer ${token}` },
			},
		);
		const liveJson = (await liveRes.json()) as {
			success?: boolean;
			message?: string;
			data?: {
				success: boolean;
				mode: string;
				errorCode?: string;
				errorMessage?: string;
				results: Array<{ httpStatus?: number; success: boolean }>;
			};
		};
		if (liveJson.data) {
			console.log(
				`LIVE_TEST_ALERT: http=${liveRes.status} success=${liveJson.data.success} mode=${liveJson.data.mode} metaHttp=${liveJson.data.results[0]?.httpStatus ?? "none"} errorCode=${liveJson.data.errorCode ?? "none"} reason=${liveJson.data.errorMessage ?? "ok"}`,
			);
		} else {
			console.log(
				`LIVE_TEST_ALERT: http=${liveRes.status} success=${liveJson.success} message=${liveJson.message ?? "no data"}`,
			);
		}

		const helloRes = await sendWhatsAppSimpleTemplate("hello_world", "en_US");
		console.log(
			`LIVE_HELLO_WORLD: success=${helloRes.success} metaHttp=${helloRes.results[0]?.httpStatus ?? "none"} errorCode=${helloRes.errorCode ?? "none"} reason=${helloRes.errorMessage ?? "ok"}`,
		);
	} finally {
		server.close();
		rlServer.close();
	}
}

async function main() {
	await runUnitTests();
	await runMockedFetchTests();
	await runDbReliabilityTests();
	await runAdminEndpointTests();
	await prisma.$disconnect();
}

main().catch(async (err) => {
	console.error("TEST_FAILED:", err instanceof Error ? err.message : err);
	await prisma.$disconnect();
	process.exit(1);
});
