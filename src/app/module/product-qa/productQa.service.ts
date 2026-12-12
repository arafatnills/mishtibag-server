import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import { QaStatus } from "../../../generated/prisma/enums";
import config, { parseTelegramChatIds } from "../../config";
import { prisma } from "../../lib/prisma";
import type { RequestUser } from "../../middleware/checkAuth";
import { AppError } from "../../utils/AppError";
import { normalizePhoneSearch } from "../../utils/helpers";
import { parseQuery } from "../../utils/queryValidation";
import { BrandServices } from "../brand/brand.service";
import {
	escapeTelegramHtml,
	sendTelegramCustomHtmlNotice,
} from "../notification/telegram.service";
import {
	AdminQaListQueryZodSchema,
	PublicProductQaQueryZodSchema,
} from "./productQa.validation";

export function sanitizeQaText(raw: string, maxLen: number): string {
	return raw
		.replace(/<[^>]*>/g, "")
		// biome-ignore lint/suspicious/noControlCharactersInRegex: Strip control bytes cleanly
		.replace(/[\u0000-\u001F\u007F]/g, " ")
		.replace(/\s{2,}/g, " ")
		.trim()
		.slice(0, maxLen);
}

export function parseBlockedWords(raw: string | null | undefined): string[] {
	if (!raw) return [];
	return raw
		.split(/[,\n]+/)
		.map((w) => w.trim().toLowerCase())
		.filter((w) => w.length >= 2);
}

export function containsBlockedWord(
	text: string,
	blockedWordsRaw: string | null | undefined,
): boolean {
	const words = parseBlockedWords(blockedWordsRaw);
	if (words.length === 0) return false;
	const lower = text.toLowerCase();
	return words.some((word) => lower.includes(word));
}

export function toPublicQaDto(row: {
	id: string;
	productId: string;
	customerName: string;
	question: string;
	answer: string | null;
	answeredAt: Date | null;
	createdAt: Date;
}) {
	return {
		id: row.id,
		productId: row.productId,
		customerName: row.customerName,
		question: row.question,
		answer: row.answer,
		answeredAt: row.answeredAt,
		createdAt: row.createdAt,
	};
}

async function getQaSettingsRow() {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
		select: {
			qaAutoApprove: true,
			qaTelegramAlert: true,
			qaBlockedWords: true,
			telegramAlertsEnabled: true,
			telegramExtraChatIds: true,
		},
	});
}

const getPublicProductQuestions = async (
	productId: string,
	rawQuery: unknown = {},
) => {
	const query = parseQuery(PublicProductQaQueryZodSchema, rawQuery);
	const skip = (query.page - 1) * query.limit;

	const where: Prisma.ProductQuestionWhereInput = {
		productId,
		status: QaStatus.APPROVED,
		isActive: true,
		answer: { not: null },
		NOT: { answer: "" },
	};

	const [rows, total] = await Promise.all([
		prisma.productQuestion.findMany({
			where,
			select: {
				id: true,
				productId: true,
				customerName: true,
				question: true,
				answer: true,
				answeredAt: true,
				createdAt: true,
			},
			orderBy: [{ answeredAt: "desc" }, { createdAt: "desc" }],
			skip,
			take: query.limit,
		}),
		prisma.productQuestion.count({ where }),
	]);

	return {
		data: rows.map(toPublicQaDto),
		meta: {
			page: query.page,
			limit: query.limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / query.limit)),
		},
	};
};

