import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import {
	AvailabilityStatus,
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import type { RequestUser } from "../../middleware/checkAuth";
import { AppError } from "../../utils/AppError";
import { calculateLineOffer } from "../../utils/helpers";
import { AbandonedCartServices } from "../abandoned-cart/abandonedCart.service";
import { CouponServices } from "../coupon/coupon.service";
import { DeliveryServices } from "../delivery/delivery.service";
import { NotificationServices } from "../notification/notification.service";
import { getPaymentProvider } from "../payment/payment.provider";
import { computeEffectiveAvailabilityStatus } from "../product/product.availability";
import type { IRequestMetaContext } from "../tracking/tracking.interface";
import { TrackingServices } from "../tracking/tracking.service";
import type {
	ICreateOrderPayload,
	IOrderQuery,
	ITrackOrderQuery,
	IUpdateOrderPaymentStatusPayload,
	IUpdateOrderStatusPayload,
} from "./order.interface";

const createOrder = async (
	payload: ICreateOrderPayload,
	ipAddress?: string,
	reqMeta: IRequestMetaContext = {},
) => {
	// 1. Validate district & thana relationship
	const [district, thana] = await Promise.all([
		prisma.district.findUnique({ where: { id: payload.districtId } }),
		prisma.thana.findUnique({ where: { id: payload.thanaId } }),
	]);

	if (!district) {
		throw new AppError(httpStatus.BAD_REQUEST, "নির্বাচিত জেলা পাওয়া যায়নি");
	}
	if (!thana || thana.districtId !== district.id) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"নির্বাচিত থানা/উপজেলা এই জেলার অন্তর্ভুক্ত নয়",
		);
	}

	// 2. Fetch products & active offers from DB (never trust client prices)
	const productIds = [...new Set(payload.items.map((item) => item.productId))];
	const products = await prisma.product.findMany({
		where: { id: { in: productIds }, isActive: true },
		include: {
			images: { take: 1, orderBy: { sortOrder: "asc" } },
			variants: { where: { isActive: true } },
			offers: { where: { isActive: true } },
		},
	});

	const productMap = new Map(products.map((p) => [p.id, p]));
	const now = new Date();

	let subtotal = 0;
	let hasPreOrderItems = false;
	let hasAvailableItems = false;
	const expectedFromTimestamps: number[] = [];
	const expectedToTimestamps: number[] = [];

	const orderItemsData: {
		productId: string;
		variantId: string | null;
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
		preOrderHasLimit: boolean;
	}[] = [];

	// Merge duplicate product+variant lines if sent separately
	const mergedItems = new Map<
		string,
		{ productId: string; variantId: string | null; quantity: number }
	>();
	for (const item of payload.items) {
		const key = `${item.productId}:${item.variantId ?? "base"}`;
		const existing = mergedItems.get(key);
		if (existing) {
			existing.quantity += item.quantity;
		} else {
			mergedItems.set(key, {
				productId: item.productId,
				variantId: item.variantId ?? null,
				quantity: item.quantity,
			});
		}
	}

	for (const item of mergedItems.values()) {
		const product = productMap.get(item.productId);
		if (!product) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"একটি নির্বাচিত পণ্য বর্তমানে পাওয়া যাচ্ছে না",
			);
		}

		const effectiveStatus = computeEffectiveAvailabilityStatus(product, now);
		if (effectiveStatus === AvailabilityStatus.COMING_SOON) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`${product.nameBn} এখনও অর্ডার নেওয়া শুরু হয়নি (শীঘ্রই আসছে)`,
				"",
				"PRODUCT_COMING_SOON",
			);
		}
		if (effectiveStatus === AvailabilityStatus.OUT_OF_SEASON) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`${product.nameBn} এর মৌসুম শেষ হয়েছে`,
				"",
				"PRODUCT_OUT_OF_SEASON",
			);
		}

		if (effectiveStatus === AvailabilityStatus.PRE_ORDER) {
			hasPreOrderItems = true;
			if (product.expectedDeliveryFrom) {
				expectedFromTimestamps.push(product.expectedDeliveryFrom.getTime());
			}
			if (product.expectedDeliveryTo) {
				expectedToTimestamps.push(product.expectedDeliveryTo.getTime());
			}
		} else {
			hasAvailableItems = true;
		}

		let unitPrice = product.salePrice ?? product.basePrice;
		let variantName: string | null = null;
		let availableStock = product.stock;

		if (item.variantId) {
			const variant = product.variants.find((v) => v.id === item.variantId);
			if (!variant) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					`${product.nameBn} এর নির্বাচিত ধরনটি পাওয়া যাচ্ছে না`,
				);
			}
			unitPrice = variant.salePrice ?? variant.price;
			variantName = variant.nameBn;
			availableStock = variant.stock;
		} else if (product.variants.length > 0) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`${product.nameBn} এর একটি ধরন/ওজন নির্বাচন করুন`,
			);
		}

		const offerResult = calculateLineOffer(
			product.offers,
			item.variantId,
			item.quantity,
		);
		const totalUnitsNeeded = item.quantity + offerResult.freeQuantity;

		if (effectiveStatus === AvailabilityStatus.PRE_ORDER) {
			if (
				product.preOrderRemaining !== null &&
				product.preOrderRemaining < totalUnitsNeeded
			) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					`${product.nameBn}${variantName ? ` (${variantName})` : ""} এর প্রি-অর্ডার সীমা অতিক্রম করেছে (বাকি: ${product.preOrderRemaining})`,
					"",
					"PREORDER_LIMIT_EXCEEDED",
				);
			}
		} else if (availableStock < totalUnitsNeeded) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`${product.nameBn}${variantName ? ` (${variantName})` : ""} এর পর্যাপ্ত স্টক নেই (মজুদ: ${availableStock})`,
			);
		}

		const lineTotal = unitPrice * item.quantity;
		subtotal += lineTotal;

		orderItemsData.push({
			productId: product.id,
			variantId: item.variantId,
			productNameBn: product.nameBn,
			productNameEn: product.nameEn,
			variantName,
			imageUrl: product.images[0]?.url ?? null,
			unitLabel: variantName || product.unitType,
			unitPrice,
			quantity: item.quantity,
			freeQuantity: offerResult.freeQuantity,
			lineTotal,
			offerTitle: offerResult.offerTitle,
			availabilityStatus: effectiveStatus,
			preOrderHasLimit: product.preOrderRemaining !== null,
		});
	}

	if (hasPreOrderItems && hasAvailableItems) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"প্রি-অর্ডার এবং সাধারণ পণ্য একসাথে অর্ডার করা যাবে না। অনুগ্রহ করে আলাদাভাবে অর্ডার করুন।",
			"",
			"MIXED_PREORDER_CART",
		);
	}

	const orderIsPreOrder = hasPreOrderItems && !hasAvailableItems;
	const orderExpectedDeliveryFrom =
		orderIsPreOrder && expectedFromTimestamps.length > 0
			? new Date(Math.min(...expectedFromTimestamps))
			: null;
	const orderExpectedDeliveryTo =
		orderIsPreOrder && expectedToTimestamps.length > 0
			? new Date(Math.max(...expectedToTimestamps))
			: null;

	// 3. Apply coupon if provided
	let discount = 0;
	let couponId: string | null = null;
	let couponCode: string | null = null;
	let couponUsageLimit: number | null = null;

	if (payload.couponCode) {
		const coupon = await prisma.coupon.findUnique({
			where: { code: payload.couponCode },
		});
		if (!coupon) {
			throw new AppError(httpStatus.BAD_REQUEST, "সঠিক কুপন কোড দিন");
		}
		const couponResult = CouponServices.computeCouponDiscount(coupon, subtotal);
		discount = couponResult.discount;
		couponId = couponResult.couponId;
		couponCode = couponResult.code;
		couponUsageLimit = coupon.usageLimit;
	}

	// 4. Calculate delivery charge from district
	const deliveryInfo = await DeliveryServices.calculateDeliveryCharge(
		district.id,
		subtotal,
	);
	const deliveryCharge = deliveryInfo.charge;
	const grandTotal = Math.max(0, subtotal - discount + deliveryCharge);

	// 5. Prepare payment via provider interface
	const paymentProvider = getPaymentProvider(payload.paymentMethod);
	const paymentPrep = await paymentProvider.preparePayment({
		orderId: "pending",
		orderNumber: "pending",
		amount: grandTotal,
		senderNumber: payload.bkashSenderNumber,
		trxId: payload.bkashTrxId,
	});

	// 6. Execute transactional order creation + stock deduction
	const year = new Date().getFullYear();

	const createdOrder = await prisma.$transaction(async (tx) => {
		const txNow = new Date();
		// Atomic stock / pre-order remaining deduction
		for (const item of orderItemsData) {
			const totalUnits = item.quantity + item.freeQuantity;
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

		if (couponId) {
			const updatedCoupon = await tx.coupon.updateMany({
				where:
					couponUsageLimit !== null
						? { id: couponId, usedCount: { lt: couponUsageLimit } }
						: { id: couponId },
				data: { usedCount: { increment: 1 } },
			});
			if (updatedCoupon.count === 0) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"এই কুপন কোডটির ব্যবহারের সীমা শেষ",
				);
			}
		}

		const counter = await tx.orderCounter.upsert({
			where: { year },
			update: { lastNumber: { increment: 1 } },
			create: { year, lastNumber: 1 },
		});

		const orderNumber = `MB-${year}-${String(counter.lastNumber).padStart(6, "0")}`;

		return tx.order.create({
			data: {
				orderNumber,
				customerName: payload.customerName,
				phone: payload.phone,
				email: payload.email || null,
				address: payload.address,
				deliveryNote: payload.deliveryNote,
				districtId: district.id,
				thanaId: thana.id,
				districtName: district.nameBn,
				thanaName: thana.nameBn,
				subtotal,
				discount,
				couponCode,
				couponId,
				deliveryCharge,
				grandTotal,
				paymentMethod: paymentPrep.method,
				paymentStatus: paymentPrep.status,
				orderStatus: OrderStatus.PENDING,
				isPreOrder: orderIsPreOrder,
				expectedDeliveryFrom: orderExpectedDeliveryFrom,
				expectedDeliveryTo: orderExpectedDeliveryTo,
				ipAddress,
				items: {
					create: orderItemsData.map(
						({ preOrderHasLimit: _omit, ...itemRow }) => itemRow,
					),
				},
				payment: {
					create: {
						method: paymentPrep.method,
						provider: paymentPrep.provider,
						status: paymentPrep.status,
						amount: paymentPrep.amount,
						senderNumber: paymentPrep.senderNumber,
						trxId: paymentPrep.trxId,
					},
				},
				statusHistory: {
					create: {
						orderStatus: OrderStatus.PENDING,
						paymentStatus: paymentPrep.status,
						note:
							paymentPrep.method === PaymentMethod.BKASH
								? "অর্ডার তৈরি হয়েছে (বিকাশ পেমেন্ট ভেরিফিকেশনের জন্য অপেক্ষমাণ)"
								: "অর্ডার তৈরি হয়েছে (ক্যাশ অন ডেলিভারি)",
						changedBy: "Customer",
					},
				},
			},
			include: {
				items: true,
				payment: true,
				statusHistory: { orderBy: { createdAt: "asc" } },
			},
		});
	});

	// Run WhatsApp alert, Meta CAPI Purchase & abandoned-cart recovery in parallel after DB commit
	await Promise.allSettled([
		NotificationServices.notifyNewOrder(createdOrder),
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
}) => ({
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
	items: order.items,
	statusHistory: order.statusHistory,
});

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
import {
	normalizePhoneSearch,
	parseDhakaDateEnd,
	parseDhakaDateStart,
} from "../../utils/helpers";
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
	isPreOrder: z.enum(["true", "false"]).optional(),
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
	if (query.isPreOrder === "true") {
		andConditions.push({ isPreOrder: true });
	} else if (query.isPreOrder === "false") {
		andConditions.push({ isPreOrder: false });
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

	return {
		data,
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
			},
		}),
		prisma.siteSetting.findUnique({ where: { id: 1 } }),
	]);

	if (!order) {
		throw new AppError(httpStatus.NOT_FOUND, "Order not found");
	}

	return {
		order,
		shop: siteSetting,
	};
};

