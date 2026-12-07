import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import {
	buildHashedUserData,
	buildMetaEventPayload,
	extractClientIp,
	normalizeAndHashEmail,
	normalizeAndHashPhone,
	normalizePhoneForMeta,
	sendMetaEvent,
	sha256Hash,
	splitName,
} from "../app/module/tracking/meta.service";
import { TrackingServices } from "../app/module/tracking/tracking.service";
import { metaTestRateLimit } from "../app/ratelimit/rateLimit";
import { jwtUtils } from "../app/utils/jwt";

const FAKE_SECRET = "EAA_META_SECRET_TEST_TOKEN_DO_NOT_LEAK";

function makeJsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

async function runUnitTests() {
	// 1. Hashing & normalization
	assert.equal(
		normalizeAndHashEmail("  Customer@Example.COM "),
		sha256Hash("customer@example.com"),
	);
	assert.equal(normalizeAndHashEmail("not-an-email"), undefined);

	assert.equal(normalizePhoneForMeta("01772162533"), "8801772162533");
	assert.equal(normalizePhoneForMeta("+8801772162533"), "8801772162533");
	assert.equal(normalizePhoneForMeta("8801772162533"), "8801772162533");
	assert.equal(normalizePhoneForMeta("01772-162-533"), "8801772162533");
	assert.equal(normalizePhoneForMeta("12345"), undefined);
	assert.equal(
		normalizeAndHashPhone("01772162533"),
		sha256Hash("8801772162533"),
	);

	assert.deepEqual(splitName("  Rahim   Ahmed Chowdhury "), {
		fn: "Rahim",
		ln: "Ahmed Chowdhury",
	});

	const userData = buildHashedUserData({
		email: "User@Test.Com",
		phone: "+8801712345678",
		firstName: "Rahim",
		lastName: "Ahmed",
		city: "Rajshahi",
		country: "bd",
	});
	assert.deepEqual(userData.em, [sha256Hash("user@test.com")]);
	assert.deepEqual(userData.ph, [sha256Hash("8801712345678")]);
	assert.deepEqual(userData.fn, [sha256Hash("rahim")]);
	assert.deepEqual(userData.ln, [sha256Hash("ahmed")]);
	assert.deepEqual(userData.ct, [sha256Hash("rajshahi")]);
	assert.deepEqual(userData.country, [sha256Hash("bd")]);
	assert.ok(!JSON.stringify(userData).includes("User@Test.Com"));
	assert.ok(!JSON.stringify(userData).includes("01712345678"));

	// 2. Payload builder & deterministic Purchase eventId
	const payload = buildMetaEventPayload(
		{
			eventName: "Purchase",
			eventId: "purchase_MB-2026-000123",
			customData: {
				currency: "BDT",
				value: 1250,
				order_id: "MB-2026-000123",
				num_items: 2,
			},
		},
		"TEST12345",
	);
	assert.equal(payload.test_event_code, "TEST12345");
	const dataArr = payload.data as Array<Record<string, unknown>>;
	assert.equal(dataArr[0].event_name, "Purchase");
	assert.equal(dataArr[0].event_id, "purchase_MB-2026-000123");
	assert.equal(dataArr[0].action_source, "website");

	// 3. Test-mode decision & test_event_code inclusion
	const testCodeCases: Array<{ raw: string | undefined; expected: boolean }> = [
		{ raw: undefined, expected: false },
		{ raw: "", expected: false },
		{ raw: "   \t\n  ", expected: false },
		{ raw: "TEST12345", expected: true },
	];
	for (const tc of testCodeCases) {
		const trimmed = (tc.raw ?? "").trim();
		const isTestMode = Boolean(trimmed);
		assert.equal(isTestMode, tc.expected);
		const built = buildMetaEventPayload(
			{ eventName: "ViewContent", eventId: "evt_tm" },
			trimmed || undefined,
		);
		if (tc.expected) {
			assert.equal(built.test_event_code, "TEST12345");
		} else {
			assert.equal("test_event_code" in built, false);
		}
	}

	// 4. Client IP extraction
	assert.equal(
		extractClientIp({ "x-forwarded-for": "203.0.113.10, 10.0.0.1" }),
		"203.0.113.10",
	);
	assert.equal(
		extractClientIp({ "x-real-ip": "198.51.100.7" }),
		"198.51.100.7",
	);

	console.log(
		"PASS: Meta unit tests (hashing, normalization, payload, client IP)",
	);
}

