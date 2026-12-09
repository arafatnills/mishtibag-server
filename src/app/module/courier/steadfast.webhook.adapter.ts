import crypto from "node:crypto";
import type { IParsedSteadfastWebhook } from "./courier.interface";
import { sanitizeSteadfastText } from "./courier.sanitizers";

/**
 * ADJUST TO STEADFAST WEBHOOK DOCS:
 * Isolated adapter for normalizing Steadfast webhook JSON payloads whose exact
 * specification has not yet been provided. Supports flat or nested (`data`,
 * `consignment`, `payload`) shapes cleanly and classifies non-delivery notifications
 * (payout/return list) so they are logged without breaking order delivery state.
 */

function asRecord(val: unknown): Record<string, unknown> | null {
	if (val && typeof val === "object" && !Array.isArray(val)) {
		return val as Record<string, unknown>;
	}
	return null;
}

function firstNonEmptyString(
	sources: Record<string, unknown>[],
	keys: string[],
): string | undefined {
	for (const src of sources) {
		for (const key of keys) {
			const val = src[key];
			if (typeof val === "string" && val.trim()) {
				return sanitizeSteadfastText(val, 200);
			}
			if (typeof val === "number" && Number.isFinite(val)) {
				return String(val);
			}
		}
	}
	return undefined;
}

function parseOptionalDate(
	sources: Record<string, unknown>[],
	keys: string[],
): Date | undefined {
	for (const src of sources) {
		for (const key of keys) {
			const val = src[key];
			if (typeof val === "string" && val.trim()) {
				const d = new Date(val.trim());
				if (!Number.isNaN(d.getTime())) {
					return d;
				}
			}
		}
	}
	return undefined;
}

function parseOptionalNumber(
	sources: Record<string, unknown>[],
	keys: string[],
): number | undefined {
	for (const src of sources) {
		for (const key of keys) {
			const val = src[key];
			if (val === null || val === undefined || val === "") continue;
			const num = Number(val);
			if (Number.isFinite(num)) {
				return Math.round(num);
			}
		}
	}
	return undefined;
}

export function constantTimeTokenEqual(
	provided: string | undefined,
	expected: string | undefined,
): boolean {
	if (!provided || !expected) return false;
	const bufA = Buffer.from(provided, "utf8");
	const bufB = Buffer.from(expected, "utf8");
	if (bufA.length !== bufB.length) {
		// Compare against dummy equal-length buffer so timing does not leak length directly
		crypto.timingSafeEqual(bufA, bufA);
		return false;
	}
	return crypto.timingSafeEqual(bufA, bufB);
}

export function parseSteadfastWebhookPayload(
	rawBody: unknown,
): IParsedSteadfastWebhook {
	const root = asRecord(rawBody) ?? {};
	const sources: Record<string, unknown>[] = [root];

	for (const nestedKey of ["data", "consignment", "payload", "order"]) {
		const nested = asRecord(root[nestedKey]);
		if (nested) {
			sources.push(nested);
		}
	}

	const notificationType = firstNonEmptyString(sources, [
		"notification_type",
		"notificationType",
		"event",
		"type",
	]);

	const invoice = firstNonEmptyString(sources, [
		"invoice",
		"order_number",
		"orderNumber",
	]);
	const consignmentId = firstNonEmptyString(sources, [
		"consignment_id",
		"consignmentId",
		"cid",
	]);
	const trackingCode = firstNonEmptyString(sources, [
		"tracking_code",
		"trackingCode",
	]);

	const courierStatus = firstNonEmptyString(sources, [
		"delivery_status",
		"deliveryStatus",
		"status",
		"state",
	]);
	const returnStatus = firstNonEmptyString(sources, [
		"return_status",
		"returnStatus",
	]);
	const message = firstNonEmptyString(sources, [
		"tracking_message",
		"message",
		"reason",
		"note",
	]);
	const codAmount = parseOptionalNumber(sources, ["cod_amount", "codAmount"]);
	const eventTime = parseOptionalDate(sources, [
		"updated_at",
		"updatedAt",
		"event_time",
		"eventTime",
		"timestamp",
		"created_at",
		"createdAt",
	]);

	const typeLower = (notificationType || "").toLowerCase();
	let kind: IParsedSteadfastWebhook["kind"] = "UNKNOWN";

	if (
		typeLower.includes("payout") ||
		typeLower.includes("payment") ||
		typeLower.includes("balance") ||
		"payout_id" in root ||
		"payment_id" in root
	) {
		kind = "PAYOUT_EVENT";
	} else if (
		typeLower.includes("return") &&
		!invoice &&
		!consignmentId &&
		!courierStatus
	) {
		kind = "RETURN_EVENT";
	} else if (
		(invoice || consignmentId || trackingCode) &&
		(courierStatus || returnStatus)
	) {
		kind = "DELIVERY_STATUS";
	} else if (typeLower.includes("return")) {
		kind = "RETURN_EVENT";
	}

	const eventKey = crypto
		.createHash("sha256")
		.update(
			JSON.stringify({
				kind,
				invoice: invoice || "",
				consignmentId: consignmentId || "",
				trackingCode: trackingCode || "",
				courierStatus: courierStatus || returnStatus || "",
				notificationType: notificationType || "",
				eventTime: eventTime ? eventTime.toISOString() : "",
				// Include canonical body fallback when timestamp is absent so distinct payloads remain distinguishable
				...(eventTime ? {} : { raw: root }),
			}),
		)
		.digest("hex");

	return {
		kind,
		invoice,
		consignmentId,
		trackingCode,
		courierStatus,
		returnStatus,
		notificationType,
		message,
		codAmount,
		eventTime,
		eventKey,
	};
}
