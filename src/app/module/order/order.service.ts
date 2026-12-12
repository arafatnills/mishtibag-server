import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import {
	AvailabilityStatus,
	OrderSource,
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import type { RequestUser } from "../../middleware/checkAuth";
import { AppError } from "../../utils/AppError";
import {
	BD_PHONE_REGEX,
	formatDhakaDateKey,
	normalizeBdPhone,
	normalizePhoneSearch,
	parseDhakaDateEnd,
	parseDhakaDateStart,
} from "../../utils/helpers";
import { AbandonedCartServices } from "../abandoned-cart/abandonedCart.service";
import { parseSteadfastFraudResponse } from "../courier/courier.fraud";
import { truncateJsonSafe } from "../courier/courier.sanitizers";
import { mapSteadfastStatus } from "../courier/steadfast.mapper";
import { addDhakaDays } from "../delivery/deliverySlot.helpers";
import { checkAndNotifyLowStockForProducts } from "../notification/lowStock.service";
import { NotificationServices } from "../notification/notification.service";
import { LoyaltyServices } from "../loyalty/loyalty.service";
import { getPaymentProvider } from "../payment/payment.provider";
import type { IRequestMetaContext } from "../tracking/tracking.interface";
import { TrackingServices } from "../tracking/tracking.service";
import type {
	ICreateManualOrderPayload,
	ICreateOrderPayload,
	IManualOrderPreviewPayload,
	IOrderQuery,
	ITrackOrderQuery,
	IUpdateOrderPaymentStatusPayload,
	IUpdateOrderStatusPayload,
} from "./order.interface";
import {
	computeOrderPricing,
	type IBundleComponentSnapshot,
	type IComputedOrderPricing,
} from "./order.pricing";

const BKASH_TRX_REGEX = /^[A-Za-z0-9]{8,12}$/;

const MANUAL_ORDER_SOURCE_LABELS_BN: Record<
	Exclude<OrderSource, "WEBSITE">,
	string
> = {
	FACEBOOK: "Facebook",
	WHATSAPP: "WhatsApp",
	PHONE: "ফোন কল",
	OTHER: "অন্যান্য",
};

interface IPreparedOrderPayment {
	method: PaymentMethod;
	provider: string;
	status: PaymentStatus;
	amount: number;
	senderNumber?: string | null;
	trxId?: string | null;
	verifiedAt?: Date;
	verifiedBy?: string;
}

interface IOrderCreationMeta {
	customerName: string;
	phone: string;
	email: string | null;
	address: string;
	deliveryNote?: string;
	orderStatus: OrderStatus;
	orderSource: OrderSource;
	createdByAdminId?: string | null;
	adminNote?: string | null;
	ipAddress?: string;
	historyNote: string;
	historyChangedBy: string;
	isGift?: boolean;
	giftMessage?: string | null;
	giftHidePrices?: boolean;
	giftRecipientName?: string | null;
	giftRecipientPhone?: string | null;
	giftRecipientAddress?: string | null;
}

async function executeOrderCreationTransaction(
	pricing: IComputedOrderPricing,
	paymentPrep: IPreparedOrderPayment,
	meta: IOrderCreationMeta,
) {
	const year = Number(formatDhakaDateKey(new Date()).slice(0, 4));

	return prisma.$transaction(async (tx) => {
		const txNow = new Date();
		// Atomic stock / pre-order remaining deduction (aggregated across products & bundles)
		for (const item of pricing.stockDeductions) {
			const totalUnits = item.quantity;
			if (item.availabilityStatus === AvailabilityStatus.PRE_ORDER) {
				if (item.preOrderHasLimit) {
					const updatedPreOrder = await tx.product.updateMany({
						where: {
							id: item.productId,
							isActive: true,
							availabilityStatus: AvailabilityStatus.PRE_ORDER,
							preOrderRemaining: { gte: totalUnits },
							OR: [{ seasonEndsAt: null }, { seasonEndsAt: { gt: txNow } }],
						},
						data: {
							preOrderRemaining: { decrement: totalUnits },
							soldCount: { increment: totalUnits },
						},
					});
					if (updatedPreOrder.count === 0) {
						throw new AppError(
							httpStatus.CONFLICT,
							`${item.productNameBn} এর প্রি-অর্ডার সীমা শেষ হয়ে গেছে`,
							"",
							"PREORDER_LIMIT_EXCEEDED",
						);
					}
				} else {
					const updatedPreOrder = await tx.product.updateMany({
						where: {
							id: item.productId,
							isActive: true,
							availabilityStatus: AvailabilityStatus.PRE_ORDER,
							preOrderRemaining: null,
							OR: [{ seasonEndsAt: null }, { seasonEndsAt: { gt: txNow } }],
						},
						data: {
							soldCount: { increment: totalUnits },
						},
					});
					if (updatedPreOrder.count === 0) {
						throw new AppError(
							httpStatus.CONFLICT,
							`${item.productNameBn} বর্তমানে প্রি-অর্ডারের জন্য উপলব্ধ নয়`,
							"",
							"PREORDER_UNAVAILABLE",
						);
					}
				}
				continue;
			}

			if (item.variantId) {
				const updatedVar = await tx.productVariant.updateMany({
					where: { id: item.variantId, stock: { gte: totalUnits } },
					data: { stock: { decrement: totalUnits } },
				});
				if (updatedVar.count === 0) {
					throw new AppError(
						httpStatus.CONFLICT,
						`${item.productNameBn} এর স্টক শেষ হয়ে গেছে`,
					);
				}
			}

			const updatedProd = await tx.product.updateMany({
				where: { id: item.productId, stock: { gte: totalUnits } },
				data: {
					stock: { decrement: totalUnits },
					soldCount: { increment: totalUnits },
				},
			});
			if (updatedProd.count === 0) {
				throw new AppError(
					httpStatus.CONFLICT,
					`${item.productNameBn} এর স্টক শেষ হয়ে গেছে`,
				);
			}
		}

		// Atomic flash-sale quantity cap enforcement
		for (const fsDed of pricing.flashSaleDeductions) {
			const updatedRows = await tx.$executeRaw`
				UPDATE "flash_sales"
				SET "soldQuantity" = "soldQuantity" + ${fsDed.quantity},
				    "updatedAt" = ${txNow}
				WHERE "id" = ${fsDed.flashSaleId}
				  AND "isActive" = true
				  AND "startsAt" <= ${txNow}
				  AND "endsAt" >= ${txNow}
				  AND ("maxQuantity" IS NULL OR "soldQuantity" + ${fsDed.quantity} <= "maxQuantity")
			`;
			if (updatedRows === 0) {
				throw new AppError(
					httpStatus.CONFLICT,
					"ফ্ল্যাশ সেলের নির্ধারিত স্টক সীমা শেষ হয়ে গেছে",
					"",
					"FLASH_SALE_CAP_EXCEEDED",
				);
			}
		}

		if (pricing.couponId) {
			const updatedCoupon = await tx.coupon.updateMany({
				where:
					pricing.couponUsageLimit !== null
						? {
								id: pricing.couponId,
								usedCount: { lt: pricing.couponUsageLimit },
							}
						: { id: pricing.couponId },
				data: { usedCount: { increment: 1 } },
			});
			if (updatedCoupon.count === 0) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"এই কুপন কোডটির ব্যবহারের সীমা শেষ",
				);
			}
		}

		// Race-safe delivery slot capacity check via PostgreSQL advisory lock
		if (pricing.preferredDeliveryDate && pricing.deliverySlotId) {
			const lockKey = `${pricing.preferredDeliveryDate}:${pricing.deliverySlotId}`;
			await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
			if (
				pricing.deliverySlotMaxCapacity !== null &&
				pricing.deliverySlotMaxCapacity !== undefined
			) {
				const booked = await tx.order.count({
					where: {
						preferredDeliveryDate: pricing.preferredDeliveryDate,
						deliverySlotId: pricing.deliverySlotId,
						orderStatus: {
							notIn: [OrderStatus.CANCELLED, OrderStatus.RETURNED],
						},
					},
				});
				if (booked >= pricing.deliverySlotMaxCapacity) {
					throw new AppError(
						httpStatus.CONFLICT,
						"দুঃখিত, এই তারিখের নির্বাচিত ডেলিভারি স্লটের ধারণক্ষমতা পূর্ণ হয়ে গেছে। অনুগ্রহ করে অন্য স্লট বা তারিখ বেছে নিন।",
						"",
						"SLOT_CAPACITY_FULL",
					);
				}
			}
		}

		const counter = await tx.orderCounter.upsert({
			where: { year },
			update: { lastNumber: { increment: 1 } },
			create: { year, lastNumber: 1 },
		});

		const orderNumber = `MB-${year}-${String(counter.lastNumber).padStart(6, "0")}`;

		const createdOrder = await tx.order.create({
			data: {
				orderNumber,
				customerName: meta.customerName,
				phone: meta.phone,
				email: meta.email,
				address: meta.address,
				deliveryNote: meta.deliveryNote,
				districtId: pricing.district.id,
				thanaId: pricing.thana.id,
				districtName: pricing.district.nameBn,
				thanaName: pricing.thana.nameBn,
				subtotal: pricing.subtotal,
				discount: pricing.discount,
				couponCode: pricing.couponCode,
				couponId: pricing.couponId,
				deliveryCharge: pricing.deliveryCharge,
				grandTotal: pricing.grandTotal,
				paymentMethod: paymentPrep.method,
				paymentStatus: paymentPrep.status,
				orderStatus: meta.orderStatus,
				orderSource: meta.orderSource,
				createdByAdminId: meta.createdByAdminId ?? null,
				adminNote: meta.adminNote ?? null,
				isPreOrder: pricing.isPreOrder,
				expectedDeliveryFrom: pricing.expectedDeliveryFrom,
				expectedDeliveryTo: pricing.expectedDeliveryTo,
				isGift: pricing.isGift,
				giftMessage: meta.giftMessage ?? null,
				giftHidePrices: Boolean(meta.giftHidePrices),
				giftWrapSelected: pricing.giftWrapSelected,
				giftWrapFee: pricing.giftWrapFee,
				giftRecipientName: pricing.isGift
					? (meta.giftRecipientName ?? null)
					: null,
				giftRecipientPhone: pricing.isGift
					? (meta.giftRecipientPhone ?? null)
					: null,
				giftRecipientAddress: pricing.isGift
					? (meta.giftRecipientAddress ?? null)
					: null,
				giftRecipientDistrictId: pricing.giftRecipientDistrict?.id ?? null,
				giftRecipientThanaId: pricing.giftRecipientThana?.id ?? null,
				giftRecipientDistrictName:
					pricing.giftRecipientDistrict?.nameBn ?? null,
				giftRecipientThanaName: pricing.giftRecipientThana?.nameBn ?? null,
				preferredDeliveryDate: pricing.preferredDeliveryDate,
				deliverySlotId: pricing.deliverySlotId,
				deliverySlotLabel: pricing.deliverySlotLabel,
				loyaltyPointsRedeemed: pricing.loyaltyPointsRedeemed,
				loyaltyDiscount: pricing.loyaltyDiscount,
				referralCodeUsed: pricing.referralCodeUsed,
				referralDiscount: pricing.referralDiscount,
				ipAddress: meta.ipAddress,
				items: {
					create: pricing.items.map(
						({ preOrderHasLimit: _omit, nextTier: _omitNext, ...itemRow }) =>
							itemRow,
					),
				},
				payment: {
					create: {
						method: paymentPrep.method,
						provider: paymentPrep.provider,
						status: paymentPrep.status,
						amount: paymentPrep.amount,
						senderNumber: paymentPrep.senderNumber ?? null,
						trxId: paymentPrep.trxId ?? null,
						verifiedAt: paymentPrep.verifiedAt ?? null,
						verifiedBy: paymentPrep.verifiedBy ?? null,
					},
				},
				statusHistory: {
					create: {
						orderStatus: meta.orderStatus,
						paymentStatus: paymentPrep.status,
						note: meta.historyNote,
						changedBy: meta.historyChangedBy,
					},
				},
			},
			include: {
				items: true,
				payment: true,
				statusHistory: { orderBy: { createdAt: "asc" } },
			},
		});

		if (pricing.loyaltyPointsRedeemed > 0 || pricing.referralCodeUsed) {
			await LoyaltyServices.reserveLoyaltyAndReferralInTx(tx, {
				orderId: createdOrder.id,
				orderNumber: createdOrder.orderNumber,
				phone: meta.phone,
				redeemPoints: pricing.loyaltyPointsRedeemed,
				loyaltyDiscount: pricing.loyaltyDiscount,
				referralCodeUsed: pricing.referralCodeUsed,
				referralDiscount: pricing.referralDiscount,
				referrerAccountId: pricing.referrerAccountId,
				referrerPhone: pricing.referrerPhone,
				referrerBonusPoints: pricing.referrerBonusPoints,
			});
		}

		return createdOrder;
	},
	{ maxWait: 10000, timeout: 25000 });
}