const createPublicQuestion = async (
	payload: {
		productId: string;
		customerName: string;
		phone?: string;
		question: string;
		website?: string;
	},
	ipAddress?: string,
) => {
	if (payload.website && payload.website.trim().length > 0) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Invalid submission",
			"",
			"SPAM_DETECTED",
		);
	}

	const product = await prisma.product.findUnique({
		where: { id: payload.productId },
		select: { id: true, isActive: true, nameBn: true, slug: true },
	});
	if (!product?.isActive) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}

	const settings = await getQaSettingsRow();
	const safeName = sanitizeQaText(payload.customerName, 80);
	const safeQuestion = sanitizeQaText(payload.question, 600);

	if (safeName.length < 2 || safeQuestion.length < 5) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"অনুগ্রহ করে সঠিক নাম এবং প্রশ্ন লিখুন",
		);
	}

	if (
		containsBlockedWord(safeQuestion, settings.qaBlockedWords) ||
		containsBlockedWord(safeName, settings.qaBlockedWords)
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"আপনার প্রশ্নে অনুপযুক্ত শব্দ রয়েছে",
			"",
			"BLOCKED_WORD",
		);
	}

	const initialStatus = settings.qaAutoApprove
		? QaStatus.APPROVED
		: QaStatus.PENDING;

	const created = await prisma.productQuestion.create({
		data: {
			productId: product.id,
			customerName: safeName,
			phone: payload.phone ?? null,
			question: safeQuestion,
			status: initialStatus,
			isActive: true,
			ipAddress: ipAddress?.slice(0, 64) ?? null,
		},
		select: {
			id: true,
			productId: true,
			customerName: true,
			question: true,
			status: true,
			createdAt: true,
		},
	});

	// Optional Telegram alert (non-blocking)
	if (settings.qaTelegramAlert && settings.telegramAlertsEnabled) {
		try {
			const brandConfig = await BrandServices.getPublishedSiteConfig();
			const extraChatIds = parseTelegramChatIds(settings.telegramExtraChatIds);
			const chatIds = [
				...new Set([...config.telegram.chatIds, ...extraChatIds]),
			];
			if (
				brandConfig.features.telegramAlerts &&
				config.telegram.botToken &&
				chatIds.length > 0
			) {
				const clientBase = (
					config.primary_client_url || "https://mishtibag-client.vercel.app"
				)
					.trim()
					.replace(/\/+$/, "");
				const html = [
					"❓ <b>নতুন পণ্য প্রশ্ন এসেছে (Product Q&amp;A)</b>",
					"",
					`পণ্য: <b>${escapeTelegramHtml(product.nameBn, 80)}</b>`,
					`গ্রাহক: ${escapeTelegramHtml(safeName, 60)}`,
					`প্রশ্ন: <i>${escapeTelegramHtml(safeQuestion, 300)}</i>`,
					"",
					`<a href="${escapeTelegramHtml(`${clientBase}/admin/product-qa`, 200)}">উত্তর দিন →</a>`,
				].join("\n");
				void sendTelegramCustomHtmlNotice(html, {
					configOverride: { chatIds },
				}).catch(() => {});
			}
		} catch {
			// Never fail question creation if alert errors
		}
	}

	return {
		id: created.id,
		productId: created.productId,
		customerName: created.customerName,
		question: created.question,
		status: created.status,
		createdAt: created.createdAt,
	};
};

const getUnansweredCount = async () => {
	const count = await prisma.productQuestion.count({
		where: {
			isActive: true,
			status: { not: QaStatus.REJECTED },
			OR: [{ answer: null }, { answer: "" }],
		},
	});
	return { unansweredCount: count };
};

const getAdminQuestions = async (rawQuery: unknown = {}) => {
	const query = parseQuery(AdminQaListQueryZodSchema, rawQuery);
	const skip = (query.page - 1) * query.limit;

	const andConditions: Prisma.ProductQuestionWhereInput[] = [];
	if (query.status) {
		andConditions.push({ status: query.status });
	}
	if (query.productId) {
		andConditions.push({ productId: query.productId });
	}
	if (query.answered === "yes") {
		andConditions.push({ answer: { not: null }, NOT: { answer: "" } });
	} else if (query.answered === "no") {
		andConditions.push({ OR: [{ answer: null }, { answer: "" }] });
	}
	if (query.search) {
		const normPhone = normalizePhoneSearch(query.search);
		const orList: Prisma.ProductQuestionWhereInput[] = [
			{ question: { contains: query.search, mode: "insensitive" } },
			{ answer: { contains: query.search, mode: "insensitive" } },
			{ customerName: { contains: query.search, mode: "insensitive" } },
			{ product: { nameBn: { contains: query.search, mode: "insensitive" } } },
			{ product: { nameEn: { contains: query.search, mode: "insensitive" } } },
		];
		if (normPhone) {
			orList.push({ phone: { contains: normPhone } });
		}
		andConditions.push({ OR: orList });
	}

	const where: Prisma.ProductQuestionWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const [rows, total, unansweredCount] = await Promise.all([
		prisma.productQuestion.findMany({
			where,
			include: {
				product: {
					select: {
						id: true,
						slug: true,
						nameBn: true,
						nameEn: true,
					},
				},
			},
			orderBy: [{ createdAt: "desc" }, { id: "asc" }],
			skip,
			take: query.limit,
		}),
		prisma.productQuestion.count({ where }),
		prisma.productQuestion.count({
			where: {
				isActive: true,
				status: { not: QaStatus.REJECTED },
				OR: [{ answer: null }, { answer: "" }],
			},
		}),
	]);

	return {
		data: rows,
		unansweredCount,
		meta: {
			page: query.page,
			limit: query.limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / query.limit)),
		},
	};
};

