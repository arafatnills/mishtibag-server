import crypto from "node:crypto";
import { type Request, type Response, Router } from "express";
import httpStatus from "http-status";
import config from "../../config";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { sendDailySummaryReport } from "../notification/summary.service";
import { RecommendationServices } from "../recommendation/recommendation.service";

const router = Router();

function isAuthorizedCronRequest(req: Request): boolean {
	const secret = config.cron.secret;
	if (!secret) {
		return false;
	}
	const authHeader = req.headers.authorization;
	if (!authHeader?.startsWith("Bearer ")) {
		return false;
	}
	const token = authHeader.slice("Bearer ".length).trim();
	if (!token) {
		return false;
	}
	const a = Buffer.from(token);
	const b = Buffer.from(secret);
	if (a.length !== b.length) {
		return false;
	}
	return crypto.timingSafeEqual(a, b);
}

const handleDailySummaryCron = catchAsync(
	async (req: Request, res: Response) => {
		if (!isAuthorizedCronRequest(req)) {
			res.status(httpStatus.UNAUTHORIZED).json({
				success: false,
				message: "Unauthorized cron request",
			});
			return;
		}

		const rawDate =
			typeof req.query.date === "string"
				? req.query.date
				: typeof req.body?.date === "string"
					? req.body.date
					: undefined;
		const force = req.query.force === "true" || req.body?.force === true;

		const result = await sendDailySummaryReport({
			date: rawDate,
			force,
			isCron: true,
		});

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: result.skipped
				? `Daily summary skipped (${result.reason})`
				: result.success
					? "Daily summary sent successfully"
					: "Daily summary execution completed with notification warning",
			data: result,
		});
	},
);

router.get("/daily-summary", handleDailySummaryCron);
router.post("/daily-summary", handleDailySummaryCron);

const handleRecalculateFbtCron = catchAsync(
	async (req: Request, res: Response) => {
		if (!isAuthorizedCronRequest(req)) {
			res.status(httpStatus.UNAUTHORIZED).json({
				success: false,
				message: "Unauthorized cron request",
			});
			return;
		}
		const result = await RecommendationServices.recalculateCoPurchases();
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "FBT co-purchase scores recalculated",
			data: result,
		});
	},
);

router.get("/recalculate-fbt", handleRecalculateFbtCron);
router.post("/recalculate-fbt", handleRecalculateFbtCron);

export const CronRoutes = router;