const createOrder = async (
	payload: ICreateOrderPayload,
	ipAddress?: string,
	reqMeta: IRequestMetaContext = {},
) => {
	const pricing = await computeOrderPricing({
		districtId: payload.districtId,
		thanaId: payload.thanaId,
		items: payload.items,
		couponCode: payload.couponCode,
		isGift: payload.isGift,
		giftWrapSelected: payload.giftWrapSelected,
		giftRecipientDistrictId: payload.giftRecipientDistrictId,
		giftRecipientThanaId: payload.giftRecipientThanaId,
		preferredDeliveryDate: payload.preferredDeliveryDate,
		deliverySlotId: payload.deliverySlotId,
		customerPhone: payload.phone,
		redeemPoints: payload.redeemPoints,
		loyaltyVerifyOrderNumber: payload.loyaltyVerifyOrderNumber,
		referralCode: payload.referralCode,
	});

	const paymentProvider = getPaymentProvider(payload.paymentMethod);
	const paymentPrep = await paymentProvider.preparePayment({
		orderId: "pending",
		orderNumber: "pending",
		amount: pricing.grandTotal,
		senderNumber: payload.bkashSenderNumber,
		trxId: payload.bkashTrxId,
	});

	const createdOrder = await executeOrderCreationTransaction(
		pricing,
		paymentPrep,
		{
			customerName: payload.customerName,
			phone: payload.phone,
			email: payload.email || null,
			address: payload.address,
			deliveryNote: payload.deliveryNote,
			orderStatus: OrderStatus.PENDING,
			orderSource: OrderSource.WEBSITE,
			ipAddress,
			historyNote:
				paymentPrep.method === PaymentMethod.BKASH
					? "অর্ডার তৈরি হয়েছে (বিকাশ পেমেন্ট ভেরিফিকেশনের জন্য অপেক্ষমাণ)"
					: "অর্ডার তৈরি হয়েছে (ক্যাশ অন ডেলিভারি)",
			historyChangedBy: "Customer",
			isGift: payload.isGift,
			giftMessage: payload.giftMessage,
			giftHidePrices: payload.giftHidePrices,
			giftRecipientName: payload.giftRecipientName,
			giftRecipientPhone: payload.giftRecipientPhone,
			giftRecipientAddress: payload.giftRecipientAddress,
		},
	);

	// Run WhatsApp/Telegram alert, low-stock alert, Meta CAPI Purchase & abandoned-cart recovery in parallel after DB commit
	const orderedProductIds = pricing.stockDeductions.map((d) => d.productId);
	await Promise.allSettled([
		NotificationServices.notifyNewOrder(createdOrder),
		checkAndNotifyLowStockForProducts(orderedProductIds),
		TrackingServices.trackServerPurchase(
			createdOrder,
			payload.metaTracking,
			reqMeta,
		),
		AbandonedCartServices.markRecoveredForOrder({
			orderId: createdOrder.id,
			phone: createdOrder.phone,
			clientToken: payload.abandonedCartToken,
		}),
	]);

	return createdOrder;
};

