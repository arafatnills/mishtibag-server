import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import app from "../app";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import { parseSteadfastFraudResponse } from "../app/module/courier/courier.fraud";
import {
	normalizeSteadfastPhone,
	sanitizeSteadfastText,
	scrubSteadfastCredentials,
	truncateJsonSafe,
} from "../app/module/courier/courier.sanitizers";
import {
	CourierServices,
	resetCourierCachesForTest,
} from "../app/module/courier/courier.service";
import { SteadfastClient } from "../app/module/courier/steadfast.client";
import {
	buildSteadfastOrderPayload,
	canAdvanceOrderStatus,
	extractSteadfastStatusFromResponse,
	extractSteadfastTrackingSteps,
	mapSteadfastStatus,
	validateOrderForBooking,
} from "../app/module/courier/steadfast.mapper";
import {
	constantTimeTokenEqual,
	parseSteadfastWebhookPayload,
} from "../app/module/courier/steadfast.webhook.adapter";
import { jwtUtils } from "../app/utils/jwt";
import {
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
	Role,
} from "../generated/prisma/enums";

const FAKE_API_KEY = "sf-test-key-secret-value-12345";
const FAKE_SECRET_KEY = "sf-test-secret-key-xyz-98765";
const FAKE_WEBHOOK_TOKEN = "sf-webhook-test-token-2026";

function makeJsonResponse(
	status: number,
	body: unknown,
	headers: Record<string, string> = {},
): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", ...headers },
	});
}