async function runMockedCapiTests() {
	const baseOverride = {
		pixelId: "1406304994914403",
		accessToken: FAKE_SECRET,
		testEventCode: "TEST_CODE",
	};

	const ok = await sendMetaEvent(
		{ eventName: "ViewContent", eventId: "evt_ok_1" },
		{
			configOverride: baseOverride,
			fetchFn: async (_url, init) => {
				// Confirm token is in Authorization header, never in URL
				const urlStr = String(_url);
				assert.ok(!urlStr.includes(FAKE_SECRET));
				const auth = (init?.headers as Record<string, string>)?.Authorization;
				assert.equal(auth, `Bearer ${FAKE_SECRET}`);
				return makeJsonResponse(200, { events_received: 1 });
			},
		},
	);
	assert.equal(ok.success, true);
	assert.equal(ok.eventsReceived, 1);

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
			name: "permission error",
			fetchFn: async () =>
				makeJsonResponse(403, {
					error: { code: 200, message: "Permissions error on dataset" },
				}),
			expectedCode: "200",
		},
		{
			name: "invalid pixel",
			fetchFn: async () =>
				makeJsonResponse(400, {
					error: { code: 803, message: "Pixel does not exist" },
				}),
			expectedCode: "803",
		},
		{
			name: "bad parameters",
			fetchFn: async () =>
				makeJsonResponse(400, {
					error: { code: 100, message: "Invalid parameter" },
				}),
			expectedCode: "100",
		},
		{
			name: "rate limit",
			fetchFn: async () =>
				makeJsonResponse(429, { error: { code: 4, message: "Rate limit" } }),
			expectedCode: "4",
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
		const res = await sendMetaEvent(
			{ eventName: "ViewContent", eventId: `evt_${tc.name}` },
			{ configOverride: baseOverride, fetchFn: tc.fetchFn },
		);
		assert.equal(res.success, false, `${tc.name} should fail`);
		assert.equal(res.errorCode, tc.expectedCode, `${tc.name} errorCode`);
		assert.ok(
			!JSON.stringify(res).includes(FAKE_SECRET),
			`${tc.name} must not leak secret`,
		);
	}

	const timeoutRes = await sendMetaEvent(
		{ eventName: "ViewContent", eventId: "evt_timeout" },
		{
			configOverride: baseOverride,
			timeoutMs: 25,
			fetchFn: (_url, init) =>
				new Promise((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => {
						const err = new Error("Aborted");
						err.name = "AbortError";
						reject(err);
					});
				}),
		},
	);
	assert.equal(timeoutRes.success, false);
	assert.equal(timeoutRes.errorCode, "TIMEOUT");

	console.log(
		"PASS: Mocked Meta CAPI tests (success, 6 error modes, timeout, no secret leak)",
	);
}

async function runDbDeduplicationTests() {
	const evtId = `test_dedup_${Date.now()}`;
	try {
		await TrackingServices.trackServerEvent(
			{
				event: { eventName: "ViewContent", eventId: evtId },
				consentGiven: true,
			},
			{
				fetchFn: async () => makeJsonResponse(200, { events_received: 1 }),
			},
		);
		await TrackingServices.trackServerEvent(
			{
				event: { eventName: "ViewContent", eventId: evtId },
				consentGiven: true,
			},
			{
				fetchFn: async () => makeJsonResponse(200, { events_received: 1 }),
			},
		);

		const count = await prisma.trackingLog.count({
			where: { eventName: "ViewContent", eventId: evtId },
		});
		assert.equal(
			count,
			1,
			"Duplicate (eventName, eventId) must only be logged once",
		);

		// Failure isolation
		const failEvtId = `test_fail_${Date.now()}`;
		const failRes = await TrackingServices.trackServerEvent(
			{
				event: { eventName: "AddToCart", eventId: failEvtId },
				consentGiven: true,
			},
			{
				fetchFn: async () =>
					makeJsonResponse(401, { error: { code: 190, message: "Bad token" } }),
			},
		);
		assert.equal(failRes.status, "FAILED");
		await prisma.trackingLog.deleteMany({
			where: { eventId: { in: [evtId, failEvtId] } },
		});

		console.log("PASS: DB deduplication & failure isolation");
	} catch (err) {
		await prisma.trackingLog.deleteMany({
			where: { eventId: { startsWith: "test_" } },
		});
		throw err;
	}
}