const previewManualOrder = async (payload: IManualOrderPreviewPayload) => {
	const pricing = await computeOrderPricing({
		districtId: payload.districtId,
		thanaId: payload.thanaId,
		items: payload.items,
		couponCode: payload.couponCode,
		deliveryChargeOverride: payload.deliveryChargeOverride,
		isGift: payload.isGift,
		giftWrapSelected: payload.giftWrapSelected,
		giftRecipientDistrictId: payload.giftRecipientDistrictId,
		giftRecipientThanaId: payload.giftRecipientThanaId,
		skipSlotRequiredCheck: true,
		customerPhone: payload.customerPhone,
		redeemPoints: payload.redeemPoints,
		skipLoyaltyOrderVerify: true,
		referralCode: payload.referralCode,
	});

	return {
		items: pricing.items.map(({ preOrderHasLimit: _omit, ...item }) => item),
		subtotal: pricing.subtotal,
		discount: pricing.discount,
		couponCode: pricing.couponCode,
		loyaltyPointsRedeemed: pricing.loyaltyPointsRedeemed,
		loyaltyDiscount: pricing.loyaltyDiscount,
		referralCodeUsed: pricing.referralCodeUsed,
		referralDiscount: pricing.referralDiscount,
		calculatedDeliveryCharge: pricing.calculatedDeliveryCharge,
		isFreeDeliveryApplied: pricing.isFreeDeliveryApplied,
		deliveryCharge: pricing.deliveryCharge,
		deliveryChargeOverridden: pricing.deliveryChargeOverridden,
		giftWrapSelected: pricing.giftWrapSelected,
		giftWrapFee: pricing.giftWrapFee,
		grandTotal: pricing.grandTotal,
		isPreOrder: pricing.isPreOrder,
		expectedDeliveryFrom: pricing.expectedDeliveryFrom,
		expectedDeliveryTo: pricing.expectedDeliveryTo,
	};
};

