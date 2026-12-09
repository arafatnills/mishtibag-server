import type { RiskLevel } from "./courier.interface";

export interface IParsedFraudCheck {
	riskLevel: RiskLevel;
	totalParcels: number | null;
	deliveredCount: number | null;
	cancelledCount: number | null;
	successRate: number | null;
	scoringDisabled: boolean;
}

function asObj(val: unknown): Record<string, unknown> | null {
	if (val && typeof val === "object" && !Array.isArray(val)) {
		return val as Record<string, unknown>;
	}
	return null;
}

function readNum(
	sources: Record<string, unknown>[],
	keys: string[],
): number | null {
	for (const src of sources) {
		for (const key of keys) {
			const val = src[key];
			if (val === null || val === undefined || val === "") continue;
			const num = Number(val);
			if (Number.isFinite(num) && num >= 0) {
				return num;
			}
		}
	}
	return null;
}

/**
 * Defensive parser for Steadfast `/fraud_check/score/{phone}` response.
 * Since exact response field names vary across accounts/versions, accepts common shapes
 * without crashing or blocking orders automatically.
 */
export function parseSteadfastFraudResponse(raw: unknown): IParsedFraudCheck {
	const root = asObj(raw);
	if (!root) {
		return {
			riskLevel: "UNKNOWN",
			totalParcels: null,
			deliveredCount: null,
			cancelledCount: null,
			successRate: null,
			scoringDisabled: false,
		};
	}

	const sources: Record<string, unknown>[] = [root];
	for (const k of ["data", "summary", "result", "courierData", "score"]) {
		const child = asObj(root[k]);
		if (child) {
			sources.push(child);
			const summaryChild = asObj(child.summary);
			if (summaryChild) {
				sources.push(summaryChild);
			}
		}
	}

	const scoringDisabled = sources.some(
		(s) => s.scoring_disabled === true || s.scoringDisabled === true,
	);

	let delivered = readNum(sources, [
		"total_delivered",
		"delivered",
		"delivered_count",
		"success_count",
		"success",
	]);
	let cancelled = readNum(sources, [
		"total_cancelled",
		"total_cancel",
		"cancelled",
		"cancel",
		"cancelled_count",
		"returned",
		"total_returned",
	]);
	let total = readNum(sources, [
		"total_parcels",
		"total_parcel",
		"total_orders",
		"total_order",
		"total",
	]);

	if (total === null && delivered !== null && cancelled !== null) {
		total = delivered + cancelled;
	}
	if (
		delivered !== null &&
		total !== null &&
		cancelled === null &&
		total >= delivered
	) {
		cancelled = total - delivered;
	}
	if (
		cancelled !== null &&
		total !== null &&
		delivered === null &&
		total >= cancelled
	) {
		delivered = total - cancelled;
	}

	let successRate = readNum(sources, [
		"success_rate",
		"success_ratio",
		"delivery_rate",
		"delivery_ratio",
	]);

	if (
		successRate === null &&
		total !== null &&
		total > 0 &&
		delivered !== null
	) {
		successRate = Math.round((delivered / total) * 1000) / 10;
	}

	const cancelRatioRaw = readNum(sources, [
		"cancel_rate",
		"cancel_ratio",
		"cancellation_ratio",
		"return_rate",
		"return_ratio",
	]);

	const rawRiskString = sources
		.map((s) =>
			typeof s.risk_level === "string"
				? s.risk_level
				: typeof s.risk === "string"
					? s.risk
					: "",
		)
		.find(Boolean)
		?.toUpperCase();

	let riskLevel: RiskLevel = "UNKNOWN";

	if (total !== null && total >= 2 && cancelled !== null) {
		const cancelPct = (cancelled / total) * 100;
		if (cancelPct >= 40 || (cancelled >= 3 && cancelPct >= 35)) {
			riskLevel = "HIGH";
		} else if (cancelPct >= 15 || cancelled >= 2) {
			riskLevel = "MEDIUM";
		} else {
			riskLevel = "LOW";
		}
	} else if (cancelRatioRaw !== null) {
		if (cancelRatioRaw >= 40) riskLevel = "HIGH";
		else if (cancelRatioRaw >= 15) riskLevel = "MEDIUM";
		else riskLevel = "LOW";
	} else if (successRate !== null) {
		if (successRate < 60) riskLevel = "HIGH";
		else if (successRate < 85) riskLevel = "MEDIUM";
		else riskLevel = "LOW";
	} else if (
		rawRiskString === "HIGH" ||
		rawRiskString === "MEDIUM" ||
		rawRiskString === "LOW"
	) {
		riskLevel = rawRiskString;
	}

	return {
		riskLevel,
		totalParcels: total !== null ? Math.round(total) : null,
		deliveredCount: delivered !== null ? Math.round(delivered) : null,
		cancelledCount: cancelled !== null ? Math.round(cancelled) : null,
		successRate,
		scoringDisabled,
	};
}