async function runUnitTests() {
	// 1. Phone normalization & sanitization
	assert.equal(normalizeSteadfastPhone("+8801712-345678"), "01712345678");
	assert.equal(normalizeSteadfastPhone("8801812345678"), "01812345678");
	assert.equal(normalizeSteadfastPhone("01912345678"), "01912345678");
	assert.equal(normalizeSteadfastPhone("12345"), null);

	const dirty = "Hello {world}; <script>$alert\n\t   test\u0007";
	assert.equal(
		sanitizeSteadfastText(dirty, 100),
		"Hello world script alert test",
	);

	// Truncation boundaries
	const longName = "ক".repeat(150);
	const longAddr = "ঢাকা ".repeat(150);
	const built = buildSteadfastOrderPayload({
		id: "o1",
		orderNumber: "MB-2026-000111",
		customerName: longName,
		phone: "+8801711112222",
		address: longAddr,
		districtName: "ঢাকা",
		thanaName: "ধানমন্ডি",
		grandTotal: 1550,
		paymentMethod: PaymentMethod.COD,
		paymentStatus: PaymentStatus.UNPAID,
		orderStatus: OrderStatus.PENDING,
		isPreOrder: true,
		expectedDeliveryFrom: "2026-12-20T00:00:00Z",
		deliveryNote: `নোট <tag> ${"খ".repeat(500)}`,
	});
	assert.equal(built.errors.length, 0);
	assert.ok(built.payload.recipient_name.length <= 100);
	assert.ok(built.payload.recipient_address.length <= 490);
	assert.ok((built.payload.note || "").length <= 480);
	assert.equal(built.payload.cod_amount, 1550);
	assert.ok((built.payload.note || "").includes("প্রি-অর্ডার"));

	// Paid bKash order -> COD 0
	const paidBkashBuilt = buildSteadfastOrderPayload({
		id: "o2",
		orderNumber: "MB-2026-000112",
		customerName: "রহিম",
		phone: "01711112222",
		address: "বাসা ১২",
		districtName: "রাজশাহী",
		thanaName: "বোয়ালিয়া",
		grandTotal: 1200,
		paymentMethod: PaymentMethod.BKASH,
		paymentStatus: PaymentStatus.PAID,
		orderStatus: OrderStatus.CONFIRMED,
	});
	assert.equal(paidBkashBuilt.payload.cod_amount, 0);

	// Validation rules (cancelled, unverified bKash, override)
	const blockedUnverified = validateOrderForBooking({
		id: "o3",
		orderNumber: "MB-2026-000113",
		customerName: "রহিম",
		phone: "01711112222",
		address: "বাসা ১২, রোড ২",
		districtName: "রাজশাহী",
		thanaName: "বোয়ালিয়া",
		grandTotal: 1200,
		paymentMethod: PaymentMethod.BKASH,
		paymentStatus: PaymentStatus.PENDING_VERIFICATION,
		orderStatus: OrderStatus.PENDING,
	});
	assert.equal(blockedUnverified.ok, false);
	if (!blockedUnverified.ok) {
		assert.equal(blockedUnverified.errorCode, "BKASH_PENDING_VERIFICATION");
	}

	const allowedOverride = validateOrderForBooking(
		{
			id: "o3",
			orderNumber: "MB-2026-000113",
			customerName: "রহিম",
			phone: "01711112222",
			address: "বাসা ১২, রোড ২",
			districtName: "রাজশাহী",
			thanaName: "বোয়ালিয়া",
			grandTotal: 1200,
			paymentMethod: PaymentMethod.BKASH,
			paymentStatus: PaymentStatus.PENDING_VERIFICATION,
			orderStatus: OrderStatus.PENDING,
		},
		{ confirmUnverifiedPayment: true },
	);
	assert.equal(allowedOverride.ok, true);

	// 2. Status mapper for all Steadfast statuses + real recorded response shapes
	assert.equal(mapSteadfastStatus("pending").targetOrderStatus, null);
	assert.equal(
		mapSteadfastStatus("pending").labelEn,
		"Booked, waiting for Steadfast approval/pickup",
	);
	assert.equal(mapSteadfastStatus("in_review").targetOrderStatus, null);
	assert.equal(
		mapSteadfastStatus("in_review").labelEn,
		"Booked, waiting for Steadfast approval/pickup",
	);
	assert.equal(
		mapSteadfastStatus("  In Review  ").normalizedStatus,
		"in_review",
	);
	assert.equal(mapSteadfastStatus("hold").needsAttention, true);
	assert.equal(mapSteadfastStatus("exceptional").needsAttention, true);
	assert.equal(mapSteadfastStatus("unknown").needsAttention, false);
	assert.equal(mapSteadfastStatus("unknown").targetOrderStatus, null);
	assert.equal(
		mapSteadfastStatus("custom_unmapped_state").needsAttention,
		false,
	);
	for (const s of [
		"delivered_approval_pending",
		"partial_delivered_approval_pending",
		"cancelled_approval_pending",
		"unknown_approval_pending",
	]) {
		const m = mapSteadfastStatus(s);
		assert.equal(m.targetOrderStatus, null);
		assert.equal(m.targetPaymentStatus, null);
		assert.equal(m.isApprovalPending, true);
		assert.equal(m.publicStage, "OUT_FOR_UPDATE");
	}

	// Recorded live status response shapes (with synthetic IDs)
	assert.equal(
		extractSteadfastStatusFromResponse({
			status: 200,
			delivery_status: "unknown",
		}),
		"unknown",
	);
	assert.equal(
		extractSteadfastStatusFromResponse({
			status: 200,
			delivery_status: "  in_review ",
		}),
		"in_review",
	);
	assert.equal(
		extractSteadfastStatusFromResponse({
			status: 200,
			data: { delivery_status: "delivered" },
		}),
		"delivered",
	);
	assert.equal(
		extractSteadfastStatusFromResponse({
			status: 200,
			delivery_status: "cancelled",
			return_status: "cancelled_return_proccessing",
		}),
		"cancelled_return_proccessing",
	);
	// Numeric HTTP `status: 200` must never be treated as a delivery status string
	assert.equal(
		extractSteadfastStatusFromResponse({ status: 200 }, "in_review"),
		"in_review",
	);

	// Recorded live `/trackings_by_invoice` payload shape (`tracking` array + `text` + `tracking_type`)
	const extractedLiveSteps = extractSteadfastTrackingSteps({
		status: 200,
		tracking: [
			{
				id: 1001,
				consignment_id: 999111,
				tracking_type: 1,
				text: "Consignment created by Sender(API).",
				status: 1,
				created_at: "2026-12-09T14:12:52.000000Z",
			},
			{
				id: 1002,
				consignment_id: 999111,
				tracking_type: 10,
				text: "Consignment has been removed by User!",
				status: 1,
				created_at: "2026-12-09T14:17:14.000000Z",
			},
		],
	});
	assert.equal(extractedLiveSteps.length, 2);
	assert.equal(extractedLiveSteps[0]?.status, "created");
	assert.equal(
		extractedLiveSteps[0]?.message,
		"Consignment created by Sender(API).",
	);
	assert.equal(extractedLiveSteps[1]?.status, "removed");
	assert.equal(
		extractedLiveSteps[1]?.message,
		"Consignment has been removed by User!",
	);
	assert.equal(
		extractSteadfastTrackingSteps({ status: 200, tracking: [] }).length,
		0,
	);

	const delivered = mapSteadfastStatus("delivered");
	assert.equal(delivered.targetOrderStatus, OrderStatus.DELIVERED);
	assert.equal(delivered.targetPaymentStatus, PaymentStatus.PAID);

	const partial = mapSteadfastStatus("partial_delivered");
	assert.equal(partial.targetOrderStatus, OrderStatus.DELIVERED);
	assert.equal(partial.targetPaymentStatus, null);
	assert.equal(partial.needsAttention, true);
	assert.equal(partial.isPartialDelivery, true);

	const partialReturn = mapSteadfastStatus(
		"partial_delivered_return_proccessing",
	);
	assert.equal(partialReturn.isPartialDelivery, true);
	assert.equal(partialReturn.needsAttention, true);

	const cancelled = mapSteadfastStatus("cancelled");
	assert.equal(cancelled.targetOrderStatus, OrderStatus.RETURNED);
	assert.equal(cancelled.targetPaymentStatus, null);

	const cancelledReturn = mapSteadfastStatus("cancelled_return_received");
	assert.equal(cancelledReturn.targetOrderStatus, OrderStatus.RETURNED);
	assert.equal(cancelledReturn.publicStage, "RETURNED");

	// Order status transition direction & terminal immutability
	assert.equal(
		canAdvanceOrderStatus(OrderStatus.PENDING, OrderStatus.SHIPPED),
		true,
	);
	assert.equal(
		canAdvanceOrderStatus(OrderStatus.SHIPPED, OrderStatus.PROCESSING),
		false,
	);
	assert.equal(
		canAdvanceOrderStatus(OrderStatus.CANCELLED, OrderStatus.DELIVERED),
		false,
	);
	assert.equal(
		canAdvanceOrderStatus(OrderStatus.DELIVERED, OrderStatus.RETURNED),
		false,
	);

	// 3. Fraud-check parser across shapes
	assert.equal(
		parseSteadfastFraudResponse({
			total_parcels: 10,
			total_delivered: 9,
			total_cancel: 1,
		}).riskLevel,
		"LOW",
	);
	assert.equal(
		parseSteadfastFraudResponse({
			data: { summary: { total: 10, delivered: 4, cancelled: 6 } },
		}).riskLevel,
		"HIGH",
	);
	assert.equal(
		parseSteadfastFraudResponse({
			total_orders: 10,
			delivered_count: 8,
			cancelled_count: 2,
		}).riskLevel,
		"MEDIUM",
	);
	assert.equal(parseSteadfastFraudResponse(null).riskLevel, "UNKNOWN");

	const scoringDisabledParsed = parseSteadfastFraudResponse({
		level: null,
		status: 200,
		reasons: [],
		volume_band: "none",
		return_ratio: null,
		total_reports: 0,
		delivery_ratio: null,
		cancelled_count: null,
		delivered_count: null,
		scoring_disabled: true,
		cancellation_ratio: null,
	});
	assert.equal(scoringDisabledParsed.riskLevel, "UNKNOWN");
	assert.equal(scoringDisabledParsed.scoringDisabled, true);
	assert.equal(scoringDisabledParsed.totalParcels, null);
	assert.equal(scoringDisabledParsed.successRate, null);

	// 4. Webhook adapter & security helpers
	const whFlat = parseSteadfastWebhookPayload({
		invoice: "MB-2026-000111",
		consignment_id: 999111,
		delivery_status: "delivered",
		updated_at: "2026-12-09T10:00:00Z",
	});
	assert.equal(whFlat.kind, "DELIVERY_STATUS");
	assert.equal(whFlat.invoice, "MB-2026-000111");
	assert.equal(whFlat.consignmentId, "999111");
	assert.equal(whFlat.courierStatus, "delivered");

	const whPayout = parseSteadfastWebhookPayload({
		notification_type: "payout",
		payout_id: 55,
	});
	assert.equal(whPayout.kind, "PAYOUT_EVENT");

	assert.equal(constantTimeTokenEqual("secret123", "secret123"), true);
	assert.equal(constantTimeTokenEqual("secret123", "secret124"), false);
	assert.equal(constantTimeTokenEqual("short", "muchlonger"), false);
	assert.equal(constantTimeTokenEqual(undefined, "secret"), false);

	const scrubbed = scrubSteadfastCredentials(
		`Failed Api-Key: ${FAKE_API_KEY} secret=${FAKE_SECRET_KEY}`,
		{ apiKey: FAKE_API_KEY, secretKey: FAKE_SECRET_KEY },
	);
	assert.ok(!scrubbed.includes(FAKE_API_KEY));
	assert.ok(!scrubbed.includes(FAKE_SECRET_KEY));
	assert.ok(scrubbed.includes("[REDACTED]"));

	const safeObj = truncateJsonSafe({
		api_key: FAKE_API_KEY,
		nested: "ok",
	}) as Record<string, unknown>;
	assert.equal(safeObj.api_key, "[REDACTED]");
	assert.equal(safeObj.nested, "ok");

	console.log("✔ Unit tests passed");
}