async function prepareManualOrderPayment(
	payload: ICreateManualOrderPayload,
	grandTotal: number,
	adminUser: RequestUser,
): Promise<IPreparedOrderPayment> {
	const now = new Date();
	if (payload.paymentMethod === PaymentMethod.COD) {
		const status = payload.paymentStatus ?? PaymentStatus.UNPAID;
		return {
			method: PaymentMethod.COD,
			provider: "COD",
			status,
			amount: grandTotal,
			...(status === PaymentStatus.PAID && {
				verifiedAt: now,
				verifiedBy: adminUser.name,
			}),
		};
	}

	let senderNumber: string | null = null;
	if (payload.bkashSenderNumber?.trim()) {
		const normalizedSender = normalizeBdPhone(payload.bkashSenderNumber.trim());
		if (!BD_PHONE_REGEX.test(normalizedSender)) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"সঠিক ১১ ডিজিটের বিকাশ নম্বর দিন (01XXXXXXXXX)",
			);
		}
		senderNumber = normalizedSender;
	}

	let trxId: string | null = null;
	if (payload.bkashTrxId?.trim()) {
		const cleanedTrx = payload.bkashTrxId.trim().toUpperCase();
		if (!BKASH_TRX_REGEX.test(cleanedTrx)) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"সঠিক বিকাশ TrxID দিন (৮-১২ অক্ষরের ইংরেজি অক্ষর ও সংখ্যা)",
			);
		}
		const duplicate = await prisma.payment.findUnique({
			where: { trxId: cleanedTrx },
			select: { id: true },
		});
		if (duplicate) {
			throw new AppError(
				httpStatus.CONFLICT,
				"এই TrxID ইতিমধ্যেই আরেকটি অর্ডারে ব্যবহৃত হয়েছে",
			);
		}
		trxId = cleanedTrx;
	}

	const status = payload.paymentStatus ?? PaymentStatus.PENDING_VERIFICATION;
	return {
		method: PaymentMethod.BKASH,
		provider: "MANUAL_BKASH",
		status,
		amount: grandTotal,
		senderNumber,
		trxId,
		...(status === PaymentStatus.PAID && {
			verifiedAt: now,
			verifiedBy: adminUser.name,
		}),
	};
}

const createManualOrder = async (
	payload: ICreateManualOrderPayload,
	adminUser: RequestUser,
	ipAddress?: string,
) => {
	const pricing = await computeOrderPricing({
		districtId: payload.districtId,
		thanaId: payload.thanaId,
		items: payload.items,
		couponCode: payload.couponCode,
		deliveryChargeOverride: payload.deliveryChargeOverride,
		isGift: payload.isGift,
		giftWrapSelected: payload.giftWrapSelected,
		giftRecipientDistrictId: payload.giftRecipientDistrictId,
		giftRecipientThanaId: payload.giftRecipientThanaId,
		preferredDeliveryDate: payload.preferredDeliveryDate,
		deliverySlotId: payload.deliverySlotId,
		customerPhone: payload.phone,
		redeemPoints: payload.redeemPoints,
		skipLoyaltyOrderVerify: true,
		referralCode: payload.referralCode,
	});

	const paymentPrep = await prepareManualOrderPayment(
		payload,
		pricing.grandTotal,
		adminUser,
	);

	const sourceLabel =
		MANUAL_ORDER_SOURCE_LABELS_BN[payload.orderSource] || payload.orderSource;
	const overrideDetail = pricing.deliveryChargeOverridden
		? ` | ডেলিভারি চার্জ পরিবর্তন: ৳${pricing.calculatedDeliveryCharge} → ৳${pricing.deliveryCharge} (${payload.deliveryOverrideReason?.trim()})`
		: "";
	const historyNote = `ম্যানুয়াল অর্ডার তৈরি হয়েছে (${sourceLabel})${overrideDetail}`;

	const initialStatus =
		payload.orderStatus === OrderStatus.PENDING
			? OrderStatus.PENDING
			: OrderStatus.CONFIRMED;

	const createdOrder = await executeOrderCreationTransaction(
		pricing,
		paymentPrep,
		{
			customerName: payload.customerName,
			phone: payload.phone,
			email: payload.email || null,
			address: payload.address,
			deliveryNote: payload.deliveryNote,
			orderStatus: initialStatus,
			orderSource: payload.orderSource,
			createdByAdminId: adminUser.userId,
			adminNote: payload.adminNote?.trim() || null,
			ipAddress,
			historyNote,
			historyChangedBy: adminUser.name,
			isGift: payload.isGift,
			giftMessage: payload.giftMessage,
			giftHidePrices: payload.giftHidePrices,
			giftRecipientName: payload.giftRecipientName,
			giftRecipientPhone: payload.giftRecipientPhone,
			giftRecipientAddress: payload.giftRecipientAddress,
		},
	);

	// Intentionally skip Meta CAPI Purchase for off-site manual orders (no browser consent / event_id).
	const orderedProductIds = pricing.stockDeductions.map((d) => d.productId);
	await Promise.allSettled([
		NotificationServices.notifyNewOrder(createdOrder),
		checkAndNotifyLowStockForProducts(orderedProductIds),
		AbandonedCartServices.markRecoveredForOrder({
			orderId: createdOrder.id,
			phone: createdOrder.phone,
		}),
	]);

	return createdOrder;
};

