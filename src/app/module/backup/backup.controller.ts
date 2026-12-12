import crypto from "node:crypto";
import type { Request, Response } from "express";
import httpStatus from "http-status";
import z from "zod";
import config, { parseTelegramChatIds } from "../../config";
import { prisma } from "../../lib/prisma";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import {
	escapeTelegramHtml,
	sendTelegramCustomHtmlNotice,
} from "../notification/telegram.service";

const BackupHeartbeatZodSchema = z.object({
	status: z.enum(["SUCCESS", "FAILED"]),
	sizeBytes: z.coerce.number().min(0).optional(),
	source: z.string().trim().max(80).optional(),
	errorMessage: z.string().trim().max(300).optional(),
});

function isAuthorizedHeartbeat(req: Request): boolean {
	const token = config.backup.heartbeatToken;
	if (!token) {
		return false;
	}
	const authHeader = req.headers.authorization;
	if (!authHeader?.startsWith("Bearer ")) {
		return false;
	}
	const candidate = authHeader.slice("Bearer ".length).trim();
	if (!candidate) {
		return false;
	}
	const a = Buffer.from(candidate);
	const b = Buffer.from(token);
	if (a.length !== b.length) {
		return false;
	}
	return crypto.timingSafeEqual(a, b);
}

const recordHeartbeat = catchAsync(async (req: Request, res: Response) => {
	if (!isAuthorizedHeartbeat(req)) {
		res.status(httpStatus.UNAUTHORIZED).json({
			success: false,
			message: "Unauthorized backup heartbeat",
		});
		return;
	}

	const parsed = BackupHeartbeatZodSchema.safeParse(req.body);
	if (!parsed.success) {
		res.status(httpStatus.BAD_REQUEST).json({
			success: false,
			message: "Invalid backup heartbeat payload",
			errorDetails: parsed.error.flatten(),
		});
		return;
	}

	const { status, sizeBytes, source, errorMessage } = parsed.data;
	const now = new Date();

	const setting = await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {
			lastBackupAt: now,
			lastBackupStatus: status,
			...(sizeBytes !== undefined && { lastBackupSizeBytes: sizeBytes }),
			...(source && { lastBackupSource: source }),
		},
		create: {
			id: 1,
			lastBackupAt: now,
			lastBackupStatus: status,
			lastBackupSizeBytes: sizeBytes ?? null,
			lastBackupSource: source ?? null,
		},
	});

	if (status === "FAILED") {
		try {
			const extraIds = parseTelegramChatIds(setting.telegramExtraChatIds);
			const chatIds = [...new Set([...config.telegram.chatIds, ...extraIds])];
			if (
				setting.telegramAlertsEnabled &&
				config.telegram.botToken &&
				chatIds.length > 0
			) {
				const safeSource = escapeTelegramHtml(source || "unknown", 60);
				const safeErr = errorMessage
					? `\nকারণ: ${escapeTelegramHtml(errorMessage, 180)}`
					: "";
				const html = `🚨 <b>ডাটাবেস ব্যাকআপ ব্যর্থ হয়েছে!</b>\nউৎস: ${safeSource}${safeErr}`;
				const tgResult = await sendTelegramCustomHtmlNotice(html, {
					configOverride: { chatIds },
				});
				await prisma.notificationLog.create({
					data: {
						type: "BACKUP_ALERT",
						channel: "TELEGRAM",
						status: tgResult.success ? "SENT" : "FAILED",
						errorCode: tgResult.errorCode ?? null,
						errorMessage: tgResult.errorMessage ?? null,
						providerMessageId: tgResult.messageId ?? null,
					},
				});
			}
		} catch {
			// Never fail heartbeat response due to notification error
		}
	}

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Backup heartbeat recorded",
		data: {
			status,
			recordedAt: now,
			sizeBytes: setting.lastBackupSizeBytes,
			source: setting.lastBackupSource,
		},
	});
});

const getBackupHealth = catchAsync(async (_req: Request, res: Response) => {
	res.setHeader("Cache-Control", "no-store");
	const setting = await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
		select: {
			lastBackupAt: true,
			lastBackupStatus: true,
			lastBackupSizeBytes: true,
			lastBackupSource: true,
		},
	});

	const now = new Date();
	const ageHours = setting.lastBackupAt
		? Math.round(
				((now.getTime() - setting.lastBackupAt.getTime()) / 3600000) * 10,
			) / 10
		: null;
	const isStaleOrMissing =
		!setting.lastBackupAt ||
		setting.lastBackupStatus !== "SUCCESS" ||
		(ageHours !== null && ageHours > 36);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Backup health retrieved successfully",
		data: {
			lastBackupAt: setting.lastBackupAt,
			lastBackupStatus: setting.lastBackupStatus,
			lastBackupSizeBytes: setting.lastBackupSizeBytes,
			lastBackupSource: setting.lastBackupSource,
			ageHours,
			isStaleOrMissing,
			heartbeatConfigured: Boolean(config.backup.heartbeatToken),
		},
	});
});

export const BackupController = {
	recordHeartbeat,
	getBackupHealth,
};
