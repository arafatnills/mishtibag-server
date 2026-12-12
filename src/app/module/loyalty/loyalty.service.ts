import type { Response } from "express";
import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import {
	LoyaltyTxType,
	OrderStatus,
	ReferralStatus,
} from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import type { RequestUser } from "../../middleware/checkAuth";
import { AppError } from "../../utils/AppError";
import {
	formatDhakaDateKey,
	normalizeBdPhone,
	normalizePhoneSearch,
} from "../../utils/helpers";
import { toValidationError } from "../../utils/zodHelpers";
import { BrandServices } from "../brand/brand.service";
import { formatCsvRow } from "../report/report.service";
import {
	addExpiryDays,
	computeEarnedPoints,
	computeExpiredPointsDelta,
	DEFAULT_LOYALTY_SETTINGS,
	generateReferralCodeCandidate,
	type ILoyaltySettingsConfig,
} from "./loyalty.helpers";
import {
	AdminLoyaltyAccountsQueryZodSchema,
	AdminLoyaltyReferralsQueryZodSchema,
	AdminLoyaltyTransactionsQueryZodSchema,
	ValidateReferralZodSchema,
} from "./loyalty.validation";

type PrismaTx = Prisma.TransactionClient;

const MAX_CSV_LOYALTY_ROWS = 5000;

const LOYALTY_SETTINGS_SELECT = {
	loyaltyEarnBdtPerPoint: true,
	loyaltyEarnPointsPerUnit: true,
	loyaltyRedeemPointValueBdt: true,
	loyaltyMaxRedeemPct: true,
	loyaltyMinOrderForRedeem: true,
	loyaltyPointsExpiryDays: true,
	referralDiscountAmount: true,
	referralBonusPoints: true,
	loyaltyAllowWithCoupon: true,
} as const;

async function getLoyaltySettingsWithClient(
	client: PrismaTx | typeof prisma = prisma,
): Promise<ILoyaltySettingsConfig> {
	const row = await client.siteSetting
		.findUnique({
			where: { id: 1 },
			select: LOYALTY_SETTINGS_SELECT,
		})
		.catch(() => null);
	return row ? { ...row } : { ...DEFAULT_LOYALTY_SETTINGS };
}