const answerQuestionAdmin = async (
	id: string,
	payload: { answer: string; approve: boolean },
	adminUser: RequestUser,
) => {
	const existing = await prisma.productQuestion.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Question not found");
	}

	const safeAnswer = sanitizeQaText(payload.answer, 1500);
	if (safeAnswer.length < 2) {
		throw new AppError(httpStatus.BAD_REQUEST, "Answer is too short");
	}

	return prisma.productQuestion.update({
		where: { id },
		data: {
			answer: safeAnswer,
			answeredBy: adminUser.name,
			answeredAt: new Date(),
			...(payload.approve ? { status: QaStatus.APPROVED } : {}),
		},
		include: {
			product: {
				select: { id: true, slug: true, nameBn: true, nameEn: true },
			},
		},
	});
};

const updateQuestionAdmin = async (
	id: string,
	payload: {
		question?: string;
		answer?: string | null;
		status?: QaStatus;
		isActive?: boolean;
	},
	adminUser: RequestUser,
) => {
	const existing = await prisma.productQuestion.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Question not found");
	}

	return prisma.productQuestion.update({
		where: { id },
		data: {
			...(payload.question !== undefined && {
				question: sanitizeQaText(payload.question, 600),
			}),
			...(payload.answer !== undefined && {
				answer: payload.answer ? sanitizeQaText(payload.answer, 1500) : null,
				answeredBy: payload.answer ? adminUser.name : null,
				answeredAt: payload.answer ? (existing.answeredAt ?? new Date()) : null,
			}),
			...(payload.status !== undefined && { status: payload.status }),
			...(payload.isActive !== undefined && { isActive: payload.isActive }),
		},
		include: {
			product: {
				select: { id: true, slug: true, nameBn: true, nameEn: true },
			},
		},
	});
};

const deleteQuestionAdmin = async (id: string) => {
	const existing = await prisma.productQuestion.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Question not found");
	}
	await prisma.productQuestion.delete({ where: { id } });
	return null;
};

const getSettingsAdmin = async () => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {},
		create: { id: 1 },
		select: {
			qaAutoApprove: true,
			qaTelegramAlert: true,
			qaBlockedWords: true,
		},
	});
};

const updateSettingsAdmin = async (payload: {
	qaAutoApprove?: boolean;
	qaTelegramAlert?: boolean;
	qaBlockedWords?: string;
}) => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: {
			...(payload.qaAutoApprove !== undefined && {
				qaAutoApprove: payload.qaAutoApprove,
			}),
			...(payload.qaTelegramAlert !== undefined && {
				qaTelegramAlert: payload.qaTelegramAlert,
			}),
			...(payload.qaBlockedWords !== undefined && {
				qaBlockedWords: payload.qaBlockedWords.trim(),
			}),
		},
		create: {
			id: 1,
			qaAutoApprove: payload.qaAutoApprove ?? false,
			qaTelegramAlert: payload.qaTelegramAlert ?? true,
			qaBlockedWords: payload.qaBlockedWords?.trim() ?? "",
		},
		select: {
			qaAutoApprove: true,
			qaTelegramAlert: true,
			qaBlockedWords: true,
		},
	});
};

export const ProductQaServices = {
	getPublicProductQuestions,
	createPublicQuestion,
	getUnansweredCount,
	getAdminQuestions,
	answerQuestionAdmin,
	updateQuestionAdmin,
	deleteQuestionAdmin,
	getSettingsAdmin,
	updateSettingsAdmin,
};
