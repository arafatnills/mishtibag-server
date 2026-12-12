import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import { AvailabilityStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { calculateLineOffer } from "../../utils/helpers";
import { BrandServices } from "../brand/brand.service";
import {
	type INextPriceTier,
	resolveUnitPriceWithTier,
} from "../bulk-pricing/bulkPricing.pricing";
import {
	computeBundleSummary,
	pickBestFlashSale,
} from "../bundle-flash/bundleFlash.pricing";
import { CouponServices } from "../coupon/coupon.service";
import { DeliveryServices } from "../delivery/delivery.service";
import {
	computeAllowedDeliveryDateWindow,
	parseAllowedWeekdays,
	validateDeliveryDateSelection,
} from "../delivery/deliverySlot.helpers";
import { DeliverySlotServices } from "../delivery/deliverySlot.service";
import {
	computeMaxRedeemablePoints,
	computePointsDiscountBdt,
} from "../loyalty/loyalty.helpers";
import { LoyaltyServices } from "../loyalty/loyalty.service";
import { computeEffectiveAvailabilityStatus } from "../product/product.availability";
import { OrderStatus } from "../../../generated/prisma/enums";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";
import type { ICreateOrderItemInput } from "./order.interface";

export interface IBundleComponentSnapshot {
	productId: string;
	variantId: string | null;
	quantity: number;
	productNameBn: string;
	productNameEn: string;
	variantName: string | null;
	availabilityStatus: AvailabilityStatus;
}

export interface IStockDeduction {
	productId: string;
	variantId: string | null;
	productNameBn: string;
	quantity: number;
	availabilityStatus: AvailabilityStatus;
	preOrderHasLimit: boolean;
}

export interface IComputedOrderLine {
	productId: string | null;
	variantId: string | null;
	bundleId: string | null;
	bundleNameBn: string | null;
	bundleNameEn: string | null;
	bundleComponents: Prisma.InputJsonValue | undefined;
	productNameBn: string;
	productNameEn: string;
	variantName: string | null;
	imageUrl: string | null;
	unitLabel: string;
	baseUnitPrice: number;
	unitPrice: number;
	appliedTierMinQty: number | null;
	appliedTierLabel: string | null;
	flashSaleId: string | null;
	flashSaleTitle: string | null;
	flashSaleDiscount: number;
	nextTier?: INextPriceTier | null;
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
	stockDeductions: IStockDeduction[];
	flashSaleDeductions: Array<{ flashSaleId: string; quantity: number }>;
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
	isGift: boolean;
	giftWrapSelected: boolean;
	giftWrapFee: number;
	giftRecipientDistrict: { id: number; nameBn: string; nameEn: string } | null;
	giftRecipientThana: { id: number; nameBn: string; nameEn: string } | null;
	preferredDeliveryDate: string | null;
	deliverySlotId: string | null;
	deliverySlotLabel: string | null;
	deliverySlotMaxCapacity: number | null;
	loyaltyPointsRedeemed: number;
	loyaltyDiscount: number;
	referralCodeUsed: string | null;
	referralDiscount: number;
	referrerAccountId: string | null;
	referrerPhone: string | null;
	referrerBonusPoints: number;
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
	isGift?: boolean;
	giftWrapSelected?: boolean;
	giftRecipientDistrictId?: number;
	giftRecipientThanaId?: number;
	preferredDeliveryDate?: string;
	deliverySlotId?: string;
	skipSlotRequiredCheck?: boolean;
	customerPhone?: string;
	redeemPoints?: number;
	loyaltyVerifyOrderNumber?: string;
	skipLoyaltyOrderVerify?: boolean;
	referralCode?: string;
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
	const siteConfig = await BrandServices.getPublishedSiteConfig();
	const features = siteConfig.features;

	if (params.couponCode && !features.coupons) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"কুপন সুবিধা সাময়িকভাবে বন্ধ আছে",
			"",
			"FEATURE_DISABLED",
		);
	}

	const hasBundlesInInput = params.items.some((i) => Boolean(i.bundleId));
	if (hasBundlesInInput && !features.bundlesFlashSales) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"কম্বো বান্ডেল সুবিধা বর্তমানে বন্ধ আছে",
			"",
			"FEATURE_DISABLED",
		);
	}

	const isGift = Boolean(params.isGift);
	const giftWrapSelected = Boolean(params.giftWrapSelected);
	if ((isGift || giftWrapSelected) && !features.giftOption) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"গিফট অর্ডার সুবিধা বর্তমানে বন্ধ আছে",
			"",
			"FEATURE_DISABLED",
		);
	}

	// 1. Validate district & thana relationship
	const [district, thana, giftDist, giftThana, giftSetting] =
		await Promise.all([
			prisma.district.findUnique({ where: { id: params.districtId } }),
			prisma.thana.findUnique({ where: { id: params.thanaId } }),
			isGift && params.giftRecipientDistrictId
				? prisma.district.findUnique({
						where: { id: params.giftRecipientDistrictId },
					})
				: Promise.resolve(null),
			isGift && params.giftRecipientThanaId
				? prisma.thana.findUnique({
						where: { id: params.giftRecipientThanaId },
					})
				: Promise.resolve(null),
			features.giftOption && giftWrapSelected
				? prisma.siteSetting
						.findUnique({
							where: { id: 1 },
							select: { giftWrapEnabled: true, giftWrapFee: true },
						})
						.catch(() => null)
				: Promise.resolve(null),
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

	if (isGift && params.giftRecipientDistrictId) {
		if (!giftDist) {
			throw new AppError(httpStatus.BAD_REQUEST, "প্রাপকের জেলা পাওয়া যায়নি");
		}
		if (!giftThana || giftThana.districtId !== giftDist.id) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"প্রাপকের থানা/উপজেলা নির্বাচিত জেলার অন্তর্ভুক্ত নয়",
			);
		}
	}

	let giftWrapFee = 0;
	if (giftWrapSelected && features.giftOption) {
		if (!giftSetting?.giftWrapEnabled) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"গিফট র‍্যাপিং সুবিধা বর্তমানে চালু নেই",
			);
		}
		giftWrapFee = Math.max(0, giftSetting.giftWrapFee);
	}

	// Merge duplicate lines before DB queries
	const mergedProducts = new Map<
		string,
		{ productId: string; variantId: string | null; quantity: number }
	>();
	const mergedBundles = new Map<
		string,
		{ bundleId: string; quantity: number }
	>();

	for (const item of params.items) {
		if (item.bundleId) {
			const existing = mergedBundles.get(item.bundleId);
			if (existing) {
				existing.quantity += item.quantity;
			} else {
				mergedBundles.set(item.bundleId, {
					bundleId: item.bundleId,
					quantity: item.quantity,
				});
			}
		} else if (item.productId) {
			const key = `${item.productId}:${item.variantId ?? "base"}`;
			const existing = mergedProducts.get(key);
			if (existing) {
				existing.quantity += item.quantity;
			} else {
				mergedProducts.set(key, {
					productId: item.productId,
					variantId: item.variantId ?? null,
					quantity: item.quantity,
				});
			}
		}
	}

	const productIds = [
		...new Set([...mergedProducts.values()].map((item) => item.productId)),
	];
	const bundleIds = [...mergedBundles.keys()];
	const now = new Date();

	const [
		products,
		priceTiers,
		bundles,
		activeFlashSales,
		stackingSetting,
	] = await Promise.all([
		productIds.length > 0
			? prisma.product.findMany({
					where: { id: { in: productIds }, isActive: true },
					include: {
						images: { take: 1, orderBy: { sortOrder: "asc" } },
						variants: { where: { isActive: true } },
						offers: { where: { isActive: true } },
					},
				})
			: Promise.resolve([]),
		features.bulkPricing && productIds.length > 0
			? prisma.productPriceTier
					.findMany({
						where: { productId: { in: productIds }, isActive: true },
						orderBy: { minQty: "asc" },
					})
					.catch(() => [])
			: Promise.resolve([]),
		features.bundlesFlashSales && bundleIds.length > 0
			? prisma.bundle.findMany({
					where: { id: { in: bundleIds }, isActive: true },
					include: {
						items: {
							include: {
								product: {
									select: {
										id: true,
										nameBn: true,
										nameEn: true,
										isActive: true,
										basePrice: true,
										salePrice: true,
										stock: true,
										availabilityStatus: true,
										preOrderLimit: true,
										preOrderRemaining: true,
										expectedDeliveryFrom: true,
										expectedDeliveryTo: true,
										seasonEndsAt: true,
									},
								},
								variant: {
									select: {
										id: true,
										nameBn: true,
										isActive: true,
										price: true,
										salePrice: true,
										stock: true,
									},
								},
							},
						},
					},
				})
			: Promise.resolve([]),
		features.bundlesFlashSales
			? prisma.flashSale
					.findMany({
						where: {
							isActive: true,
							startsAt: { lte: now },
							endsAt: { gte: now },
						},
						orderBy: { sortOrder: "asc" },
					})
					.catch(() => [])
			: Promise.resolve([]),
		features.bundlesFlashSales
			? prisma.siteSetting
					.findUnique({
						where: { id: 1 },
						select: {
							allowFlashSaleWithCoupon: true,
							allowFlashSaleWithTier: true,
							allowFlashSaleWithOffer: true,
							allowBundleWithCoupon: true,
						},
					})
					.catch(() => null)
			: Promise.resolve(null),
	]);

	const stacking = {
		allowFlashSaleWithCoupon: stackingSetting?.allowFlashSaleWithCoupon ?? false,
		allowFlashSaleWithTier: stackingSetting?.allowFlashSaleWithTier ?? false,
		allowFlashSaleWithOffer: stackingSetting?.allowFlashSaleWithOffer ?? false,
		allowBundleWithCoupon: stackingSetting?.allowBundleWithCoupon ?? false,
	};

	const tiersByProduct = new Map<string, typeof priceTiers>();
	for (const tier of priceTiers) {
		const list = tiersByProduct.get(tier.productId) ?? [];
		list.push(tier);
		tiersByProduct.set(tier.productId, list);
	}

	const productMap = new Map(products.map((p) => [p.id, p]));
	const bundleMap = new Map(bundles.map((b) => [b.id, b]));

	let subtotal = 0;
	let couponEligibleSubtotal = 0;
	let hasPreOrderItems = false;
	let hasAvailableItems = false;
	const expectedFromTimestamps: number[] = [];
	const expectedToTimestamps: number[] = [];

	const orderItemsData: IComputedOrderLine[] = [];
	const stockDeductionTracker = new Map<
		string,
		IStockDeduction & { availableLimit: number }
	>();
	const flashSaleDeductionMap = new Map<string, number>();

	const recordStockDeduction = (
		ded: IStockDeduction,
		availableLimit: number,
	) => {
		const key = `${ded.productId}:${ded.variantId ?? "base"}`;
		const existing = stockDeductionTracker.get(key);
		if (existing) {
			existing.quantity += ded.quantity;
			existing.availableLimit = Math.min(
				existing.availableLimit,
				availableLimit,
			);
		} else {
			stockDeductionTracker.set(key, { ...ded, availableLimit });
		}
		if (
			(stockDeductionTracker.get(key)?.quantity ?? 0) > availableLimit
		) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`${ded.productNameBn} এর পর্যাপ্ত স্টক নেই (মজুদ: ${availableLimit})`,
			);
		}
	};

	const recordFlashDeduction = (flashSaleId: string, qty: number) => {
		flashSaleDeductionMap.set(
			flashSaleId,
			(flashSaleDeductionMap.get(flashSaleId) ?? 0) + qty,
		);
	};

	// 2A. Regular products
	for (const item of mergedProducts.values()) {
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
			if (!features.preOrder) {
				throw new AppError(
					httpStatus.FORBIDDEN,
					`${product.nameBn} প্রি-অর্ডার সুবিধা সাময়িকভাবে বন্ধ আছে`,
					"",
					"FEATURE_DISABLED",
				);
			}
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

		let baseUnitPrice = product.salePrice ?? product.basePrice;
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
			baseUnitPrice = variant.salePrice ?? variant.price;
			variantName = variant.nameBn;
			availableStock = variant.stock;
		} else if (product.variants.length > 0) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`${product.nameBn} এর একটি ধরন/ওজন নির্বাচন করুন`,
			);
		}

		const initialFlash = features.bundlesFlashSales
			? pickBestFlashSale(
					activeFlashSales,
					{ productId: product.id, variantId: item.variantId },
					baseUnitPrice,
					item.quantity,
					now,
				)
			: null;

		let tierResolved = {
			baseUnitPrice,
			unitPrice: baseUnitPrice,
			appliedTierMinQty: null as number | null,
			appliedTierLabel: null as string | null,
			nextTier: null as INextPriceTier | null,
		};

		if (!initialFlash?.applied || stacking.allowFlashSaleWithTier) {
			tierResolved = resolveUnitPriceWithTier({
				baseUnitPrice,
				variantId: item.variantId,
				quantity: item.quantity,
				priceTiers: tiersByProduct.get(product.id) ?? [],
				enabled: features.bulkPricing,
			});
		}

		const resolvedFlash = features.bundlesFlashSales
			? pickBestFlashSale(
					activeFlashSales,
					{ productId: product.id, variantId: item.variantId },
					tierResolved.unitPrice,
					item.quantity,
					now,
				)
			: null;

		const flashApplied = Boolean(resolvedFlash?.applied);
		const unitPrice = flashApplied
			? (resolvedFlash?.salePrice ?? tierResolved.unitPrice)
			: tierResolved.unitPrice;
		const flashSaleDiscount = flashApplied
			? (resolvedFlash?.discountPerUnit ?? 0)
			: 0;

		if (flashApplied && resolvedFlash?.flashSaleId) {
			recordFlashDeduction(resolvedFlash.flashSaleId, item.quantity);
		}

		const allowOffer =
			features.offers && (!flashApplied || stacking.allowFlashSaleWithOffer);
		const offerResult = allowOffer
			? calculateLineOffer(product.offers, item.variantId, item.quantity)
			: { freeQuantity: 0, offerTitle: null };
		const totalUnitsNeeded = item.quantity + offerResult.freeQuantity;

		const maxLimit =
			effectiveStatus === AvailabilityStatus.PRE_ORDER
				? (product.preOrderRemaining ?? 99999)
				: availableStock;

		if (
			effectiveStatus === AvailabilityStatus.PRE_ORDER &&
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

		recordStockDeduction(
			{
				productId: product.id,
				variantId: item.variantId,
				productNameBn: product.nameBn,
				quantity: totalUnitsNeeded,
				availabilityStatus: effectiveStatus,
				preOrderHasLimit: product.preOrderRemaining !== null,
			},
			maxLimit,
		);

		const lineTotal = unitPrice * item.quantity;
		subtotal += lineTotal;
		if (!flashApplied || stacking.allowFlashSaleWithCoupon) {
			couponEligibleSubtotal += lineTotal;
		}

		orderItemsData.push({
			productId: product.id,
			variantId: item.variantId,
			bundleId: null,
			bundleNameBn: null,
			bundleNameEn: null,
			bundleComponents: undefined,
			productNameBn: product.nameBn,
			productNameEn: product.nameEn,
			variantName,
			imageUrl: product.images[0]?.url ?? null,
			unitLabel: variantName || product.unitType,
			baseUnitPrice: tierResolved.baseUnitPrice,
			unitPrice,
			appliedTierMinQty: tierResolved.appliedTierMinQty,
			appliedTierLabel: tierResolved.appliedTierLabel,
			flashSaleId: flashApplied ? (resolvedFlash?.flashSaleId ?? null) : null,
			flashSaleTitle: flashApplied
				? (resolvedFlash?.flashSaleTitle ?? null)
				: null,
			flashSaleDiscount,
			nextTier: tierResolved.nextTier,
			quantity: item.quantity,
			freeQuantity: offerResult.freeQuantity,
			lineTotal,
			offerTitle: offerResult.offerTitle,
			availabilityStatus: effectiveStatus,
			preOrderHasLimit: product.preOrderRemaining !== null,
		});
	}

	// 2B. Combo Bundles
	for (const line of mergedBundles.values()) {
		const bundle = bundleMap.get(line.bundleId);
		if (
			!bundle ||
			(bundle.startsAt && bundle.startsAt > now) ||
			(bundle.endsAt && bundle.endsAt < now)
		) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"নির্বাচিত কম্বো বান্ডেলটি বর্তমানে পাওয়া যাচ্ছে না",
			);
		}

		const summary = computeBundleSummary(bundle.bundlePrice, bundle.items, now);
		if (!summary.isOrderable || summary.availableStock < line.quantity) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`${bundle.nameBn} এর পর্যাপ্ত স্টক নেই (সর্বোচ্চ: ${summary.availableStock})`,
			);
		}

		if (summary.hasPreOrder) {
			hasPreOrderItems = true;
			for (const comp of bundle.items) {
				if (comp.product.expectedDeliveryFrom) {
					expectedFromTimestamps.push(
						comp.product.expectedDeliveryFrom.getTime(),
					);
				}
				if (comp.product.expectedDeliveryTo) {
					expectedToTimestamps.push(comp.product.expectedDeliveryTo.getTime());
				}
			}
		} else {
			hasAvailableItems = true;
		}

		const resolvedFlash = pickBestFlashSale(
			activeFlashSales,
			{ bundleId: bundle.id },
			bundle.bundlePrice,
			line.quantity,
			now,
		);
		const flashApplied = resolvedFlash.applied;
		const unitPrice = flashApplied ? resolvedFlash.salePrice : bundle.bundlePrice;
		const flashSaleDiscount = flashApplied ? resolvedFlash.discountPerUnit : 0;

		if (flashApplied && resolvedFlash.flashSaleId) {
			recordFlashDeduction(resolvedFlash.flashSaleId, line.quantity);
		}

		const compSnapshots: IBundleComponentSnapshot[] = [];
		for (const comp of bundle.items) {
			const effStatus = computeEffectiveAvailabilityStatus(comp.product, now);
			const totalCompQty = comp.quantity * line.quantity;
			const compLimit =
				effStatus === AvailabilityStatus.PRE_ORDER
					? (comp.product.preOrderRemaining ?? 99999)
					: comp.variant
						? comp.variant.stock
						: comp.product.stock;

			recordStockDeduction(
				{
					productId: comp.productId,
					variantId: comp.variantId,
					productNameBn: comp.product.nameBn,
					quantity: totalCompQty,
					availabilityStatus: effStatus,
					preOrderHasLimit: comp.product.preOrderRemaining !== null,
				},
				compLimit,
			);

			compSnapshots.push({
				productId: comp.productId,
				variantId: comp.variantId,
				quantity: comp.quantity,
				productNameBn: comp.product.nameBn,
				productNameEn: comp.product.nameEn,
				variantName: comp.variant?.nameBn ?? null,
				availabilityStatus: effStatus,
			});
		}

		const lineTotal = unitPrice * line.quantity;
		subtotal += lineTotal;
		if (
			stacking.allowBundleWithCoupon &&
			(!flashApplied || stacking.allowFlashSaleWithCoupon)
		) {
			couponEligibleSubtotal += lineTotal;
		}

		orderItemsData.push({
			productId: null,
			variantId: null,
			bundleId: bundle.id,
			bundleNameBn: bundle.nameBn,
			bundleNameEn: bundle.nameEn,
			bundleComponents: compSnapshots as unknown as Prisma.InputJsonValue,
			productNameBn: bundle.nameBn,
			productNameEn: bundle.nameEn,
			variantName: null,
			imageUrl: bundle.imageUrl,
			unitLabel: "কম্বো বান্ডেল",
			baseUnitPrice: summary.regularTotal,
			unitPrice,
			appliedTierMinQty: null,
			appliedTierLabel: null,
			flashSaleId: flashApplied ? resolvedFlash.flashSaleId : null,
			flashSaleTitle: flashApplied ? resolvedFlash.flashSaleTitle : null,
			flashSaleDiscount,
			nextTier: null,
			quantity: line.quantity,
			freeQuantity: 0,
			lineTotal,
			offerTitle:
				summary.savings > 0 ? `বান্ডেল সাশ্রয় ৳${summary.savings}` : null,
			availabilityStatus: summary.hasPreOrder
				? AvailabilityStatus.PRE_ORDER
				: AvailabilityStatus.AVAILABLE,
			preOrderHasLimit: false,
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

	// 3. Apply coupon if provided (respecting flash-sale & bundle stacking rules)
	let discount = 0;
	let couponId: string | null = null;
	let couponCode: string | null = null;
	let couponUsageLimit: number | null = null;

	if (params.couponCode) {
		if (couponEligibleSubtotal <= 0) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"ফ্ল্যাশ সেল বা কম্বো পণ্যে এই কুপন কোড প্রযোজ্য নয়",
				"",
				"COUPON_STACKING_DISABLED",
			);
		}
		const coupon = await prisma.coupon.findUnique({
			where: { code: params.couponCode },
		});
		if (!coupon) {
			throw new AppError(httpStatus.BAD_REQUEST, "সঠিক কুপন কোড দিন");
		}
		const couponResult = CouponServices.computeCouponDiscount(
			coupon,
			couponEligibleSubtotal,
		);
		discount = couponResult.discount;
		couponId = couponResult.couponId;
		couponCode = couponResult.code;
		couponUsageLimit = coupon.usageLimit;
	}

	// 3B. Apply Referral discount & Loyalty points redemption
	const requestedRedeemPoints = Math.max(
		0,
		Math.floor(params.redeemPoints ?? 0),
	);
	const requestedReferralCode = params.referralCode?.trim().toUpperCase() || "";
	if (
		(requestedRedeemPoints > 0 || Boolean(requestedReferralCode)) &&
		!features.loyaltyReferral
	) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"লয়্যালটি পয়েন্ট ও রেফারেল সুবিধা বর্তমানে বন্ধ আছে",
			"",
			"FEATURE_DISABLED",
		);
	}

	let loyaltyPointsRedeemed = 0;
	let loyaltyDiscount = 0;
	let referralCodeUsed: string | null = null;
	let referralDiscount = 0;
	let referrerAccountId: string | null = null;
	let referrerPhone: string | null = null;
	let referrerBonusPoints = 0;

	if (
		features.loyaltyReferral &&
		(requestedRedeemPoints > 0 || Boolean(requestedReferralCode))
	) {
		const loyaltySettings = await LoyaltyServices.getLoyaltySettings();
		if (couponCode && !loyaltySettings.loyaltyAllowWithCoupon) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"কুপনের সাথে লয়্যালটি পয়েন্ট বা রেফারেল ডিসকাউন্ট একসাথে ব্যবহার করা যাবে না",
				"",
				"LOYALTY_COUPON_CONFLICT",
			);
		}

		const normalizedCustomerPhone = params.customerPhone?.trim()
			? normalizeBdPhone(params.customerPhone.trim())
			: "";

		if (requestedReferralCode) {
			if (!BD_PHONE_REGEX.test(normalizedCustomerPhone)) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"রেফারেল কোড ব্যবহার করতে সঠিক মোবাইল নম্বর দিন",
				);
			}
			const referrer = await prisma.loyaltyAccount.findUnique({
				where: { referralCode: requestedReferralCode },
				select: { id: true, phone: true, referralCode: true },
			});
			if (!referrer) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"রেফারেল কোডটি সঠিক নয়",
					"",
					"INVALID_REFERRAL_CODE",
				);
			}
			if (referrer.phone === normalizedCustomerPhone) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"নিজের রেফারেল কোড নিজে ব্যবহার করা যাবে না",
					"",
					"SELF_REFERRAL_BLOCKED",
				);
			}
			const [existingRef, priorOrder] = await Promise.all([
				prisma.referralRecord.findUnique({
					where: { referredPhone: normalizedCustomerPhone },
					select: { id: true },
				}),
				prisma.order.findFirst({
					where: {
						phone: normalizedCustomerPhone,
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

			referralCodeUsed = referrer.referralCode;
			referrerAccountId = referrer.id;
			referrerPhone = referrer.phone;
			referrerBonusPoints = loyaltySettings.referralBonusPoints;
			referralDiscount = Math.min(
				Math.max(0, subtotal - discount),
				loyaltySettings.referralDiscountAmount,
			);
		}

		if (requestedRedeemPoints > 0) {
			if (!BD_PHONE_REGEX.test(normalizedCustomerPhone)) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"লয়্যালটি পয়েন্ট ব্যবহার করতে সঠিক মোবাইল নম্বর দিন",
				);
			}
			if (!params.skipLoyaltyOrderVerify) {
				const verifyNum = params.loyaltyVerifyOrderNumber?.trim().toUpperCase();
				if (!verifyNum) {
					throw new AppError(
						httpStatus.BAD_REQUEST,
						"পয়েন্ট রিডিম করতে আপনার একটি পূর্ববর্তী অর্ডার নম্বর দিন",
					);
				}
				const ownedOrder = await prisma.order.findFirst({
					where: { phone: normalizedCustomerPhone, orderNumber: verifyNum },
					select: { id: true },
				});
				if (!ownedOrder) {
					throw new AppError(
						httpStatus.BAD_REQUEST,
						"প্রদত্ত অর্ডার নম্বর ও মোবাইল নম্বর মিলছে না",
						"",
						"LOYALTY_VERIFICATION_FAILED",
					);
				}
			}

			const account = await prisma.loyaltyAccount.findUnique({
				where: { phone: normalizedCustomerPhone },
				select: { id: true, pointsBalance: true },
			});
			const subtotalAfterPromo = Math.max(
				0,
				subtotal - discount - referralDiscount,
			);
			const maxCap = computeMaxRedeemablePoints({
				pointsBalance: account?.pointsBalance ?? 0,
				subtotalAfterPromoDiscounts: subtotalAfterPromo,
				settings: loyaltySettings,
			});

			if (requestedRedeemPoints > maxCap.maxPoints) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					maxCap.maxPoints > 0
						? `এই অর্ডারে সর্বোচ্চ ${maxCap.maxPoints} পয়েন্ট রিডিম করা যাবে`
						: "এই অর্ডারে লয়্যালটি পয়েন্ট রিডিমের শর্ত পূরণ হয়নি",
					"",
					"LOYALTY_REDEEM_LIMIT",
				);
			}

			loyaltyPointsRedeemed = requestedRedeemPoints;
			loyaltyDiscount = Math.min(
				subtotalAfterPromo,
				computePointsDiscountBdt(
					loyaltyPointsRedeemed,
					loyaltySettings.loyaltyRedeemPointValueBdt,
				),
			);
		}
	}

	// 4. Calculate delivery charge from recipient district (for gift orders) or buyer district
	const deliveryTargetDistrictId =
		isGift && giftDist ? giftDist.id : district.id;
	const deliveryInfo = await DeliveryServices.calculateDeliveryCharge(
		deliveryTargetDistrictId,
		subtotal,
	);
	const calculatedDeliveryCharge = deliveryInfo.charge;
	const hasOverride =
		params.deliveryChargeOverride !== undefined &&
		params.deliveryChargeOverride !== null;
	const deliveryCharge = hasOverride
		? Math.max(0, Math.round(params.deliveryChargeOverride as number))
		: calculatedDeliveryCharge;

	const grandTotal = Math.max(
		0,
		subtotal -
			discount -
			referralDiscount -
			loyaltyDiscount +
			deliveryCharge +
			giftWrapFee,
	);

	// 5. Validate preferred delivery date & time slot (if deliverySlots enabled or provided)
	const hasSlotInput = Boolean(
		params.preferredDeliveryDate || params.deliverySlotId,
	);
	if (hasSlotInput && !features.deliverySlots) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"ডেলিভারি টাইম স্লট সুবিধা বর্তমানে বন্ধ আছে",
			"",
			"FEATURE_DISABLED",
		);
	}

	let resolvedPreferredDate: string | null = null;
	let resolvedSlotId: string | null = null;
	let resolvedSlotLabel: string | null = null;
	let resolvedSlotMaxCapacity: number | null = null;

	if (features.deliverySlots) {
		const slotSettings = await DeliverySlotServices.getSlotSettings();
		if (
			!params.skipSlotRequiredCheck &&
			slotSettings.deliverySlotRequired &&
			!params.preferredDeliveryDate
		) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"অনুগ্রহ করে পছন্দের ডেলিভারি তারিখ ও সময় নির্বাচন করুন",
				"",
				"DELIVERY_SLOT_REQUIRED",
			);
		}
		if (params.preferredDeliveryDate || params.deliverySlotId) {
			if (!params.preferredDeliveryDate) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"ডেলিভারি তারিখ এবং সময় স্লট দুটোই নির্বাচন করুন",
				);
			}

			const [blackouts, slot, activeSlotCount] = await Promise.all([
				prisma.deliveryBlackoutDate.findMany({
					where: { date: params.preferredDeliveryDate },
				}),
				params.deliverySlotId
					? prisma.deliverySlot.findUnique({
							where: { id: params.deliverySlotId },
						})
					: Promise.resolve(null),
				!params.deliverySlotId
					? prisma.deliverySlot.count({ where: { isActive: true } })
					: Promise.resolve(1),
			]);

			if (!params.deliverySlotId && activeSlotCount > 0) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"ডেলিভারি তারিখ এবং সময় স্লট দুটোই নির্বাচন করুন",
				);
			}

			if (params.deliverySlotId && (!slot || !slot.isActive)) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"নির্বাচিত ডেলিভারি স্লটটি বর্তমানে সক্রিয় নয়",
				);
			}

			const window = computeAllowedDeliveryDateWindow({
				now,
				minLeadDays: slotSettings.deliveryMinLeadDays,
				maxAdvanceDays: slotSettings.deliveryMaxAdvanceDays,
				cutoffTime: slotSettings.deliveryCutoffTime,
				isPreOrder: orderIsPreOrder,
				preOrderFrom: orderExpectedDeliveryFrom,
				preOrderTo: orderExpectedDeliveryTo,
			});

			const dateCheck = validateDeliveryDateSelection({
				dateKey: params.preferredDeliveryDate,
				minDate: window.minDate,
				maxDate: window.maxDate,
				allowedWeekdays: parseAllowedWeekdays(
					slotSettings.deliveryAllowedWeekdays,
				),
				blackoutDates: new Set(blackouts.map((b) => b.date)),
			});
			if (!dateCheck.ok) {
				throw new AppError(httpStatus.BAD_REQUEST, dateCheck.message);
			}

			resolvedPreferredDate = params.preferredDeliveryDate;
			resolvedSlotId = slot ? slot.id : null;
			resolvedSlotLabel = slot
				? `${slot.nameBn} (${slot.startTime}–${slot.endTime})`
				: null;
			resolvedSlotMaxCapacity = slot ? slot.maxCapacity : null;
		}
	}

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
		stockDeductions: [...stockDeductionTracker.values()].map(
			({ availableLimit: _omitLimit, ...d }) => d,
		),
		flashSaleDeductions: [...flashSaleDeductionMap.entries()].map(
			([flashSaleId, quantity]) => ({ flashSaleId, quantity }),
		),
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
		isGift,
		giftWrapSelected: giftWrapFee > 0 || (isGift && giftWrapSelected),
		giftWrapFee,
		giftRecipientDistrict: giftDist
			? {
					id: giftDist.id,
					nameBn: giftDist.nameBn,
					nameEn: giftDist.nameEn,
				}
			: null,
		giftRecipientThana: giftThana
			? {
					id: giftThana.id,
					nameBn: giftThana.nameBn,
					nameEn: giftThana.nameEn,
				}
			: null,
		preferredDeliveryDate: resolvedPreferredDate,
		deliverySlotId: resolvedSlotId,
		deliverySlotLabel: resolvedSlotLabel,
		deliverySlotMaxCapacity: resolvedSlotMaxCapacity,
		loyaltyPointsRedeemed,
		loyaltyDiscount,
		referralCodeUsed,
		referralDiscount,
		referrerAccountId,
		referrerPhone,
		referrerBonusPoints,
		isPreOrder: orderIsPreOrder,
		expectedDeliveryFrom: orderExpectedDeliveryFrom,
		expectedDeliveryTo: orderExpectedDeliveryTo,
	};
}