async function runMockedClientBehaviorTests() {
	// 401 Circuit Breaker & Zero Retries
	let authCalls = 0;
	const authClient = new SteadfastClient({
		configOverride: {
			baseUrl: "https://fake-steadfast.local/api/v1",
			apiKey: FAKE_API_KEY,
			secretKey: FAKE_SECRET_KEY,
			webhookToken: FAKE_WEBHOOK_TOKEN,
			timeoutMs: 3000,
			retryDelayMs: 0,
		},
		fetchFn: async () => {
			authCalls += 1;
			return makeJsonResponse(401, { message: "Unauthorized" });
		},
	});
	const r401 = await authClient.getBalance();
	assert.equal(r401.ok, false);
	assert.equal(r401.httpStatus, 401);
	assert.equal(authCalls, 1, "401 must NEVER retry");
	assert.equal(authClient.isCredentialsRejected(), true);
	const rShortCircuit = await authClient.getBalance();
	assert.equal(rShortCircuit.errorCode, "CREDENTIALS_REJECTED_CIRCUIT");
	assert.equal(authCalls, 1, "Subsequent calls must short-circuit");

	// 500 then 200 retry with SAME invoice
	let retryCalls = 0;
	const seenInvoices: string[] = [];
	const retryClient = new SteadfastClient({
		configOverride: {
			baseUrl: "https://fake-steadfast.local/api/v1",
			apiKey: FAKE_API_KEY,
			secretKey: FAKE_SECRET_KEY,
			timeoutMs: 3000,
			retryDelayMs: 5,
		},
		fetchFn: async (_url, init) => {
			retryCalls += 1;
			const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
			if (parsedBody.invoice) seenInvoices.push(parsedBody.invoice);
			if (retryCalls === 1) {
				return makeJsonResponse(500, { message: "Temporary outage" });
			}
			return makeJsonResponse(200, {
				status: 200,
				consignment: {
					consignment_id: 777001,
					tracking_code: "TRK777001",
					status: "in_review",
				},
			});
		},
	});
	const retryRes = await retryClient.createOrder({
		invoice: "MB-2026-999001",
		recipient_name: "Test",
		recipient_phone: "01712345678",
		recipient_address: "Dhaka, Bangladesh",
		cod_amount: 500,
	});
	assert.equal(retryRes.ok, true);
	assert.equal(retryCalls, 2);
	assert.deepEqual(seenInvoices, ["MB-2026-999001", "MB-2026-999001"]);

	// HTTP 200 with in-body failure
	const inBodyClient = new SteadfastClient({
		configOverride: {
			baseUrl: "https://fake-steadfast.local/api/v1",
			apiKey: FAKE_API_KEY,
			secretKey: FAKE_SECRET_KEY,
			timeoutMs: 3000,
			retryDelayMs: 0,
		},
		fetchFn: async () =>
			makeJsonResponse(200, {
				status: 400,
				errors: { invoice: ["The invoice has already been taken."] },
			}),
	});
	const inBodyRes = await inBodyClient.createOrder({
		invoice: "MB-2026-999002",
		recipient_name: "Test",
		recipient_phone: "01712345678",
		recipient_address: "Dhaka, Bangladesh",
		cod_amount: 500,
	});
	assert.equal(inBodyRes.ok, false);
	assert.equal(inBodyRes.errorCode, "IN_BODY_ERROR");

	// 429 cooldown
	let rlCalls = 0;
	const rlClient = new SteadfastClient({
		configOverride: {
			baseUrl: "https://fake-steadfast.local/api/v1",
			apiKey: FAKE_API_KEY,
			secretKey: FAKE_SECRET_KEY,
			timeoutMs: 3000,
			retryDelayMs: 0,
		},
		fetchFn: async () => {
			rlCalls += 1;
			return makeJsonResponse(
				429,
				{ message: "Too many requests" },
				{ "Retry-After": "30" },
			);
		},
	});
	const r429 = await rlClient.getBalance();
	assert.equal(r429.httpStatus, 429);
	assert.equal(rlCalls, 1);
	const r429Second = await rlClient.getBalance();
	assert.equal(r429Second.errorCode, "RATE_LIMITED");
	assert.equal(rlCalls, 1);

	// Timeout (AbortError)
	let timeoutCalls = 0;
	const timeoutClient = new SteadfastClient({
		configOverride: {
			baseUrl: "https://fake-steadfast.local/api/v1",
			apiKey: FAKE_API_KEY,
			secretKey: FAKE_SECRET_KEY,
			timeoutMs: 50,
			retryDelayMs: 0,
		},
		fetchFn: async (_u, init) => {
			timeoutCalls += 1;
			return await new Promise<Response>((_res, rej) => {
				init?.signal?.addEventListener("abort", () => {
					const err = new Error("The operation was aborted");
					err.name = "AbortError";
					rej(err);
				});
			});
		},
	});
	const rTimeout = await timeoutClient.getBalance();
	assert.equal(rTimeout.ok, false);
	assert.equal(rTimeout.errorCode, "TIMEOUT");
	assert.equal(timeoutCalls, 3, "Timeout retries twice then fails cleanly");

	console.log("✔ Mocked SteadfastClient circuit/retry/timeout tests passed");
}