async function lockPhoneInTx(tx: PrismaTx, phone: string) {
	await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`loyalty:${phone}`}))`;
}

async function getOrCreateAccountInTx(tx: PrismaTx, rawPhone: string) {
	const phone = normalizeBdPhone(rawPhone);
	const existing = await tx.loyaltyAccount.findUnique({ where: { phone } });
	if (existing) return existing;

	for (let attempt = 0; attempt < 8; attempt++) {
		const candidate = generateReferralCodeCandidate(phone, attempt);
		const taken = await tx.loyaltyAccount.findUnique({
			where: { referralCode: candidate },
			select: { id: true },
		});
		if (!taken) {
			return tx.loyaltyAccount.create({
				data: {
					phone,
					referralCode: candidate,
				},
			});
		}
	}
	throw new AppError(
		httpStatus.INTERNAL_SERVER_ERROR,
		"রেফারেল কোড তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।",
	);
}

/**
 * Lazily expires overdue positive credit batches inside a transaction using FIFO math.
 */
async function expireAccountPointsInTx(
	tx: PrismaTx,
	accountId: string,
	now = new Date(),
) {
	const account = await tx.loyaltyAccount.findUnique({
		where: { id: accountId },
	});
	if (!account || account.pointsBalance <= 0) return account;

	const [expiredCreditsAgg, consumedAgg, alreadyExpiredAgg] = await Promise.all([
		tx.loyaltyTransaction.aggregate({
			where: {
				accountId,
				points: { gt: 0 },
				expiresAt: { not: null, lt: now },
			},
			_sum: { points: true },
		}),
		tx.loyaltyTransaction.aggregate({
			where: {
				accountId,
				type: { in: [LoyaltyTxType.REDEEM, LoyaltyTxType.REVERSAL, LoyaltyTxType.ADMIN_ADJUST] },
				points: { lt: 0 },
			},
			_sum: { points: true },
		}),
		tx.loyaltyTransaction.aggregate({
			where: {
				accountId,
				type: LoyaltyTxType.EXPIRE,
			},
			_sum: { points: true },
		}),
	]);

	const totalExpiredPositiveCredits = expiredCreditsAgg._sum.points ?? 0;
	const totalConsumedOrReversed = Math.abs(consumedAgg._sum.points ?? 0);
	const totalAlreadyExpired = Math.abs(alreadyExpiredAgg._sum.points ?? 0);

	const delta = Math.min(
		account.pointsBalance,
		computeExpiredPointsDelta({
			totalExpiredPositiveCredits,
			totalConsumedOrReversed,
			totalAlreadyExpired,
		}),
	);

	if (delta <= 0) return account;

	const nextBalance = Math.max(0, account.pointsBalance - delta);
	const updated = await tx.loyaltyAccount.update({
		where: { id: accountId },
		data: { pointsBalance: nextBalance },
	});

	await tx.loyaltyTransaction.create({
		data: {
			accountId,
			type: LoyaltyTxType.EXPIRE,
			points: -delta,
			balanceAfter: nextBalance,
			description: `মেয়াদোত্তীর্ণ ${delta} পয়েন্ট স্বয়ংক্রিয়ভাবে বাতিল হয়েছে`,
		},
	});

	return updated;
}

const getLoyaltySettings = async () => getLoyaltySettingsWithClient(prisma);

/**
 * Safe customer lookup requiring BOTH normalized BD phone and a matching past orderNumber
 * to prevent phone-based balance enumeration.
 */
const checkLoyaltyPublic = async (payload: {
	phone: string;
	orderNumber: string;
}) => {
	const phone = normalizeBdPhone(payload.phone);
	const orderNumber = payload.orderNumber.trim().toUpperCase();

	const matchingOrder = await prisma.order.findFirst({
		where: {
			phone,
			orderNumber,
		},
		select: { id: true },
	});

	if (!matchingOrder) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			"অর্ডার নম্বর এবং ফোন নম্বর মিলছে না। অনুগ্রহ করে আপনার সঠিক অর্ডার নম্বর ও মোবাইল নম্বর দিন।",
			"",
			"LOYALTY_VERIFICATION_FAILED",
		);
	}

	const result = await prisma.$transaction(async (tx) => {
		await lockPhoneInTx(tx, phone);
		const created = await getOrCreateAccountInTx(tx, phone);
		const account = await expireAccountPointsInTx(tx, created.id);
		const [transactions, referralCounts, settings] = await Promise.all([
			tx.loyaltyTransaction.findMany({
				where: { accountId: created.id },
				orderBy: { createdAt: "desc" },
				take: 20,
				select: {
					id: true,
					type: true,
					points: true,
					balanceAfter: true,
					description: true,
					expiresAt: true,
					createdAt: true,
				},
			}),
			tx.referralRecord.groupBy({
				by: ["status"],
				where: { referrerAccountId: created.id },
				_count: { id: true },
				_sum: { referrerBonusPoints: true },
			}),
			getLoyaltySettingsWithClient(tx),
		]);

		let pendingCount = 0;
		let completedCount = 0;
		let totalBonusPoints = 0;
		for (const row of referralCounts) {
			if (row.status === ReferralStatus.PENDING) pendingCount += row._count.id;
			if (row.status === ReferralStatus.COMPLETED) {
				completedCount += row._count.id;
				totalBonusPoints += row._sum.referrerBonusPoints ?? 0;
			}
		}

		return {
			account: {
				phone: created.phone,
				referralCode: created.referralCode,
				pointsBalance: account?.pointsBalance ?? 0,
				totalEarned: created.totalEarned,
				totalRedeemed: created.totalRedeemed,
			},
			transactions,
			referralsSummary: {
				pendingCount,
				completedCount,
				totalBonusPoints,
			},
			settings,
		};
	});

	return result;
};

const validateReferralPublic = async (rawQuery: Record<string, unknown>) => {
	const parsed = ValidateReferralZodSchema.safeParse(rawQuery);
	if (!parsed.success) {
		throw toValidationError(parsed.error);
	}
	const { code, phone, couponApplied } = parsed.data;

	const [referrer, settings] = await Promise.all([
		prisma.loyaltyAccount.findUnique({
			where: { referralCode: code },
			select: { id: true, phone: true, referralCode: true },
		}),
		getLoyaltySettingsWithClient(prisma),
	]);

	if (!referrer) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			"রেফারেল কোডটি সঠিক নয়",
			"",
			"INVALID_REFERRAL_CODE",
		);
	}

	if (couponApplied && !settings.loyaltyAllowWithCoupon) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"কুপনের সাথে রেফারেল ডিসকাউন্ট একসাথে ব্যবহার করা যাবে না",
			"",
			"REFERRAL_COUPON_CONFLICT",
		);
	}

	if (phone) {
		const normalized = normalizeBdPhone(phone);
		if (referrer.phone === normalized) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"নিজের রেফারেল কোড নিজে ব্যবহার করা যাবে না",
				"",
				"SELF_REFERRAL_BLOCKED",
			);
		}
		const [existingRef, priorOrder] = await Promise.all([
			prisma.referralRecord.findUnique({
				where: { referredPhone: normalized },
				select: { id: true },
			}),
			prisma.order.findFirst({
				where: {
					phone: normalized,
					orderStatus: { not: OrderStatus.CANCELLED },
				},
				select: { id: true },
			}),
		]);
		if (existingRef || priorOrder) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"রেফারেল ডিসকাউন্ট শুধুমাত্র প্রথম অর্ডারের জন্য প্রযোজ্য",
				"",
				"REPEAT_REFERRAL_BLOCKED",
			);
		}
	}

	return {
		valid: true,
		referralCode: referrer.referralCode,
		discountAmount: settings.referralDiscountAmount,
		allowWithCoupon: settings.loyaltyAllowWithCoupon,
	};
};

/**
 * Reserves redeemed loyalty points and registers a PENDING ReferralRecord inside
 * the order creation transaction.
 */
const reserveLoyaltyAndReferralInTx = async (
	tx: PrismaTx,
	params: {
		orderId: string;
		orderNumber: string;
		phone: string;
		redeemPoints: number;
		loyaltyDiscount: number;
		referralCodeUsed: string | null;
		referralDiscount: number;
		referrerAccountId: string | null;
		referrerPhone?: string | null;
		referrerBonusPoints: number;
	},
) => {
	const phone = normalizeBdPhone(params.phone);
	await lockPhoneInTx(tx, phone);

	let buyerAccount =
		params.redeemPoints > 0 || (params.referralCodeUsed && params.referrerAccountId)
			? await getOrCreateAccountInTx(tx, phone)
			: null;

	if (params.redeemPoints > 0 && buyerAccount) {
		const freshAccount = await expireAccountPointsInTx(tx, buyerAccount.id);
		const available = freshAccount?.pointsBalance ?? 0;

		if (available < params.redeemPoints) {
			throw new AppError(
				httpStatus.CONFLICT,
				`পর্যাপ্ত লয়্যালটি পয়েন্ট নেই (উপলব্ধ: ${available})`,
				"",
				"INSUFFICIENT_LOYALTY_POINTS",
			);
		}

		const nextBalance = available - params.redeemPoints;
		const [updated] = await Promise.all([
			tx.loyaltyAccount.updateMany({
				where: {
					id: buyerAccount.id,
					pointsBalance: { gte: params.redeemPoints },
				},
				data: {
					pointsBalance: { decrement: params.redeemPoints },
					totalRedeemed: { increment: params.redeemPoints },
				},
			}),
			tx.loyaltyTransaction.create({
				data: {
					accountId: buyerAccount.id,
					orderId: params.orderId,
					type: LoyaltyTxType.REDEEM,
					points: -params.redeemPoints,
					balanceAfter: nextBalance,
					description: `অর্ডার ${params.orderNumber} এ ${params.redeemPoints} পয়েন্ট ব্যবহার (৳${params.loyaltyDiscount} ছাড়)`,
					idempotencyKey: `REDEEM:${params.orderId}`,
				},
			}),
		]);

		if (updated.count === 0) {
			throw new AppError(
				httpStatus.CONFLICT,
				"পর্যাপ্ত লয়্যালটি পয়েন্ট নেই",
				"",
				"INSUFFICIENT_LOYALTY_POINTS",
			);
		}
	}

	if (params.referralCodeUsed && params.referrerAccountId && buyerAccount) {
		const [existingRef, resolvedReferrerPhone] = await Promise.all([
			tx.referralRecord.findUnique({
				where: { referredPhone: phone },
				select: { id: true },
			}),
			!buyerAccount.referredByPhone
				? params.referrerPhone
					? Promise.resolve(params.referrerPhone)
					: tx.loyaltyAccount
							.findUnique({
								where: { id: params.referrerAccountId },
								select: { phone: true },
							})
							.then((r) => r?.phone ?? null)
				: Promise.resolve(null),
		]);

		if (existingRef) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"এই ফোন নম্বরে ইতিপূর্বে রেফারেল ব্যবহার করা হয়েছে",
				"",
				"REPEAT_REFERRAL_BLOCKED",
			);
		}

		await Promise.all([
			!buyerAccount.referredByPhone && resolvedReferrerPhone
				? tx.loyaltyAccount.update({
						where: { id: buyerAccount.id },
						data: { referredByPhone: resolvedReferrerPhone },
					})
				: Promise.resolve(),
			tx.referralRecord.create({
				data: {
					referrerAccountId: params.referrerAccountId,
					referredPhone: phone,
					referralCode: params.referralCodeUsed,
					firstOrderId: params.orderId,
					referrerBonusPoints: params.referrerBonusPoints,
					refereeDiscountAmount: params.referralDiscount,
					status: ReferralStatus.PENDING,
				},
			}),
		]);
	}
};

/**
 * Idempotently awards loyalty points for a DELIVERED order and completes
 * any linked pending referral bonus for the referrer. Safe inside both
 * admin manual DELIVERED transitions and Steadfast webhook DELIVERED updates.
 */
const awardOrderLoyaltyInTx = async (
	tx: PrismaTx,
	order: {
		id: string;
		orderNumber: string;
		phone: string;
		subtotal: number;
		discount: number;
		loyaltyDiscount: number;
		referralDiscount: number;
	},
) => {
	const siteConfig = await BrandServices.getPublishedSiteConfig().catch(
		() => null,
	);
	if (!siteConfig?.features.loyaltyReferral) return;

	const phone = normalizeBdPhone(order.phone);
	await lockPhoneInTx(tx, phone);

	const [settings, existingEarnTx] = await Promise.all([
		getLoyaltySettingsWithClient(tx),
		tx.loyaltyTransaction.findUnique({
			where: { idempotencyKey: `EARN:${order.id}` },
			select: { id: true },
		}),
	]);

	const now = new Date();
	const expiresAt = addExpiryDays(now, settings.loyaltyPointsExpiryDays);

	if (!existingEarnTx) {
		const eligibleAmount = Math.max(
			0,
			order.subtotal -
				order.discount -
				order.loyaltyDiscount -
				order.referralDiscount,
		);
		const earnedPoints = computeEarnedPoints(eligibleAmount, settings);

		if (earnedPoints > 0) {
			const account = await getOrCreateAccountInTx(tx, phone);
			const refreshed = await expireAccountPointsInTx(tx, account.id, now);
			const nextBalance = (refreshed?.pointsBalance ?? account.pointsBalance) + earnedPoints;

			await tx.loyaltyAccount.update({
				where: { id: account.id },
				data: {
					pointsBalance: nextBalance,
					totalEarned: { increment: earnedPoints },
				},
			});

			await tx.loyaltyTransaction.create({
				data: {
					accountId: account.id,
					orderId: order.id,
					type: LoyaltyTxType.EARN,
					points: earnedPoints,
					balanceAfter: nextBalance,
					description: `অর্ডার ${order.orderNumber} ডেলিভারি হওয়ায় ${earnedPoints} পয়েন্ট অর্জিত`,
					idempotencyKey: `EARN:${order.id}`,
					expiresAt,
				},
			});

			await tx.order.update({
				where: { id: order.id },
				data: { loyaltyPointsEarned: earnedPoints },
			});
		}
	}

	// Complete pending referral reward (if this order is the referee's first order)
	const pendingReferral = await tx.referralRecord.findFirst({
		where: {
			firstOrderId: order.id,
			status: ReferralStatus.PENDING,
		},
	});

	if (pendingReferral) {
		const transitioned = await tx.referralRecord.updateMany({
			where: {
				id: pendingReferral.id,
				status: ReferralStatus.PENDING,
			},
			data: {
				status: ReferralStatus.COMPLETED,
				completedAt: now,
			},
		});

		if (transitioned.count > 0 && pendingReferral.referrerBonusPoints > 0) {
			const existingBonus = await tx.loyaltyTransaction.findUnique({
				where: { idempotencyKey: `REFERRAL_BONUS:${pendingReferral.id}` },
				select: { id: true },
			});
			if (!existingBonus) {
				const refAccount = await tx.loyaltyAccount.findUnique({
					where: { id: pendingReferral.referrerAccountId },
				});
				if (refAccount) {
					await lockPhoneInTx(tx, refAccount.phone);
					const freshRef = await expireAccountPointsInTx(
						tx,
						refAccount.id,
						now,
					);
					const nextBalance =
						(freshRef?.pointsBalance ?? refAccount.pointsBalance) +
						pendingReferral.referrerBonusPoints;
					await tx.loyaltyAccount.update({
						where: { id: refAccount.id },
						data: {
							pointsBalance: nextBalance,
							totalEarned: { increment: pendingReferral.referrerBonusPoints },
						},
					});
					await tx.loyaltyTransaction.create({
						data: {
							accountId: refAccount.id,
							orderId: order.id,
							type: LoyaltyTxType.REFERRAL_BONUS,
							points: pendingReferral.referrerBonusPoints,
							balanceAfter: nextBalance,
							description: `রেফারেল বোনাস: অর্ডার ${order.orderNumber} ডেলিভারি সম্পন্ন`,
							idempotencyKey: `REFERRAL_BONUS:${pendingReferral.id}`,
							expiresAt,
						},
					});
				}
			}
		}
	}
};

/**
 * Idempotently reverses earned points, restores redeemed points, and cancels/reverses
 * referral rewards when an order becomes CANCELLED or RETURNED.
 */
const reverseOrderLoyaltyInTx = async (
	tx: PrismaTx,
	order: {
		id: string;
		orderNumber: string;
		phone: string;
		loyaltyPointsEarned?: number;
		loyaltyPointsRedeemed?: number;
		referralCodeUsed?: string | null;
	},
) => {
	const siteConfig = await BrandServices.getPublishedSiteConfig().catch(
		() => null,
	);
	const hadLoyaltyActivity =
		(order.loyaltyPointsEarned ?? 0) > 0 ||
		(order.loyaltyPointsRedeemed ?? 0) > 0 ||
		Boolean(order.referralCodeUsed);
	if (!siteConfig?.features.loyaltyReferral && !hadLoyaltyActivity) return;

	const phone = normalizeBdPhone(order.phone);
	await lockPhoneInTx(tx, phone);

	// 1. Reverse previously earned points (after delivery)
	const [earnTx, earnReversal] = await Promise.all([
		tx.loyaltyTransaction.findUnique({
			where: { idempotencyKey: `EARN:${order.id}` },
		}),
		tx.loyaltyTransaction.findUnique({
			where: { idempotencyKey: `REVERSAL_EARN:${order.id}` },
			select: { id: true },
		}),
	]);

	if (earnTx && !earnReversal && earnTx.points > 0) {
		const account = await tx.loyaltyAccount.findUnique({
			where: { id: earnTx.accountId },
		});
		if (account) {
			const reverseAmt = Math.min(account.pointsBalance, earnTx.points);
			const nextBalance = Math.max(0, account.pointsBalance - reverseAmt);
			await tx.loyaltyAccount.update({
				where: { id: account.id },
				data: { pointsBalance: nextBalance },
			});
			await tx.loyaltyTransaction.create({
				data: {
					accountId: account.id,
					orderId: order.id,
					type: LoyaltyTxType.REVERSAL,
					points: -reverseAmt,
					balanceAfter: nextBalance,
					description: `অর্ডার ${order.orderNumber} রিটার্ন/বাতিল হওয়ায় ${reverseAmt} পয়েন্ট ফেরত নেওয়া হয়েছে`,
					idempotencyKey: `REVERSAL_EARN:${order.id}`,
				},
			});
		}
	}

	// 2. Refund redeemed points back to customer
	const [redeemTx, redeemReversal] = await Promise.all([
		tx.loyaltyTransaction.findUnique({
			where: { idempotencyKey: `REDEEM:${order.id}` },
		}),
		tx.loyaltyTransaction.findUnique({
			where: { idempotencyKey: `REVERSAL_REDEEM:${order.id}` },
			select: { id: true },
		}),
	]);

	if (redeemTx && !redeemReversal && redeemTx.points < 0) {
		const refundPoints = Math.abs(redeemTx.points);
		const account = await tx.loyaltyAccount.findUnique({
			where: { id: redeemTx.accountId },
		});
		if (account) {
			const nextBalance = account.pointsBalance + refundPoints;
			await tx.loyaltyAccount.update({
				where: { id: account.id },
				data: {
					pointsBalance: nextBalance,
					totalRedeemed: Math.max(0, account.totalRedeemed - refundPoints),
				},
			});
			await tx.loyaltyTransaction.create({
				data: {
					accountId: account.id,
					orderId: order.id,
					type: LoyaltyTxType.REVERSAL,
					points: refundPoints,
					balanceAfter: nextBalance,
					description: `অর্ডার ${order.orderNumber} বাতিল/রিটার্ন হওয়ায় ব্যবহৃত ${refundPoints} পয়েন্ট ফেরত দেওয়া হয়েছে`,
					idempotencyKey: `REVERSAL_REDEEM:${order.id}`,
				},
			});
		}
	}

	// 3. Cancel or reverse linked referral
	const referral = await tx.referralRecord.findFirst({
		where: {
			firstOrderId: order.id,
			status: { in: [ReferralStatus.PENDING, ReferralStatus.COMPLETED] },
		},
	});

	if (referral) {
		const wasCompleted = referral.status === ReferralStatus.COMPLETED;
		await tx.referralRecord.update({
			where: { id: referral.id },
			data: { status: ReferralStatus.CANCELLED },
		});

		if (wasCompleted) {
			const [bonusTx, bonusReversal] = await Promise.all([
				tx.loyaltyTransaction.findUnique({
					where: { idempotencyKey: `REFERRAL_BONUS:${referral.id}` },
				}),
				tx.loyaltyTransaction.findUnique({
					where: { idempotencyKey: `REVERSAL_REF:${referral.id}` },
					select: { id: true },
				}),
			]);

			if (bonusTx && !bonusReversal && bonusTx.points > 0) {
				const refAccount = await tx.loyaltyAccount.findUnique({
					where: { id: bonusTx.accountId },
				});
				if (refAccount) {
					await lockPhoneInTx(tx, refAccount.phone);
					const reverseAmt = Math.min(refAccount.pointsBalance, bonusTx.points);
					const nextBalance = Math.max(0, refAccount.pointsBalance - reverseAmt);
					await tx.loyaltyAccount.update({
						where: { id: refAccount.id },
						data: { pointsBalance: nextBalance },
					});
					await tx.loyaltyTransaction.create({
						data: {
							accountId: refAccount.id,
							orderId: order.id,
							type: LoyaltyTxType.REVERSAL,
							points: -reverseAmt,
							balanceAfter: nextBalance,
							description: `রেফারেল অর্ডার ${order.orderNumber} রিটার্ন/বাতিল হওয়ায় বোনাস ${reverseAmt} পয়েন্ট ফেরত`,
							idempotencyKey: `REVERSAL_REF:${referral.id}`,
						},
					});
				}
			}
		}
	}
};

const adminUpdateLoyaltySettings = async (
	payload: ILoyaltySettingsConfig,
) => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		update: payload,
		create: { id: 1, ...payload },
		select: LOYALTY_SETTINGS_SELECT,
	});
};

const adminListAccounts = async (rawQuery: Record<string, unknown>) => {
	const parsed = AdminLoyaltyAccountsQueryZodSchema.safeParse(rawQuery);
	if (!parsed.success) throw toValidationError(parsed.error);
	const { page, limit, search } = parsed.data;
	const skip = (page - 1) * limit;

	const where: Prisma.LoyaltyAccountWhereInput = {};
	if (search) {
		const phoneDigits = normalizePhoneSearch(search);
		where.OR = [
			...(phoneDigits ? [{ phone: { contains: phoneDigits } }] : []),
			{ referralCode: { contains: search.toUpperCase() } },
		];
	}

	const [data, total] = await Promise.all([
		prisma.loyaltyAccount.findMany({
			where,
			orderBy: [{ pointsBalance: "desc" }, { updatedAt: "desc" }],
			skip,
			take: limit,
			include: {
				_count: {
					select: {
						transactions: true,
						referralsSent: true,
					},
				},
			},
		}),
		prisma.loyaltyAccount.count({ where }),
	]);

	return {
		meta: {
			page,
			limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / limit)),
		},
		data,
	};
};

const adminListTransactions = async (rawQuery: Record<string, unknown>) => {
	const parsed = AdminLoyaltyTransactionsQueryZodSchema.safeParse(rawQuery);
	if (!parsed.success) throw toValidationError(parsed.error);
	const { page, limit, search, type } = parsed.data;
	const skip = (page - 1) * limit;

	const where: Prisma.LoyaltyTransactionWhereInput = {
		...(type ? { type } : {}),
	};
	if (search) {
		const phoneDigits = normalizePhoneSearch(search);
		where.OR = [
			...(phoneDigits ? [{ account: { phone: { contains: phoneDigits } } }] : []),
			{ description: { contains: search, mode: "insensitive" } },
		];
	}

	const [data, total] = await Promise.all([
		prisma.loyaltyTransaction.findMany({
			where,
			orderBy: { createdAt: "desc" },
			skip,
			take: limit,
			include: {
				account: {
					select: { phone: true, referralCode: true },
				},
			},
		}),
		prisma.loyaltyTransaction.count({ where }),
	]);

	return {
		meta: {
			page,
			limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / limit)),
		},
		data,
	};
};

const adminListReferrals = async (rawQuery: Record<string, unknown>) => {
	const parsed = AdminLoyaltyReferralsQueryZodSchema.safeParse(rawQuery);
	if (!parsed.success) throw toValidationError(parsed.error);
	const { page, limit, search, status } = parsed.data;
	const skip = (page - 1) * limit;

	const where: Prisma.ReferralRecordWhereInput = {
		...(status ? { status } : {}),
	};
	if (search) {
		const phoneDigits = normalizePhoneSearch(search);
		where.OR = [
			...(phoneDigits
				? [
						{ referredPhone: { contains: phoneDigits } },
						{ referrerAccount: { phone: { contains: phoneDigits } } },
					]
				: []),
			{ referralCode: { contains: search.toUpperCase() } },
		];
	}

	const [data, total] = await Promise.all([
		prisma.referralRecord.findMany({
			where,
			orderBy: { createdAt: "desc" },
			skip,
			take: limit,
			include: {
				referrerAccount: {
					select: { phone: true, referralCode: true },
				},
			},
		}),
		prisma.referralRecord.count({ where }),
	]);

	return {
		meta: {
			page,
			limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / limit)),
		},
		data,
	};
};

const adminAdjustPoints = async (
	payload: { phone: string; points: number; reason: string },
	adminUser: RequestUser,
	ipAddress?: string,
) => {
	const phone = normalizeBdPhone(payload.phone);

	return prisma.$transaction(async (tx) => {
		await lockPhoneInTx(tx, phone);
		const settings = await getLoyaltySettingsWithClient(tx);
		const created = await getOrCreateAccountInTx(tx, phone);
		const fresh = await expireAccountPointsInTx(tx, created.id);
		const currentBalance = fresh?.pointsBalance ?? 0;
		const nextBalance = currentBalance + payload.points;

		if (nextBalance < 0) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`বর্তমান ব্যালেন্স (${currentBalance} পয়েন্ট) থেকে ${Math.abs(payload.points)} পয়েন্ট কমানো যাবে না`,
			);
		}

		const updatedAccount = await tx.loyaltyAccount.update({
			where: { id: created.id },
			data: {
				pointsBalance: nextBalance,
				...(payload.points > 0
					? { totalEarned: { increment: payload.points } }
					: {}),
			},
		});

		const now = new Date();
		const txRow = await tx.loyaltyTransaction.create({
			data: {
				accountId: created.id,
				type: LoyaltyTxType.ADMIN_ADJUST,
				points: payload.points,
				balanceAfter: nextBalance,
				description: `অ্যাডমিন অ্যাডজাস্টমেন্ট (${payload.points > 0 ? `+${payload.points}` : payload.points}): ${payload.reason}`,
				expiresAt:
					payload.points > 0
						? addExpiryDays(now, settings.loyaltyPointsExpiryDays)
						: null,
				createdByAdminId: adminUser.userId,
				reason: payload.reason,
			},
		});

		await tx.auditLog.create({
			data: {
				actorId: adminUser.userId,
				actorEmail: adminUser.email,
				actorRole: adminUser.role,
				action: "LOYALTY_POINTS_ADJUST",
				resource: "loyalty_account",
				details: {
					accountId: created.id,
					phone,
					pointsDelta: payload.points,
					previousBalance: currentBalance,
					nextBalance,
					reason: payload.reason,
				},
				ipAddress: ipAddress ?? null,
			},
		});

		return { account: updatedAccount, transaction: txRow };
	});
};

const adminExportAccountsCsv = async (res: Response) => {
	const total = await prisma.loyaltyAccount.count();
	if (total > MAX_CSV_LOYALTY_ROWS) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`সর্বোচ্চ ${MAX_CSV_LOYALTY_ROWS} অ্যাকাউন্ট পর্যন্ত CSV এক্সপোর্ট করা যাবে`,
		);
	}

	const fileName = `mishtibag-loyalty-accounts-${formatDhakaDateKey(new Date())}.csv`;
	res.setHeader("Content-Type", "text/csv; charset=utf-8");
	res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
	res.setHeader("Cache-Control", "no-store");
	res.write("\uFEFF");
	res.write(
		formatCsvRow([
			"Phone",
			"Referral Code",
			"Points Balance",
			"Total Earned",
			"Total Redeemed",
			"Referred By",
			"Updated At",
		]),
	);

	const BATCH = 500;
	for (let skip = 0; skip < total; skip += BATCH) {
		const rows = await prisma.loyaltyAccount.findMany({
			orderBy: [{ pointsBalance: "desc" }, { id: "asc" }],
			skip,
			take: BATCH,
		});
		for (const row of rows) {
			res.write(
				formatCsvRow([
					row.phone,
					row.referralCode,
					row.pointsBalance,
					row.totalEarned,
					row.totalRedeemed,
					row.referredByPhone ?? "",
					row.updatedAt.toISOString(),
				]),
			);
		}
	}
	res.end();
};

/**
 * Helper for admin manual order lookup & server pricing validation.
 */
const getAccountSnapshotForPricing = async (rawPhone: string) => {
	const phone = normalizeBdPhone(rawPhone);
	const existing = await prisma.loyaltyAccount.findUnique({ where: { phone } });
	if (!existing) return null;
	// Calculate approximate active balance (exact deduction re-checks inside tx)
	return existing;
};

export const LoyaltyServices = {
	getLoyaltySettings,
	checkLoyaltyPublic,
	validateReferralPublic,
	reserveLoyaltyAndReferralInTx,
	awardOrderLoyaltyInTx,
	reverseOrderLoyaltyInTx,
	adminUpdateLoyaltySettings,
	adminListAccounts,
	adminListTransactions,
	adminListReferrals,
	adminAdjustPoints,
	adminExportAccountsCsv,
	getAccountSnapshotForPricing,
};