const maskName = (name: string): string => {
	return name
		.trim()
		.split(/\s+/)
		.map((part) => {
			if (part.length <= 2) return `${part[0] || "*"}*`;
			const visible = part.slice(0, 2);
			return `${visible}${"*".repeat(Math.min(5, Math.max(2, part.length - 2)))}`;
		})
		.join(" ");
};

const maskPhone = (phone: string): string => {
	if (phone.length < 6) return "01*****";
	return `${phone.slice(0, 2)}*****${phone.slice(-3)}`;
};

const toPublicTrackedOrder = (order: {
	id: string;
	orderNumber: string;
	customerName: string;
	phone: string;
	districtName: string;
	thanaName: string;
	subtotal: number;
	discount: number;
	deliveryCharge: number;
	grandTotal: number;
	paymentMethod: PaymentMethod;
	paymentStatus: string;
	orderStatus: OrderStatus;
	isPreOrder: boolean;
	expectedDeliveryFrom: Date | null;
	expectedDeliveryTo: Date | null;
	courierProvider: string | null;
	trackingCode: string | null;
	courierStatus: string | null;
	courierBookedAt: Date | null;
	courierStatusUpdatedAt: Date | null;
	createdAt: Date;
	updatedAt: Date;
	deliveredAt: Date | null;
	cancelledAt: Date | null;
	items: {
		id: string;
		productNameBn: string;
		productNameEn: string;
		variantName: string | null;
		imageUrl: string | null;
		unitLabel: string;
		unitPrice: number;
		quantity: number;
		freeQuantity: number;
		lineTotal: number;
		offerTitle: string | null;
		availabilityStatus: AvailabilityStatus;
	}[];
	statusHistory: {
		id: string;
		orderStatus: OrderStatus | null;
		paymentStatus: string | null;
		note: string | null;
		createdAt: Date;
	}[];
}) => {
	const mappedCourier = order.trackingCode
		? mapSteadfastStatus(order.courierStatus)
		: null;
	return {
		id: order.id,
		orderNumber: order.orderNumber,
		customerName: maskName(order.customerName),
		phone: maskPhone(order.phone),
		districtName: order.districtName,
		thanaName: order.thanaName,
		subtotal: order.subtotal,
		discount: order.discount,
		deliveryCharge: order.deliveryCharge,
		grandTotal: order.grandTotal,
		paymentMethod: order.paymentMethod,
		paymentStatus: order.paymentStatus,
		orderStatus: order.orderStatus,
		isPreOrder: order.isPreOrder,
		expectedDeliveryFrom: order.expectedDeliveryFrom,
		expectedDeliveryTo: order.expectedDeliveryTo,
		deliveredAt: order.deliveredAt,
		cancelledAt: order.cancelledAt,
		createdAt: order.createdAt,
		updatedAt: order.updatedAt,
		courier:
			order.trackingCode && mappedCourier
				? {
						provider: order.courierProvider || "STEADFAST",
						trackingCode: order.trackingCode,
						stage: mappedCourier.publicStage,
						statusLabelBn: mappedCourier.publicLabelBn,
						statusLabelEn: mappedCourier.publicLabelEn,
						updatedAt: order.courierStatusUpdatedAt ?? order.courierBookedAt,
					}
				: null,
		items: order.items,
		statusHistory: order.statusHistory,
	};
};

const publicOrderSelect = {
	id: true,
	orderNumber: true,
	customerName: true,
	phone: true,
	districtName: true,
	thanaName: true,
	subtotal: true,
	discount: true,
	deliveryCharge: true,
	grandTotal: true,
	paymentMethod: true,
	paymentStatus: true,
	orderStatus: true,
	isPreOrder: true,
	expectedDeliveryFrom: true,
	expectedDeliveryTo: true,
	courierProvider: true,
	trackingCode: true,
	courierStatus: true,
	courierBookedAt: true,
	courierStatusUpdatedAt: true,
	deliveredAt: true,
	cancelledAt: true,
	createdAt: true,
	updatedAt: true,
	items: {
		select: {
			id: true,
			productNameBn: true,
			productNameEn: true,
			variantName: true,
			imageUrl: true,
			unitLabel: true,
			unitPrice: true,
			quantity: true,
			freeQuantity: true,
			lineTotal: true,
			offerTitle: true,
			availabilityStatus: true,
		},
	},
	statusHistory: {
		orderBy: { createdAt: "asc" as const },
		select: {
			id: true,
			orderStatus: true,
			paymentStatus: true,
			note: true,
			createdAt: true,
		},
	},
};

const GENERIC_NOT_FOUND_MESSAGE =
	"কোনো অর্ডার পাওয়া যায়নি। অনুগ্রহ করে অর্ডার আইডি বা ফোন নম্বর যাচাই করুন।";

