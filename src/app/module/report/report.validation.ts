import { subDays } from "date-fns";
import httpStatus from "http-status";
import z from "zod";
import { OrderSource } from "../../../generated/prisma/enums";
import { AppError } from "../../utils/AppError";
import {
	formatDhakaDateKey,
	parseDhakaDateEnd,
	parseDhakaDateStart,
} from "../../utils/helpers";
import type { IResolvedReportRange } from "./report.interface";

export const MAX_REPORT_RANGE_DAYS = 366;
export const MAX_CSV_EXPORT_ROWS = 20000;

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const ReportRangeQueryZodSchema = z.object({
	dateFrom: z
		.string()
		.trim()
		.regex(DATE_REGEX, "Invalid dateFrom (YYYY-MM-DD)")
		.optional(),
	dateTo: z
		.string()
		.trim()
		.regex(DATE_REGEX, "Invalid dateTo (YYYY-MM-DD)")
		.optional(),
	orderSource: z.enum(OrderSource).optional(),
});

export const PaginatedReportQueryZodSchema = ReportRangeQueryZodSchema.extend({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(15),
});

export function resolveDhakaReportRange(
	rawDateFrom?: string,
	rawDateTo?: string,
): IResolvedReportRange {
	const todayKey = formatDhakaDateKey(new Date());
	const defaultFromKey = formatDhakaDateKey(
		subDays(parseDhakaDateStart(todayKey) ?? new Date(), 29),
	);

	const dateFrom = rawDateFrom?.trim() || defaultFromKey;
	const dateTo = rawDateTo?.trim() || todayKey;

	if (!DATE_REGEX.test(dateFrom) || !DATE_REGEX.test(dateTo)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Invalid date format. Expected YYYY-MM-DD.",
		);
	}

	const fromUtc = parseDhakaDateStart(dateFrom);
	const toUtc = parseDhakaDateEnd(dateTo);

	if (
		!fromUtc ||
		!toUtc ||
		Number.isNaN(fromUtc.getTime()) ||
		Number.isNaN(toUtc.getTime())
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Invalid report dates provided.",
		);
	}

	// Verify normalized calendar roundtrip (rejects e.g. 2026-02-31)
	if (
		formatDhakaDateKey(fromUtc) !== dateFrom ||
		formatDhakaDateKey(toUtc) !== dateTo
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Invalid calendar date in range.",
		);
	}

	if (fromUtc > toUtc) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"dateFrom cannot be after dateTo.",
		);
	}

	const toUtcStart = parseDhakaDateStart(dateTo) ?? fromUtc;
	const dayCount =
		Math.round((toUtcStart.getTime() - fromUtc.getTime()) / 86400000) + 1;

	if (dayCount > MAX_REPORT_RANGE_DAYS) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Report date range cannot exceed ${MAX_REPORT_RANGE_DAYS} days.`,
		);
	}

	const prevToUtcStart = subDays(fromUtc, 1);
	const prevFromUtc = subDays(fromUtc, dayCount);
	const prevFrom = formatDhakaDateKey(prevFromUtc);
	const prevTo = formatDhakaDateKey(prevToUtcStart);
	const prevToUtc = parseDhakaDateEnd(prevTo) ?? toUtc;

	return {
		dateFrom,
		dateTo,
		fromUtc,
		toUtc,
		prevFrom,
		prevTo,
		prevFromUtc,
		prevToUtc,
		dayCount,
	};
}