const updateOrderStatus = async (
	id: string,
	payload: IUpdateOrderStatusPayload,
	adminUser: RequestUser,
) => {
	const order = await prisma.order.findUnique({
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

	const updated = await prisma.$transaction(async (tx) => {
		if (shouldRestoreStock) {
			for (const item of order.items) {
				const totalUnits = item.quantity + item.freeQuantity;
				if (item.availabilityStatus === AvailabilityStatus.PRE_ORDER) {
					if (item.productId) {
						const prod = await tx.product.findUnique({
							where: { id: item.productId },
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
									nextRemaining = Math.min(prod.preOrderLimit, nextRemaining);
								}
							}
							await tx.product.update({
								where: { id: item.productId },
								data: {
									soldCount: nextSold,
									...(prod.preOrderRemaining !== null && {
										preOrderRemaining: nextRemaining,
									}),
								},
							});
						}
					}
					continue;
				}
				if (item.variantId) {
					await tx.productVariant.updateMany({
						where: { id: item.variantId },
						data: { stock: { increment: totalUnits } },
					});
				}
				if (item.productId) {
					await tx.product.updateMany({
						where: { id: item.productId },
						data: {
							stock: { increment: totalUnits },
							soldCount: { decrement: totalUnits },
						},
					});
				}
			}
		}

		const updatedOrder = await tx.order.update({
			where: { id },
			data: {
				orderStatus: payload.orderStatus,
				...(payload.orderStatus === OrderStatus.DELIVERED && {
					deliveredAt: new Date(),
				}),
				...(payload.orderStatus === OrderStatus.CANCELLED && {
					cancelledAt: new Date(),
				}),
			},
			include: {
				items: true,
				payment: true,
				statusHistory: { orderBy: { createdAt: "asc" } },
			},
		});

		await tx.orderStatusHistory.create({
			data: {
				orderId: id,
				orderStatus: payload.orderStatus,
				note: payload.note || `অর্ডার স্ট্যাটাস আপডেট: ${payload.orderStatus}`,
				changedBy: adminUser.name,
			},
		});

		return updatedOrder;
	});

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
	trackOrder,
	getAllOrdersAdmin,
	getOrderByIdAdmin,
	updateOrderStatus,
	updateOrderPaymentStatus,
};
