import httpStatus from "http-status";
import { AvailabilityStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { calculateLineOffer } from "../../utils/helpers";
import { CouponServices } from "../coupon/coupon.service";
import { DeliveryServices } from "../delivery/delivery.service";
import { computeEffectiveAvailabilityStatus } from "../product/product.availability";
import type { ICreateOrderItemInput } from "./order.interface";

export interface IComputedOrderLine {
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
}

export interface IComputedOrderPricing {
	district: { id: number; nameBn: string; nameEn: string };
	thana: { id: number; nameBn: string; nameEn: string };
	items: IComputedOrderLine[];
	subtotal: number;
	discount: number;
	couponId: string | null;
	couponCode: string | null;
	couponUsageLimit: number | null;
	calculatedDeliveryCharge: number;
	isFreeDeliveryApplied: boolean;
	deliveryCharge: number;
	deliveryChargeOverridden: boolean;
	grandTotal: number;
	isPreOrder: boolean;
	expectedDeliveryFrom: Date | null;
	expectedDeliveryTo: Date | null;
}

export interface IComputeOrderPricingParams {
	districtId: number;
	thanaId: number;
	items: ICreateOrderItemInput[];
	couponCode?: string;
	deliveryChargeOverride?: number | null;
}

/**
 * Shared authoritative order pricing & availability engine used by:
 * - Public checkout order creation
 * - Admin manual order preview
 * - Admin manual order creation
 */
export async function computeOrderPricing(
	params: IComputeOrderPricingParams,
): Promise<IComputedOrderPricing> {
	// 1. Validate district & thana relationship
	const [district, thana] = await Promise.all([
		prisma.district.findUnique({ where: { id: params.districtId } }),
		prisma.thana.findUnique({ where: { id: params.thanaId } }),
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

	// 2. Fetch active products, variants & active offers from DB (never trust client prices)
	const productIds = [...new Set(params.items.map((item) => item.productId))];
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

	const orderItemsData: IComputedOrderLine[] = [];

	// Merge duplicate product+variant lines if sent separately
	const mergedItems = new Map<
		string,
		{ productId: string; variantId: string | null; quantity: number }
	>();
	for (const item of params.items) {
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

	if (params.couponCode) {
		const coupon = await prisma.coupon.findUnique({
			where: { code: params.couponCode },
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

	// 4. Calculate delivery charge from district (with optional admin override)
	const deliveryInfo = await DeliveryServices.calculateDeliveryCharge(
		district.id,
		subtotal,
	);
	const calculatedDeliveryCharge = deliveryInfo.charge;
	const hasOverride =
		params.deliveryChargeOverride !== undefined &&
		params.deliveryChargeOverride !== null;
	const deliveryCharge = hasOverride
		? Math.max(0, Math.round(params.deliveryChargeOverride as number))
		: calculatedDeliveryCharge;

	const grandTotal = Math.max(0, subtotal - discount + deliveryCharge);

	return {
		district: {
			id: district.id,
			nameBn: district.nameBn,
			nameEn: district.nameEn,
		},
		thana: {
			id: thana.id,
			nameBn: thana.nameBn,
			nameEn: thana.nameEn,
		},
		items: orderItemsData,
		subtotal,
		discount,
		couponId,
		couponCode,
		couponUsageLimit,
		calculatedDeliveryCharge,
		isFreeDeliveryApplied: hasOverride ? false : deliveryInfo.isFreeDelivery,
		deliveryCharge,
		deliveryChargeOverridden: hasOverride,
		grandTotal,
		isPreOrder: orderIsPreOrder,
		expectedDeliveryFrom: orderExpectedDeliveryFrom,
		expectedDeliveryTo: orderExpectedDeliveryTo,
	};
}