async function runDbIntegrationAndEndpointTests() {
	resetCourierCachesForTest();
	const [district, thana, admin] = await Promise.all([
		prisma.district.findFirst({ orderBy: { id: "asc" } }),
		prisma.thana.findFirst({ orderBy: { id: "asc" } }),
		prisma.user.findFirst({ where: { role: Role.ADMIN } }),
	]);
	assert.ok(district && thana, "Seeded district and thana must exist");
	const adminActor = {
		userId: admin?.id || "00000000-0000-4000-8000-000000000001",
		name: admin?.name || "Test Admin",
	};

	const prefix = `MB-2099-${Date.now().toString().slice(-5)}`;
	const createdOrderIds: string[] = [];
	const testPhone = "01799887766";

	const originalWebhookToken = config.steadfast.webhookToken;
	const prevSetting = await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
	});

	try {
		await prisma.siteSetting.update({
			where: { id: 1 },
			data: { courierEnabled: true },
		});
		config.steadfast.webhookToken = FAKE_WEBHOOK_TOKEN;

		// Create 4 synthetic orders in local/dev DB
		const orderCod = await prisma.order.create({
			data: {
				orderNumber: `${prefix}1`,
				customerName: "টেস্ট কুরিয়ার ১",
				phone: testPhone,
				address: "বাড়ি ১০, রোড ২",
				districtId: district.id,
				thanaId: thana.id,
				districtName: district.nameBn,
				thanaName: thana.nameBn,
				subtotal: 1000,
				discount: 0,
				deliveryCharge: 80,
				grandTotal: 1080,
				paymentMethod: PaymentMethod.COD,
				paymentStatus: PaymentStatus.UNPAID,
				orderStatus: OrderStatus.CONFIRMED,
				payment: {
					create: {
						method: PaymentMethod.COD,
						provider: "COD",
						status: PaymentStatus.UNPAID,
						amount: 1080,
					},
				},
			},
		});
		createdOrderIds.push(orderCod.id);

		const orderPartial = await prisma.order.create({
			data: {
				orderNumber: `${prefix}2`,
				customerName: "টেস্ট কুরিয়ার ২",
				phone: testPhone,
				address: "বাড়ি ২০, রোড ৩",
				districtId: district.id,
				thanaId: thana.id,
				districtName: district.nameBn,
				thanaName: thana.nameBn,
				subtotal: 500,
				discount: 0,
				deliveryCharge: 80,
				grandTotal: 580,
				paymentMethod: PaymentMethod.COD,
				paymentStatus: PaymentStatus.UNPAID,
				orderStatus: OrderStatus.PENDING,
			},
		});
		createdOrderIds.push(orderPartial.id);

		const orderCancelFail = await prisma.order.create({
			data: {
				orderNumber: `${prefix}3`,
				customerName: "টেস্ট কুরিয়ার ৩",
				phone: testPhone,
				address: "বাড়ি ৩০, রোড ৪",
				districtId: district.id,
				thanaId: thana.id,
				districtName: district.nameBn,
				thanaName: thana.nameBn,
				subtotal: 400,
				discount: 0,
				deliveryCharge: 60,
				grandTotal: 460,
				paymentMethod: PaymentMethod.COD,
				paymentStatus: PaymentStatus.UNPAID,
				orderStatus: OrderStatus.CANCELLED,
			},
		});
		createdOrderIds.push(orderCancelFail.id);

		const orderBkashUnverified = await prisma.order.create({
			data: {
				orderNumber: `${prefix}4`,
				customerName: "টেস্ট বিকাশ",
				phone: testPhone,
				address: "বাড়ি ৪০, রোড ৫",
				districtId: district.id,
				thanaId: thana.id,
				districtName: district.nameBn,
				thanaName: thana.nameBn,
				subtotal: 600,
				discount: 0,
				deliveryCharge: 80,
				grandTotal: 680,
				paymentMethod: PaymentMethod.BKASH,
				paymentStatus: PaymentStatus.PENDING_VERIFICATION,
				orderStatus: OrderStatus.PENDING,
			},
		});
		createdOrderIds.push(orderBkashUnverified.id);

		// Fake Steadfast API server simulator
		let apiBookCalls = 0;
		let apiStatusCalls = 0;
		let mockNextDeliveryStatus = "hold";
		const mockClient = new SteadfastClient({
			configOverride: {
				baseUrl: "https://fake-steadfast.local/api/v1",
				apiKey: FAKE_API_KEY,
				secretKey: FAKE_SECRET_KEY,
				webhookToken: FAKE_WEBHOOK_TOKEN,
				timeoutMs: 5000,
				retryDelayMs: 0,
			},
			fetchFn: async (input, init) => {
				const urlStr = String(input);
				if (urlStr.endsWith("/create_order")) {
					apiBookCalls += 1;
					const body = JSON.parse(String(init?.body || "{}"));
					if (body.invoice === `${prefix}4`) {
						return makeJsonResponse(422, {
							errors: { recipient_address: ["Mock failure for bulk test"] },
						});
					}
					const cid = body.invoice === `${prefix}1` ? 881122 : 881133;
					return makeJsonResponse(200, {
						status: 200,
						consignment: {
							consignment_id: cid,
							tracking_code: `TRK-${body.invoice.slice(-4)}`,
							invoice: body.invoice,
							status: "in_review",
						},
					});
				}
				if (urlStr.includes("/status_with_return_status_by_cid/")) {
					apiStatusCalls += 1;
					return makeJsonResponse(200, {
						status: 200,
						delivery_status: mockNextDeliveryStatus,
						updated_at: new Date().toISOString(),
					});
				}
				if (urlStr.includes("/trackings_by_invoice/")) {
					return makeJsonResponse(200, {
						status: 200,
						tracking: [
							{
								id: 101,
								consignment_id: 881122,
								tracking_type: 1,
								text: "Consignment created by Sender(API).",
								status: 1,
								created_at: "2026-12-09T14:12:52.000000Z",
							},
							{
								id: 102,
								consignment_id: 881122,
								tracking_type: 10,
								text: "Consignment has been removed by User!",
								status: 1,
								created_at: "2026-12-09T14:17:14.000000Z",
							},
						],
					});
				}
				if (urlStr.includes("/fraud_check/score/")) {
					return makeJsonResponse(200, {
						total_parcels: 12,
						total_delivered: 11,
						total_cancel: 1,
					});
				}
				return makeJsonResponse(404, { message: "Not found" });
			},
		});

		// A. Concurrent double-click test -> ONLY ONE Steadfast POST /create_order fires!
		const concurrent = await Promise.allSettled([
			CourierServices.bookOrder(orderCod.id, {}, adminActor, {
				client: mockClient,
			}),
			CourierServices.bookOrder(orderCod.id, {}, adminActor, {
				client: mockClient,
			}),
		]);
		const fulfilledCount = concurrent.filter(
			(r) => r.status === "fulfilled",
		).length;
		const rejectedCount = concurrent.filter(
			(r) => r.status === "rejected",
		).length;
		assert.equal(fulfilledCount, 1, "Only one concurrent booking may win");
		assert.equal(rejectedCount, 1, "Second concurrent booking must reject");
		assert.equal(apiBookCalls, 1, "Steadfast API called only ONCE");

		const afterBook = await prisma.order.findUniqueOrThrow({
			where: { id: orderCod.id },
		});
		assert.equal(afterBook.consignmentId, "881122");
		assert.equal(afterBook.trackingCode, `TRK-${prefix.slice(-3)}1`);
		assert.equal(afterBook.orderStatus, OrderStatus.SHIPPED);

		// B. Refresh 60s cache check
		const cachedRefresh = await CourierServices.refreshOrderStatus(
			orderCod.id,
			{ client: mockClient },
		);
		assert.equal(cachedRefresh.cached, true);
		assert.equal(apiStatusCalls, 0);

		// Force window expiry -> hits Steadfast & maps "hold" -> needsAttention = true
		await prisma.order.update({
			where: { id: orderCod.id },
			data: { courierStatusUpdatedAt: new Date(Date.now() - 90_000) },
		});
		const liveRefresh = await CourierServices.refreshOrderStatus(orderCod.id, {
			client: mockClient,
		});
		assert.equal(liveRefresh.cached, false);
		assert.equal(apiStatusCalls, 1);
		assert.equal(liveRefresh.order.courierStatus, "hold");
		assert.equal(liveRefresh.order.courierNeedsAttention, true);
		assert.equal(liveRefresh.order.orderStatus, OrderStatus.SHIPPED);

		// Idempotent refresh with "unknown" must set needsAttention=false & keep orderStatus SHIPPED
		mockNextDeliveryStatus = "unknown";
		await prisma.order.update({
			where: { id: orderCod.id },
			data: { courierStatusUpdatedAt: new Date(Date.now() - 90_000) },
		});
		const unknownRefresh1 = await CourierServices.refreshOrderStatus(
			orderCod.id,
			{
				client: mockClient,
			},
		);
		assert.equal(unknownRefresh1.order.courierStatus, "unknown");
		assert.equal(unknownRefresh1.order.courierNeedsAttention, false);
		assert.equal(unknownRefresh1.order.orderStatus, OrderStatus.SHIPPED);

		// Re-refresh with "unknown" stays idempotent (orderStatus, paymentStatus, courierNeedsAttention unchanged)
		await prisma.order.update({
			where: { id: orderCod.id },
			data: { courierStatusUpdatedAt: new Date(Date.now() - 90_000) },
		});
		const unknownRefresh2 = await CourierServices.refreshOrderStatus(
			orderCod.id,
			{
				client: mockClient,
			},
		);
		assert.equal(unknownRefresh2.order.courierStatus, "unknown");
		assert.equal(unknownRefresh2.order.courierNeedsAttention, false);
		assert.equal(unknownRefresh2.order.orderStatus, OrderStatus.SHIPPED);
		assert.equal(unknownRefresh2.order.paymentStatus, PaymentStatus.UNPAID);

		// Live /trackings_by_invoice extraction returns 2 steps from `tracking` array
		const trackStepsRes = await CourierServices.getOrderTrackings(orderCod.id, {
			client: mockClient,
		});
		assert.equal(trackStepsRes.steps.length, 2);
		assert.equal(trackStepsRes.steps[0]?.status, "created");
		assert.equal(trackStepsRes.steps[1]?.status, "removed");
		const publicStepsRes = await CourierServices.getPublicTrackSteps(
			{ orderNumber: `${prefix}1` },
			{ client: mockClient },
		);
		assert.equal(publicStepsRes.available, true);
		assert.equal(publicStepsRes.steps.length, 2);
		assert.equal(publicStepsRes.steps[0]?.stage, "BOOKED");

		// C. Bulk booking with mixed results: orderPartial (booked), orderCod (skipped), orderCancelFail (skipped), orderBkashUnverified (failed 422 via override)
		const bulk = await CourierServices.bulkBookOrders(
			{
				orderIds: [
					orderPartial.id,
					orderCod.id,
					orderCancelFail.id,
					orderBkashUnverified.id,
				],
				confirmUnverifiedPayment: true,
			},
			adminActor,
			{ client: mockClient },
		);
		assert.equal(bulk.summary.booked, 1);
		assert.equal(bulk.summary.skipped, 2);
		assert.equal(bulk.summary.failed, 1);
		const partialAfterBulk = await prisma.order.findUniqueOrThrow({
			where: { id: orderPartial.id },
		});
		assert.equal(partialAfterBulk.consignmentId, "881133");

		// D. Webhook tests: delivered (COD -> PAID), partial_delivered (stays UNPAID, needsAttention), duplicate ignored, manual change protection
		const whDelivered = await CourierServices.handleWebhook(
			{ authorization: `Bearer ${FAKE_WEBHOOK_TOKEN}` },
			{
				invoice: `${prefix}1`,
				consignment_id: 881122,
				delivery_status: "delivered",
				updated_at: new Date().toISOString(),
			},
		);
		assert.equal(whDelivered.processingStatus, "PROCESSED");
		const codDeliveredDb = await prisma.order.findUniqueOrThrow({
			where: { id: orderCod.id },
			include: { payment: true },
		});
		assert.equal(codDeliveredDb.orderStatus, OrderStatus.DELIVERED);
		assert.equal(codDeliveredDb.paymentStatus, PaymentStatus.PAID);
		assert.equal(codDeliveredDb.payment?.status, PaymentStatus.PAID);

		// Duplicate same webhook
		const whDup = await CourierServices.handleWebhook(
			{ authorization: `Bearer ${FAKE_WEBHOOK_TOKEN}` },
			{
				invoice: `${prefix}1`,
				consignment_id: 881122,
				delivery_status: "delivered",
				updated_at: whDelivered.courierStatus
					? codDeliveredDb.courierStatusUpdatedAt?.toISOString()
					: undefined,
			},
		);
		// Send identical payload via raw body variable:
		const exactPayload = {
			invoice: `${prefix}2`,
			consignment_id: 881133,
			delivery_status: "partial_delivered",
			updated_at: new Date(Date.now() + 1000).toISOString(),
		};
		const whPartial = await CourierServices.handleWebhook(
			{ webhookTokenHeader: FAKE_WEBHOOK_TOKEN },
			exactPayload,
		);
		assert.equal(whPartial.processingStatus, "PROCESSED");
		const partialDb = await prisma.order.findUniqueOrThrow({
			where: { id: orderPartial.id },
		});
		assert.equal(partialDb.orderStatus, OrderStatus.DELIVERED);
		assert.equal(partialDb.paymentStatus, PaymentStatus.UNPAID);
		assert.equal(partialDb.courierNeedsAttention, true);

		const whExactDup = await CourierServices.handleWebhook(
			{ webhookTokenHeader: FAKE_WEBHOOK_TOKEN },
			exactPayload,
		);
		assert.equal(whExactDup.duplicate, true);

		// Unknown payload + unmatched order -> 200 IGNORED
		const whUnknown = await CourierServices.handleWebhook(
			{ authorization: `Bearer ${FAKE_WEBHOOK_TOKEN}` },
			{ invoice: "MB-2099-NOPE", delivery_status: "in_review" },
		);
		assert.equal(whUnknown.accepted, true);
		assert.equal(whUnknown.processingStatus, "IGNORED");
		assert.ok(whDup.accepted);

		// Fraud risk helper & 24h DB cache
		const risk = await CourierServices.getCustomerRisk(testPhone, {
			client: mockClient,
			refresh: true,
		});
		assert.equal(risk.riskLevel, "LOW");
		assert.equal(risk.totalParcels, 12);

		// E. HTTP Endpoint checks on localhost Express server
		const server = http.createServer(app);
		await new Promise<void>((resolve) =>
			server.listen(0, "127.0.0.1", resolve),
		);
		const port = (server.address() as { port: number }).port;
		const baseApi = `http://127.0.0.1:${port}/api/v1`;

		try {
			const adminJwt = jwtUtils.createToken(
				{
					userId: adminActor.userId,
					email: admin?.email || "admin@mishtibag.com",
					name: adminActor.name,
					role: Role.ADMIN,
				},
				config.jwt_access_secret,
				"15m",
			);

			// Unauthenticated rejected 401
			const unauth = await fetch(`${baseApi}/admin/courier/steadfast/status`);
			assert.equal(unauth.status, 401);

			// Admin status never exposes secrets
			const statusRes = await fetch(
				`${baseApi}/admin/courier/steadfast/status`,
				{
					headers: { Authorization: `Bearer ${adminJwt}` },
				},
			);
			assert.equal(statusRes.status, 200);
			const statusText = await statusRes.text();
			assert.ok(!statusText.includes(FAKE_API_KEY));
			assert.ok(!statusText.includes(FAKE_SECRET_KEY));
			assert.ok(!statusText.includes(FAKE_WEBHOOK_TOKEN));

			// Separated paginated logs route works cleanly
			const logsRes = await fetch(
				`${baseApi}/admin/courier/steadfast/logs?page=1&limit=5`,
				{ headers: { Authorization: `Bearer ${adminJwt}` } },
			);
			assert.equal(logsRes.status, 200);

			// Validation 400 on invalid bulk payload
			const badBulk = await fetch(
				`${baseApi}/admin/courier/steadfast/bulk-book`,
				{
					method: "POST",
					headers: {
						Authorization: `Bearer ${adminJwt}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify({ orderIds: [] }),
				},
			);
			assert.equal(badBulk.status, 400);

			// Webhook HTTP 401 with bad token, 200 with valid token
			const badWebhook = await fetch(`${baseApi}/webhooks/steadfast`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: "Bearer wrong-token",
				},
				body: JSON.stringify({ event: "ping" }),
			});
			assert.equal(badWebhook.status, 401);

			// Filter orders via courierAttention=true
			const attentionListRes = await fetch(
				`${baseApi}/orders/admin/all?courierAttention=true&search=${prefix}`,
				{ headers: { Authorization: `Bearer ${adminJwt}` } },
			);
			assert.equal(attentionListRes.status, 200);
			const attentionJson = (await attentionListRes.json()) as {
				data: Array<{ orderNumber: string }>;
			};
			assert.ok(attentionJson.data.some((o) => o.orderNumber === `${prefix}2`));

			// Public track order exposes trackingCode safely & hides consignmentId
			const trackRes = await fetch(
				`${baseApi}/orders/track?orderNumber=${prefix}1`,
			);
			assert.equal(trackRes.status, 200);
			const trackBody = await trackRes.text();
			assert.ok(
				!trackBody.includes("881122"),
				"consignmentId must NEVER be public",
			);
			assert.ok(trackBody.includes("TRK-"), "trackingCode must appear safely");

			// Clean up test HTTP endpoint unused express import warning avoid
			assert.ok(typeof express === "function");
		} finally {
			server.closeAllConnections();
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}

		console.log("✔ DB integration & Express HTTP endpoint tests passed");
	} finally {
		config.steadfast.webhookToken = originalWebhookToken;
		await prisma.siteSetting
			.update({
				where: { id: 1 },
				data: { courierEnabled: prevSetting.courierEnabled },
			})
			.catch(() => {});
		await prisma.courierEvent
			.deleteMany({
				where: {
					OR: [
						{ orderId: { in: createdOrderIds } },
						{ status: { in: ["in_review", "DELIVERY_STATUS"] }, orderId: null },
					],
				},
			})
			.catch(() => {});
		await prisma.courierFraudCache
			.deleteMany({ where: { phone: testPhone } })
			.catch(() => {});
		await prisma.order
			.deleteMany({ where: { id: { in: createdOrderIds } } })
			.catch(() => {});
	}
}

async function runReadOnlyLiveApiCheck() {
	const rt = new SteadfastClient().getRuntimeConfig();
	const client = new SteadfastClient({ configOverride: { retryDelayMs: 0 } });

	const ping = await client.ping();
	console.log(`Read-only GET /ping -> HTTP ${ping.httpStatus} (ok=${ping.ok})`);

	if (!rt.apiKey || !rt.secretKey) {
		console.log(
			"Read-only authenticated Steadfast checks skipped (keys not in env)",
		);
		return;
	}

	const bal = await client.getBalance();
	console.log(
		`Read-only GET /get_balance -> HTTP ${bal.httpStatus} (ok=${bal.ok})`,
	);
	if (bal.httpStatus === 401) {
		console.log("Stopping live read-only checks immediately due to 401");
		return;
	}

	const states = await client.getParcelStates();
	console.log(
		`Read-only GET /parcel_states -> HTTP ${states.httpStatus} (ok=${states.ok})`,
	);
	if (states.httpStatus === 401) return;

	const ps = await client.getPoliceStations();
	console.log(
		`Read-only GET /police_stations -> HTTP ${ps.httpStatus} (isArray=${Array.isArray(ps.data)})`,
	);
	if (ps.httpStatus === 401) return;

	const missing = await client.getStatusByInvoice("NONEXISTENT-TEST-0001");
	console.log(
		`Read-only GET /status_by_invoice/NONEXISTENT-TEST-0001 -> HTTP ${missing.httpStatus}`,
	);
	if (missing.httpStatus === 401) {
		console.log(
			"Stopping live read-only checks immediately due to 401 on invoice lookup",
		);
		return;
	}

	// Optional single fake phone fraud check
	const fraud = await client.getFraudCheckScore("01700000000");
	console.log(
		`Read-only GET /fraud_check/score/01700000000 -> HTTP ${fraud.httpStatus} (ok=${fraud.ok})`,
	);
}

async function main() {
	try {
		await runUnitTests();
		await runMockedClientBehaviorTests();
		await runDbIntegrationAndEndpointTests();
		await runReadOnlyLiveApiCheck();
		console.log("✅ All Steadfast Courier verification tests passed!");
	} finally {
		await prisma.$disconnect();
	}
}

main().catch((err) => {
	console.error("Test suite failed:", err);
	process.exit(1);
});