async function runEndpointTests() {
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
	const port = (server.address() as { port: number }).port;
	const baseUrl = `http://127.0.0.1:${port}`;

	const rlApp = express();
	rlApp.post("/rl-test", metaTestRateLimit, (_req, res) => {
		res.json({ ok: true });
	});
	const rlServer = http.createServer(rlApp);
	await new Promise<void>((resolve) =>
		rlServer.listen(0, "127.0.0.1", resolve),
	);
	const rlPort = (rlServer.address() as { port: number }).port;

	try {
		// 1. Reject Purchase from client
		const purchaseReject = await fetch(`${baseUrl}/api/v1/track/event`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				eventName: "Purchase",
				eventId: "purchase_fake",
				consentGiven: true,
			}),
		});
		assert.equal(purchaseReject.status, 400);

		// 2. Reject unknown eventName
		const unknownReject = await fetch(`${baseUrl}/api/v1/track/event`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				eventName: "UnknownEvent",
				eventId: "evt_1234",
				consentGiven: true,
			}),
		});
		assert.equal(unknownReject.status, 400);

		// 3. Reject oversized payload (>50 content_ids)
		const oversizedReject = await fetch(`${baseUrl}/api/v1/track/event`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				eventName: "ViewContent",
				eventId: "evt_oversized",
				consentGiven: true,
				customData: {
					content_ids: Array.from({ length: 60 }, (_, i) => `id_${i}`),
				},
			}),
		});
		assert.equal(oversizedReject.status, 400);

		// 4. consentGiven: false -> SKIPPED
		const consentSkipId = `evt_skip_${Date.now()}`;
		const skipRes = await fetch(`${baseUrl}/api/v1/track/event`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				eventName: "ViewContent",
				eventId: consentSkipId,
				consentGiven: false,
			}),
		});
		assert.equal(skipRes.status, 200);
		const skipJson = (await skipRes.json()) as { data: { status: string } };
		assert.equal(skipJson.data.status, "SKIPPED");
		await prisma.trackingLog.deleteMany({ where: { eventId: consentSkipId } });

		// 5. CORS checks
		const allowedOrigin =
			config.frontend_url[0] || "https://mishtibag-client.vercel.app";
		const corsOk = await fetch(`${baseUrl}/health`, {
			headers: { Origin: allowedOrigin },
		});
		assert.equal(
			corsOk.headers.get("access-control-allow-origin"),
			allowedOrigin,
		);
		const corsBad = await fetch(`${baseUrl}/health`, {
			headers: { Origin: "https://evil.example.com" },
		});
		assert.equal(corsBad.headers.get("access-control-allow-origin"), null);

		// 6. Admin endpoints (401, 200 without secrets, 400 validation, toggle + restore)
		const unauth = await fetch(`${baseUrl}/api/v1/admin/tracking/meta/status`);
		assert.equal(unauth.status, 401);

		const stRes = await fetch(`${baseUrl}/api/v1/admin/tracking/meta/status`, {
			headers: { Authorization: `Bearer ${token}` },
		});
		assert.equal(stRes.status, 200);
		const stText = await stRes.text();
		assert.ok(
			!config.meta.accessToken || !stText.includes(config.meta.accessToken),
			"Status must never leak META_CAPI_ACCESS_TOKEN",
		);
		const stJson = JSON.parse(stText) as { data: { enabled: boolean } };
		const origEnabled = stJson.data.enabled;

		const badPatch = await fetch(
			`${baseUrl}/api/v1/admin/tracking/meta/settings`,
			{
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ metaTrackingEnabled: "not-boolean" }),
			},
		);
		assert.equal(badPatch.status, 400);

		const toggleRes = await fetch(
			`${baseUrl}/api/v1/admin/tracking/meta/settings`,
			{
				method: "PATCH",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ metaTrackingEnabled: !origEnabled }),
			},
		);
		assert.equal(toggleRes.status, 200);

		await fetch(`${baseUrl}/api/v1/admin/tracking/meta/settings`, {
			method: "PATCH",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ metaTrackingEnabled: origEnabled }),
		});

		// 7. Rate limit check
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
			"PASS: Endpoint tests (/track/event validation, CORS, admin auth/toggle, rate limit)",
		);

		// 8. ONE real live test via admin test endpoint (wait: call TrackingServices.sendMetaTestEvent or endpoint? Use a separate non-rate-limited or direct call since rlPort used metaTestRateLimit!)
		// Let's call TrackingServices.sendMetaTestEvent directly so the shared rlApp rate limit doesn't block it, and report httpStatus + eventsReceived!
		if (config.meta.pixelId && config.meta.accessToken) {
			const liveRes = await TrackingServices.sendMetaTestEvent({
				clientIpAddress: "127.0.0.1",
				clientUserAgent: "Mishtibag-Verification/1.0",
			});
			console.log(
				`LIVE_META_TEST: success=${liveRes.success} httpStatus=${liveRes.httpStatus ?? "none"} eventsReceived=${liveRes.eventsReceived ?? 0} errorCode=${liveRes.errorCode ?? "none"} reason=${liveRes.errorMessage ?? "ok"}`,
			);
		} else {
			console.log("LIVE_META_TEST: SKIPPED (missing local env vars)");
		}
	} finally {
		server.close();
		rlServer.close();
	}
}

async function main() {
	await runUnitTests();
	await runMockedCapiTests();
	await runDbDeduplicationTests();
	await runEndpointTests();
	await prisma.$disconnect();
}

main().catch(async (err) => {
	console.error("TEST_FAILED:", err instanceof Error ? err.message : err);
	await prisma.$disconnect();
	process.exit(1);
});