const trackOrder = async (query: ITrackOrderQuery) => {
	const { orderNumber, phone, page, limit } = query;
	const skip = (page - 1) * limit;

	// Case 1: Both Order ID and Phone entered
	if (orderNumber && phone) {
		const exactMatch = await prisma.order.findFirst({
			where: { orderNumber, phone },
			select: publicOrderSelect,
		});

		if (!exactMatch) {
			throw new AppError(httpStatus.NOT_FOUND, GENERIC_NOT_FOUND_MESSAGE);
		}

		const [phoneOrders, total] = await Promise.all([
			prisma.order.findMany({
				where: { phone },
				select: publicOrderSelect,
				orderBy: [{ createdAt: "desc" }, { id: "desc" }],
				skip,
				take: limit,
			}),
			prisma.order.count({ where: { phone } }),
		]);

		const mapped = phoneOrders.map(toPublicTrackedOrder);
		if (!mapped.some((o) => o.orderNumber === exactMatch.orderNumber)) {
			mapped.unshift(toPublicTrackedOrder(exactMatch));
		}

		return {
			orders: mapped,
			matchedOrderNumber: exactMatch.orderNumber,
			meta: {
				page,
				limit,
				total,
				totalPages: Math.ceil(total / limit),
			},
		};
	}

	// Case 2: Only Order ID entered
	if (orderNumber) {
		const order = await prisma.order.findUnique({
			where: { orderNumber },
			select: publicOrderSelect,
		});

		if (!order) {
			throw new AppError(httpStatus.NOT_FOUND, GENERIC_NOT_FOUND_MESSAGE);
		}

		return {
			orders: [toPublicTrackedOrder(order)],
			matchedOrderNumber: order.orderNumber,
			meta: {
				page: 1,
				limit: 20,
				total: 1,
				totalPages: 1,
			},
		};
	}

	// Case 3: Only Phone entered (all old and new orders, newest first, capped at 20)
	const [orders, total] = await Promise.all([
		prisma.order.findMany({
			where: { phone },
			select: publicOrderSelect,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: limit,
		}),
		prisma.order.count({ where: { phone } }),
	]);

	if (total === 0) {
		throw new AppError(httpStatus.NOT_FOUND, GENERIC_NOT_FOUND_MESSAGE);
	}

	return {
		orders: orders.map(toPublicTrackedOrder),
		matchedOrderNumber: null,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

import z from "zod";
import { parseQuery } from "../../utils/queryValidation";

const AdminOrdersQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(15),
	search: z.string().trim().optional(),
	searchTerm: z.string().trim().optional(),
	status: z.enum(OrderStatus).optional(),
	orderStatus: z.enum(OrderStatus).optional(),
	paymentStatus: z.enum(PaymentStatus).optional(),
	paymentMethod: z.enum(PaymentMethod).optional(),
	orderSource: z.enum(OrderSource).optional(),
	isPreOrder: z.enum(["true", "false"]).optional(),
	isGift: z.enum(["true", "false"]).optional(),
	preferredDeliveryDate: z.string().trim().optional(),
	deliverySlotId: z.string().uuid().optional(),
	tomorrow: z.enum(["true", "false"]).optional(),
	courierStatus: z.string().trim().max(60).optional(),
	courierBooked: z.enum(["yes", "no"]).optional(),
	courierAttention: z.enum(["true", "false"]).optional(),
	district: z.coerce.number().int().positive().optional(),
	districtId: z.coerce.number().int().positive().optional(),
	thana: z.coerce.number().int().positive().optional(),
	thanaId: z.coerce.number().int().positive().optional(),
	dateFrom: z.string().trim().optional(),
	startDate: z.string().trim().optional(),
	dateTo: z.string().trim().optional(),
	endDate: z.string().trim().optional(),
	minTotal: z.coerce.number().int().min(0).optional(),
	maxTotal: z.coerce.number().int().min(0).optional(),
	sortBy: z
		.enum(["createdAt", "grandTotal", "orderNumber"])
		.default("createdAt"),
	sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

const getAllOrdersAdmin = async (rawQuery: IOrderQuery) => {
	const query = parseQuery(AdminOrdersQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;
	const search = (query.search || query.searchTerm || "").trim();

	const andConditions: Prisma.OrderWhereInput[] = [];

	if (search) {
		const normalizedPhone = normalizePhoneSearch(search);
		const orList: Prisma.OrderWhereInput[] = [
			{ orderNumber: { contains: search, mode: "insensitive" } },
			{ phone: { contains: search, mode: "insensitive" } },
			{ customerName: { contains: search, mode: "insensitive" } },
			{ trackingCode: { contains: search, mode: "insensitive" } },
			{ consignmentId: { contains: search, mode: "insensitive" } },
		];
		if (normalizedPhone && normalizedPhone !== search) {
			orList.push({
				phone: { contains: normalizedPhone, mode: "insensitive" },
			});
		}
		andConditions.push({ OR: orList });
	}

	const effectiveOrderStatus = query.status || query.orderStatus;
	if (effectiveOrderStatus) {
		andConditions.push({ orderStatus: effectiveOrderStatus });
	}
	if (query.paymentStatus) {
		andConditions.push({ paymentStatus: query.paymentStatus });
	}
	if (query.paymentMethod) {
		andConditions.push({ paymentMethod: query.paymentMethod });
	}
	if (query.orderSource) {
		andConditions.push({ orderSource: query.orderSource });
	}
	if (query.isPreOrder === "true") {
		andConditions.push({ isPreOrder: true });
	} else if (query.isPreOrder === "false") {
		andConditions.push({ isPreOrder: false });
	}
	if (query.isGift === "true") {
		andConditions.push({ isGift: true });
	} else if (query.isGift === "false") {
		andConditions.push({ isGift: false });
	}
	if (query.tomorrow === "true") {
		const tomorrowKey = addDhakaDays(formatDhakaDateKey(new Date()), 1);
		andConditions.push({ preferredDeliveryDate: tomorrowKey });
	} else if (query.preferredDeliveryDate) {
		andConditions.push({ preferredDeliveryDate: query.preferredDeliveryDate });
	}
	if (query.deliverySlotId) {
		andConditions.push({ deliverySlotId: query.deliverySlotId });
	}
	if (query.courierStatus) {
		andConditions.push({
			courierStatus: query.courierStatus.trim().toLowerCase(),
		});
	}
	if (query.courierBooked === "yes") {
		andConditions.push({ consignmentId: { not: null } });
	} else if (query.courierBooked === "no") {
		andConditions.push({ consignmentId: null });
	}
	if (query.courierAttention === "true") {
		andConditions.push({ courierNeedsAttention: true });
	} else if (query.courierAttention === "false") {
		andConditions.push({ courierNeedsAttention: false });
	}
	const effectiveDistrict = query.district || query.districtId;
	if (effectiveDistrict) {
		andConditions.push({ districtId: effectiveDistrict });
	}
	const effectiveThana = query.thana || query.thanaId;
	if (effectiveThana) {
		andConditions.push({ thanaId: effectiveThana });
	}

	const fromStr = query.dateFrom || query.startDate;
	const toStr = query.dateTo || query.endDate;
	if (fromStr || toStr) {
		const createdAt: Prisma.DateTimeFilter = {};
		if (fromStr) {
			const start = parseDhakaDateStart(fromStr);
			if (start) createdAt.gte = start;
		}
		if (toStr) {
			const end = parseDhakaDateEnd(toStr);
			if (end) createdAt.lte = end;
		}
		if (createdAt.gte || createdAt.lte) {
			andConditions.push({ createdAt });
		}
	}

	if (query.minTotal !== undefined || query.maxTotal !== undefined) {
		const grandTotal: Prisma.IntFilter = {};
		if (query.minTotal !== undefined) grandTotal.gte = query.minTotal;
		if (query.maxTotal !== undefined) grandTotal.lte = query.maxTotal;
		andConditions.push({ grandTotal });
	}

	const where: Prisma.OrderWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const [data, total] = await Promise.all([
		prisma.order.findMany({
			where,
			include: {
				payment: {
					select: {
						id: true,
						method: true,
						status: true,
						senderNumber: true,
						trxId: true,
					},
				},
				_count: { select: { items: true } },
			},
			orderBy: [{ [query.sortBy]: query.sortOrder }, { id: "asc" }],
			skip,
			take: limit,
		}),
		prisma.order.count({ where }),
	]);

	// Attach only already-cached fraud risk rows (zero external API calls per row)
	const uniquePhones = [...new Set(data.map((o) => o.phone))];
	const fraudRows =
		uniquePhones.length > 0
			? await prisma.courierFraudCache.findMany({
					where: { phone: { in: uniquePhones } },
					select: {
						phone: true,
						riskLevel: true,
						totalParcels: true,
						deliveredCount: true,
						cancelledCount: true,
						successRate: true,
						fetchedAt: true,
					},
				})
			: [];
	const fraudMap = new Map(fraudRows.map((r) => [r.phone, r]));

	const enriched = data.map(({ courierLastRaw: _omitRaw, ...rest }) => ({
		...rest,
		customerRisk: fraudMap.get(rest.phone) ?? null,
	}));

	return {
		data: enriched,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

const getOrderByIdAdmin = async (id: string) => {
	const [order, siteSetting] = await Promise.all([
		prisma.order.findUnique({
			where: { id },
			include: {
				items: true,
				payment: true,
				district: true,
				thana: true,
				statusHistory: { orderBy: { createdAt: "asc" } },
				courierEvents: { orderBy: { createdAt: "desc" }, take: 20 },
			},
		}),
		prisma.siteSetting.findUnique({ where: { id: 1 } }),
	]);

	if (!order) {
		throw new AppError(httpStatus.NOT_FOUND, "Order not found");
	}

	const cachedRisk = await prisma.courierFraudCache.findUnique({
		where: { phone: order.phone },
	});
	const parsedCachedRisk = cachedRisk
		? parseSteadfastFraudResponse(cachedRisk.rawResponse)
		: null;

	return {
		order: {
			...order,
			courierLastRaw: truncateJsonSafe(order.courierLastRaw, 4096),
		},
		shop: siteSetting,
		customerRisk: cachedRisk
			? {
					phone: cachedRisk.phone,
					riskLevel: cachedRisk.riskLevel,
					totalParcels: cachedRisk.totalParcels,
					deliveredCount: cachedRisk.deliveredCount,
					cancelledCount: cachedRisk.cancelledCount,
					successRate: cachedRisk.successRate,
					scoringDisabled: parsedCachedRisk?.scoringDisabled ?? false,
					rawResponse: cachedRisk.rawResponse,
					cached: true,
					fetchedAt: cachedRisk.fetchedAt.toISOString(),
				}
			: null,
	};
};

const updateOrderStatus = async (
	id: string,
	payload: IUpdateOrderStatusPayload,
	adminUser: RequestUser,
) => {
	const { updated, cancelledProductIds } = await prisma.$transaction(
		async (tx) => {
			const order = await tx.order.findUnique({
				where: { id },
				include: { items: true },
			});

			if (!order) {
				throw new AppError(httpStatus.NOT_FOUND, "Order not found");
			}

			if (order.orderStatus === payload.orderStatus) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					`Order is already ${payload.orderStatus}`,
				);
			}

			const shouldRestoreStock =
				payload.orderStatus === OrderStatus.CANCELLED &&
				order.orderStatus !== OrderStatus.CANCELLED &&
				order.orderStatus !== OrderStatus.RETURNED;

			// Atomic status transition guard prevents concurrent duplicate stock restoration
			const transitioned = await tx.order.updateMany({
				where: {
					id,
					orderStatus: order.orderStatus,
				},
				data: {
					orderStatus: payload.orderStatus,
					...(payload.orderStatus === OrderStatus.DELIVERED && {
						deliveredAt: new Date(),
					}),
					...(payload.orderStatus === OrderStatus.CANCELLED && {
						cancelledAt: new Date(),
					}),
				},
			});

			if (transitioned.count === 0) {
				throw new AppError(
					httpStatus.CONFLICT,
					"Order status was modified concurrently. Please refresh and try again.",
				);
			}

			const restoredProductIdSet = new Set<string>();
			if (shouldRestoreStock) {
				const restoreUnitStock = async (
					productId: string | null | undefined,
					variantId: string | null | undefined,
					totalUnits: number,
					availStatus: AvailabilityStatus,
				) => {
					if (availStatus === AvailabilityStatus.PRE_ORDER) {
						if (productId) {
							restoredProductIdSet.add(productId);
							const prod = await tx.product.findUnique({
								where: { id: productId },
								select: {
									preOrderLimit: true,
									preOrderRemaining: true,
									soldCount: true,
								},
							});
							if (prod) {
								const nextSold = Math.max(0, prod.soldCount - totalUnits);
								let nextRemaining = prod.preOrderRemaining;
								if (prod.preOrderRemaining !== null) {
									nextRemaining = prod.preOrderRemaining + totalUnits;
									if (prod.preOrderLimit !== null) {
										nextRemaining = Math.min(
											prod.preOrderLimit,
											nextRemaining,
										);
									}
								}
								await tx.product.update({
									where: { id: productId },
									data: {
										soldCount: nextSold,
										...(prod.preOrderRemaining !== null && {
											preOrderRemaining: nextRemaining,
										}),
									},
								});
							}
						}
						return;
					}
					if (variantId) {
						await tx.productVariant.updateMany({
							where: { id: variantId },
							data: { stock: { increment: totalUnits } },
						});
					}
					if (productId) {
						restoredProductIdSet.add(productId);
						const prod = await tx.product.findUnique({
							where: { id: productId },
							select: { soldCount: true },
						});
						if (prod) {
							await tx.product.update({
								where: { id: productId },
								data: {
									stock: { increment: totalUnits },
									soldCount: Math.max(0, prod.soldCount - totalUnits),
								},
							});
						}
					}
				};

				for (const item of order.items) {
					if (Array.isArray(item.bundleComponents)) {
						for (const comp of item.bundleComponents as unknown as IBundleComponentSnapshot[]) {
							if (!comp || !comp.productId) continue;
							await restoreUnitStock(
								comp.productId,
								comp.variantId,
								(comp.quantity || 1) * item.quantity,
								comp.availabilityStatus ?? item.availabilityStatus,
							);
						}
					} else {
						await restoreUnitStock(
							item.productId,
							item.variantId,
							item.quantity + item.freeQuantity,
							item.availabilityStatus,
						);
					}

					if (item.flashSaleId) {
						await tx.$executeRaw`
							UPDATE "flash_sales"
							SET "soldQuantity" = GREATEST(0, "soldQuantity" - ${item.quantity})
							WHERE "id" = ${item.flashSaleId}
						`;
					}
				}
			}

			await tx.orderStatusHistory.create({
				data: {
					orderId: id,
					orderStatus: payload.orderStatus,
					note:
						payload.note || `অর্ডার স্ট্যাটাস আপডেট: ${payload.orderStatus}`,
					changedBy: adminUser.name,
				},
			});

			if (payload.orderStatus === OrderStatus.DELIVERED) {
				await LoyaltyServices.awardOrderLoyaltyInTx(tx, order);
			} else if (
				payload.orderStatus === OrderStatus.CANCELLED ||
				payload.orderStatus === OrderStatus.RETURNED
			) {
				await LoyaltyServices.reverseOrderLoyaltyInTx(tx, order);
			}

			const updatedOrder = await tx.order.findUniqueOrThrow({
				where: { id },
				include: {
					items: true,
					payment: true,
					statusHistory: { orderBy: { createdAt: "asc" } },
				},
			});

			const productIdsForLowStock = shouldRestoreStock
				? [...restoredProductIdSet]
				: [];

			return {
				updated: updatedOrder,
				cancelledProductIds: productIdsForLowStock,
			};
		},
		{ maxWait: 10000, timeout: 25000 },
	);

	if (cancelledProductIds.length > 0) {
		await checkAndNotifyLowStockForProducts(cancelledProductIds).catch(
			() => {},
		);
	}

	return updated;
};

const updateOrderPaymentStatus = async (
	id: string,
	payload: IUpdateOrderPaymentStatusPayload,
	adminUser: RequestUser,
) => {
	const order = await prisma.order.findUnique({
		where: { id },
		include: { payment: true },
	});

	if (!order) {
		throw new AppError(httpStatus.NOT_FOUND, "Order not found");
	}

	const updated = await prisma.$transaction(async (tx) => {
		const updatedOrder = await tx.order.update({
			where: { id },
			data: { paymentStatus: payload.paymentStatus },
		});

		if (order.payment) {
			await tx.payment.update({
				where: { id: order.payment.id },
				data: {
					status: payload.paymentStatus,
					...(payload.paymentStatus === "PAID" && {
						verifiedAt: new Date(),
						verifiedBy: adminUser.name,
					}),
					...(payload.note && { note: payload.note }),
				},
			});
		}

		await tx.orderStatusHistory.create({
			data: {
				orderId: id,
				paymentStatus: payload.paymentStatus,
				note: payload.note || `পেমেন্ট স্ট্যাটাস আপডেট: ${payload.paymentStatus}`,
				changedBy: adminUser.name,
			},
		});

		return updatedOrder;
	});

	return updated;
};

export const OrderServices = {
	createOrder,
	previewManualOrder,
	createManualOrder,
	trackOrder,
	getAllOrdersAdmin,
	getOrderByIdAdmin,
	updateOrderStatus,
	updateOrderPaymentStatus,
};
