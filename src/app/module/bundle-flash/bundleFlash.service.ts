import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import { deleteFromCloudinary, uploadToCloudinary } from "../../lib/cloudinary";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { slugify } from "../../utils/helpers";
import { parseQuery } from "../../utils/queryValidation";
import {
	computeBundleSummary,
	pickBestFlashSale,
} from "./bundleFlash.pricing";
import {
	BundleListQueryZodSchema,
	FlashSaleListQueryZodSchema,
} from "./bundleFlash.validation";

const bundleInclude = {
	items: {
		include: {
			product: {
				select: {
					id: true,
					nameBn: true,
					nameEn: true,
					slug: true,
					basePrice: true,
					salePrice: true,
					stock: true,
					isActive: true,
					availabilityStatus: true,
					preOrderRemaining: true,
					seasonEndsAt: true,
					unitType: true,
					images: { take: 1, orderBy: { sortOrder: "asc" as const } },
				},
			},
			variant: {
				select: {
					id: true,
					nameBn: true,
					nameEn: true,
					price: true,
					salePrice: true,
					stock: true,
					isActive: true,
				},
			},
		},
	},
};

const getPublicBundles = async (rawQuery: Record<string, unknown>) => {
	const query = parseQuery(BundleListQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;
	const now = new Date();

	const andConditions: Prisma.BundleWhereInput[] = [
		{ isActive: true },
		{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
		{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
	];

	if (query.search) {
		andConditions.push({
			OR: [
				{ nameBn: { contains: query.search, mode: "insensitive" } },
				{ nameEn: { contains: query.search, mode: "insensitive" } },
			],
		});
	}

	const where: Prisma.BundleWhereInput = { AND: andConditions };
	const [bundles, total, activeFlashSales] = await Promise.all([
		prisma.bundle.findMany({
			where,
			include: bundleInclude,
			orderBy: [{ isFeatured: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
			skip,
			take: limit,
		}),
		prisma.bundle.count({ where }),
		prisma.flashSale.findMany({
			where: {
				isActive: true,
				bundleId: { not: null },
				startsAt: { lte: now },
				endsAt: { gte: now },
			},
			orderBy: { sortOrder: "asc" },
		}),
	]);

	const items = bundles.map((bundle) => {
		const summary = computeBundleSummary(bundle.bundlePrice, bundle.items, now);
		const flash = pickBestFlashSale(
			activeFlashSales,
			{ bundleId: bundle.id },
			bundle.bundlePrice,
			1,
			now,
		);
		const effectivePrice = flash.applied ? flash.salePrice : bundle.bundlePrice;
		const totalSavings = Math.max(0, summary.regularTotal - effectivePrice);
		return {
			...bundle,
			regularTotal: summary.regularTotal,
			effectivePrice,
			savings: totalSavings,
			availableStock: summary.availableStock,
			isOrderable: summary.isOrderable,
			hasPreOrder: summary.hasPreOrder,
			flashSale: flash.applied ? flash : null,
		};
	});

	return {
		items,
		serverTime: now.toISOString(),
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

const getPublicBundleBySlug = async (slug: string) => {
	const now = new Date();
	const bundle = await prisma.bundle.findUnique({
		where: { slug },
		include: bundleInclude,
	});
	if (
		!bundle ||
		!bundle.isActive ||
		(bundle.startsAt && bundle.startsAt > now) ||
		(bundle.endsAt && bundle.endsAt < now)
	) {
		throw new AppError(httpStatus.NOT_FOUND, "বান্ডেলটি পাওয়া যায়নি");
	}

	const activeFlashSales = await prisma.flashSale.findMany({
		where: {
			isActive: true,
			bundleId: bundle.id,
			startsAt: { lte: now },
			endsAt: { gte: now },
		},
		orderBy: { sortOrder: "asc" },
	});

	const summary = computeBundleSummary(bundle.bundlePrice, bundle.items, now);
	const flash = pickBestFlashSale(
		activeFlashSales,
		{ bundleId: bundle.id },
		bundle.bundlePrice,
		1,
		now,
	);
	const effectivePrice = flash.applied ? flash.salePrice : bundle.bundlePrice;

	return {
		bundle: {
			...bundle,
			regularTotal: summary.regularTotal,
			effectivePrice,
			savings: Math.max(0, summary.regularTotal - effectivePrice),
			availableStock: summary.availableStock,
			isOrderable: summary.isOrderable,
			hasPreOrder: summary.hasPreOrder,
			flashSale: flash.applied ? flash : null,
		},
		serverTime: now.toISOString(),
	};
};

const getPublicFlashSales = async () => {
	const now = new Date();
	const rows = await prisma.flashSale.findMany({
		where: {
			isActive: true,
			startsAt: { lte: now },
			endsAt: { gte: now },
		},
		include: {
			product: {
				select: {
					id: true,
					nameBn: true,
					nameEn: true,
					slug: true,
					basePrice: true,
					salePrice: true,
					stock: true,
					isActive: true,
					availabilityStatus: true,
					unitType: true,
					unitValue: true,
					images: { take: 1, orderBy: { sortOrder: "asc" } },
				},
			},
			variant: {
				select: {
					id: true,
					nameBn: true,
					nameEn: true,
					price: true,
					salePrice: true,
					stock: true,
					isActive: true,
				},
			},
			bundle: {
				select: {
					id: true,
					nameBn: true,
					nameEn: true,
					slug: true,
					bundlePrice: true,
					imageUrl: true,
					isActive: true,
				},
			},
		},
		orderBy: [{ sortOrder: "asc" }, { endsAt: "asc" }],
		take: 24,
	});

	const items = [];
	for (const row of rows) {
		if (row.maxQuantity !== null && row.soldQuantity >= row.maxQuantity) {
			continue;
		}
		if (row.bundle && !row.bundle.isActive) continue;
		if (row.product && !row.product.isActive) continue;
		if (row.variant && !row.variant.isActive) continue;

		const regularPrice = row.bundle
			? row.bundle.bundlePrice
			: row.variant
				? (row.variant.salePrice ?? row.variant.price)
				: row.product
					? (row.product.salePrice ?? row.product.basePrice)
					: 0;
		if (regularPrice <= 0) continue;

		const resolved = pickBestFlashSale(
			[row],
			{
				productId: row.productId,
				variantId: row.variantId,
				bundleId: row.bundleId,
			},
			regularPrice,
			1,
			now,
		);
		if (!resolved.applied) continue;

		items.push({
			...row,
			regularPrice,
			flashPrice: resolved.salePrice,
			discountPerUnit: resolved.discountPerUnit,
			remainingQuantity: resolved.remainingQuantity,
		});
	}

	return {
		items,
		serverTime: now.toISOString(),
	};
};

const getAdminBundles = async (rawQuery: Record<string, unknown>) => {
	const query = parseQuery(BundleListQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const where: Prisma.BundleWhereInput = {};
	if (query.isActive === "true") where.isActive = true;
	if (query.isActive === "false") where.isActive = false;
	if (query.search) {
		where.OR = [
			{ nameBn: { contains: query.search, mode: "insensitive" } },
			{ nameEn: { contains: query.search, mode: "insensitive" } },
			{ slug: { contains: query.search, mode: "insensitive" } },
		];
	}

	const now = new Date();
	const [bundles, total] = await Promise.all([
		prisma.bundle.findMany({
			where,
			include: bundleInclude,
			orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
			skip,
			take: limit,
		}),
		prisma.bundle.count({ where }),
	]);

	return {
		items: bundles.map((b) => ({
			...b,
			...computeBundleSummary(b.bundlePrice, b.items, now),
		})),
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

const validateBundleItems = async (
	items: Array<{ productId: string; variantId?: string | null; quantity: number }>,
) => {
	const prodIds = [...new Set(items.map((i) => i.productId))];
	const products = await prisma.product.findMany({
		where: { id: { in: prodIds } },
		include: { variants: true },
	});
	const prodMap = new Map(products.map((p) => [p.id, p]));

	for (const item of items) {
		const prod = prodMap.get(item.productId);
		if (!prod) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"বান্ডেলের একটি পণ্য ডাটাবেজে পাওয়া যায়নি",
			);
		}
		if (item.variantId) {
			const v = prod.variants.find((vr) => vr.id === item.variantId);
			if (!v) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					`${prod.nameBn} এর নির্বাচিত ভ্যারিয়েন্টটি পাওয়া যায়নি`,
				);
			}
		} else if (prod.variants.some((v) => v.isActive)) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`${prod.nameBn} এর একটি ভ্যারিয়েন্ট নির্বাচন করুন`,
			);
		}
	}
};

const createBundle = async (
	payload: {
		nameBn: string;
		nameEn: string;
		slug?: string;
		descriptionBn?: string | null;
		descriptionEn?: string | null;
		imageUrl?: string | null;
		bundlePrice: number;
		isActive?: boolean;
		isFeatured?: boolean;
		sortOrder?: number;
		startsAt?: Date | null;
		endsAt?: Date | null;
		items: Array<{
			productId: string;
			variantId?: string | null;
			quantity: number;
		}>;
	},
	file?: Express.Multer.File,
) => {
	await validateBundleItems(payload.items);

	const rawSlug = payload.slug
		? slugify(payload.slug)
		: slugify(payload.nameEn) || `bundle-${Date.now()}`;
	const existing = await prisma.bundle.findUnique({ where: { slug: rawSlug } });
	const finalSlug = existing ? `${rawSlug}-${Date.now().toString(36)}` : rawSlug;

	let imageUrl = payload.imageUrl ?? null;
	let imagePublicId: string | null = null;
	if (file) {
		const uploaded = await uploadToCloudinary(file.buffer, "bundles");
		imageUrl = uploaded.url;
		imagePublicId = uploaded.publicId;
	}

	try {
		const created = await prisma.bundle.create({
			data: {
				nameBn: payload.nameBn,
				nameEn: payload.nameEn,
				slug: finalSlug,
				descriptionBn: payload.descriptionBn ?? null,
				descriptionEn: payload.descriptionEn ?? null,
				imageUrl,
				imagePublicId,
				bundlePrice: payload.bundlePrice,
				isActive: payload.isActive ?? true,
				isFeatured: payload.isFeatured ?? false,
				sortOrder: payload.sortOrder ?? 0,
				startsAt: payload.startsAt ?? null,
				endsAt: payload.endsAt ?? null,
				items: {
					create: payload.items.map((item) => ({
						productId: item.productId,
						variantId: item.variantId ?? null,
						quantity: item.quantity,
					})),
				},
			},
			include: bundleInclude,
		});

		return {
			...created,
			...computeBundleSummary(created.bundlePrice, created.items),
		};
	} catch (err) {
		if (imagePublicId) {
			await deleteFromCloudinary(imagePublicId);
		}
		throw err;
	}
};

const updateBundle = async (
	id: string,
	payload: {
		nameBn?: string;
		nameEn?: string;
		slug?: string;
		descriptionBn?: string | null;
		descriptionEn?: string | null;
		imageUrl?: string | null;
		removeImage?: boolean;
		bundlePrice?: number;
		isActive?: boolean;
		isFeatured?: boolean;
		sortOrder?: number;
		startsAt?: Date | null;
		endsAt?: Date | null;
		items?: Array<{
			productId: string;
			variantId?: string | null;
			quantity: number;
		}>;
	},
	file?: Express.Multer.File,
) => {
	const existing = await prisma.bundle.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "বান্ডেল পাওয়া যায়নি");
	}
	if (payload.items) {
		await validateBundleItems(payload.items);
	}
	let nextSlug = payload.slug ? slugify(payload.slug) : undefined;
	if (nextSlug && nextSlug !== existing.slug) {
		const dup = await prisma.bundle.findUnique({ where: { slug: nextSlug } });
		if (dup) {
			nextSlug = `${nextSlug}-${Date.now().toString(36)}`;
		}
	}

	let nextImageUrl: string | null | undefined = payload.imageUrl;
	let nextImagePublicId: string | null | undefined;
	let newlyUploadedPublicId: string | null = null;
	if (file) {
		const uploaded = await uploadToCloudinary(file.buffer, "bundles");
		nextImageUrl = uploaded.url;
		nextImagePublicId = uploaded.publicId;
		newlyUploadedPublicId = uploaded.publicId;
	} else if (payload.removeImage) {
		nextImageUrl = null;
		nextImagePublicId = null;
	}

	try {
		const updated = await prisma.$transaction(async (tx) => {
			if (payload.items) {
				await tx.bundleItem.deleteMany({ where: { bundleId: id } });
			}
			return tx.bundle.update({
				where: { id },
				data: {
					nameBn: payload.nameBn,
					nameEn: payload.nameEn,
					...(nextSlug ? { slug: nextSlug } : {}),
					descriptionBn: payload.descriptionBn,
					descriptionEn: payload.descriptionEn,
					...(nextImageUrl !== undefined ? { imageUrl: nextImageUrl } : {}),
					...(nextImagePublicId !== undefined
						? { imagePublicId: nextImagePublicId }
						: {}),
					bundlePrice: payload.bundlePrice,
					isActive: payload.isActive,
					isFeatured: payload.isFeatured,
					sortOrder: payload.sortOrder,
					startsAt: payload.startsAt,
					endsAt: payload.endsAt,
					...(payload.items
						? {
								items: {
									create: payload.items.map((item) => ({
										productId: item.productId,
										variantId: item.variantId ?? null,
										quantity: item.quantity,
									})),
								},
							}
						: {}),
				},
				include: bundleInclude,
			});
		});

		if (
			(file || payload.removeImage) &&
			existing.imagePublicId &&
			existing.imagePublicId !== newlyUploadedPublicId
		) {
			await deleteFromCloudinary(existing.imagePublicId);
		}

		return {
			...updated,
			...computeBundleSummary(updated.bundlePrice, updated.items),
		};
	} catch (err) {
		if (newlyUploadedPublicId) {
			await deleteFromCloudinary(newlyUploadedPublicId);
		}
		throw err;
	}
};

const deleteBundle = async (id: string) => {
	const existing = await prisma.bundle.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "বান্ডেল পাওয়া যায়নি");
	}
	await prisma.bundle.delete({ where: { id } });
	if (existing.imagePublicId) {
		await deleteFromCloudinary(existing.imagePublicId);
	}
	return null;
};

const getAdminFlashSales = async (rawQuery: Record<string, unknown>) => {
	const query = parseQuery(FlashSaleListQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;
	const now = new Date();

	const andConditions: Prisma.FlashSaleWhereInput[] = [];
	if (query.status === "active") {
		andConditions.push({
			isActive: true,
			startsAt: { lte: now },
			endsAt: { gte: now },
		});
	} else if (query.status === "scheduled") {
		andConditions.push({
			isActive: true,
			startsAt: { gt: now },
		});
	} else if (query.status === "ended") {
		andConditions.push({
			OR: [{ endsAt: { lt: now } }, { isActive: false }],
		});
	}

	if (query.search) {
		andConditions.push({
			OR: [
				{ titleBn: { contains: query.search, mode: "insensitive" } },
				{ titleEn: { contains: query.search, mode: "insensitive" } },
				{ product: { nameBn: { contains: query.search, mode: "insensitive" } } },
				{ bundle: { nameBn: { contains: query.search, mode: "insensitive" } } },
			],
		});
	}

	const where: Prisma.FlashSaleWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const [items, total] = await Promise.all([
		prisma.flashSale.findMany({
			where,
			include: {
				product: {
					select: {
						id: true,
						nameBn: true,
						nameEn: true,
						slug: true,
						basePrice: true,
						salePrice: true,
					},
				},
				variant: {
					select: {
						id: true,
						nameBn: true,
						nameEn: true,
						price: true,
						salePrice: true,
					},
				},
				bundle: {
					select: {
						id: true,
						nameBn: true,
						nameEn: true,
						slug: true,
						bundlePrice: true,
					},
				},
			},
			orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
			skip,
			take: limit,
		}),
		prisma.flashSale.count({ where }),
	]);

	return {
		items,
		serverTime: now.toISOString(),
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

const createFlashSale = async (payload: {
	titleBn: string;
	titleEn?: string | null;
	badgeTextBn?: string | null;
	badgeTextEn?: string | null;
	productId?: string | null;
	variantId?: string | null;
	bundleId?: string | null;
	discountType: Prisma.FlashSaleCreateInput["discountType"];
	discountValue: number;
	maxQuantity?: number | null;
	startsAt: Date;
	endsAt: Date;
	isActive?: boolean;
	sortOrder?: number;
}) => {
	if (payload.productId) {
		const prod = await prisma.product.findUnique({
			where: { id: payload.productId },
			include: { variants: true },
		});
		if (!prod) {
			throw new AppError(httpStatus.NOT_FOUND, "পণ্যটি পাওয়া যায়নি");
		}
		if (
			payload.variantId &&
			!prod.variants.some((v) => v.id === payload.variantId)
		) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"ভ্যারিয়েন্টটি এই পণ্যের নয়",
			);
		}
	}
	if (payload.bundleId) {
		const bundle = await prisma.bundle.findUnique({
			where: { id: payload.bundleId },
		});
		if (!bundle) {
			throw new AppError(httpStatus.NOT_FOUND, "বান্ডেলটি পাওয়া যায়নি");
		}
	}

	return prisma.flashSale.create({
		data: {
			titleBn: payload.titleBn,
			titleEn: payload.titleEn ?? null,
			badgeTextBn: payload.badgeTextBn ?? null,
			badgeTextEn: payload.badgeTextEn ?? null,
			productId: payload.productId ?? null,
			variantId: payload.variantId ?? null,
			bundleId: payload.bundleId ?? null,
			discountType: payload.discountType,
			discountValue: payload.discountValue,
			maxQuantity: payload.maxQuantity ?? null,
			startsAt: payload.startsAt,
			endsAt: payload.endsAt,
			isActive: payload.isActive ?? true,
			sortOrder: payload.sortOrder ?? 0,
		},
		include: {
			product: { select: { id: true, nameBn: true, nameEn: true, slug: true } },
			variant: { select: { id: true, nameBn: true, nameEn: true } },
			bundle: { select: { id: true, nameBn: true, nameEn: true, slug: true } },
		},
	});
};

const updateFlashSale = async (
	id: string,
	payload: {
		titleBn?: string;
		titleEn?: string | null;
		badgeTextBn?: string | null;
		badgeTextEn?: string | null;
		discountType?: Prisma.FlashSaleUpdateInput["discountType"];
		discountValue?: number;
		maxQuantity?: number | null;
		startsAt?: Date;
		endsAt?: Date;
		isActive?: boolean;
		sortOrder?: number;
	},
) => {
	const existing = await prisma.flashSale.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "ফ্ল্যাশ সেল পাওয়া যায়নি");
	}
	return prisma.flashSale.update({
		where: { id },
		data: payload,
		include: {
			product: { select: { id: true, nameBn: true, nameEn: true, slug: true } },
			variant: { select: { id: true, nameBn: true, nameEn: true } },
			bundle: { select: { id: true, nameBn: true, nameEn: true, slug: true } },
		},
	});
};

const deleteFlashSale = async (id: string) => {
	const existing = await prisma.flashSale.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "ফ্ল্যাশ সেল পাওয়া যায়নি");
	}
	await prisma.flashSale.delete({ where: { id } });
	return null;
};

const getStackingSettings = async () => {
	const row = await prisma.siteSetting.upsert({
		where: { id: 1 },
		create: { id: 1 },
		update: {},
		select: {
			allowFlashSaleWithCoupon: true,
			allowFlashSaleWithTier: true,
			allowFlashSaleWithOffer: true,
			allowBundleWithCoupon: true,
		},
	});
	return row;
};

const updateStackingSettings = async (payload: {
	allowFlashSaleWithCoupon?: boolean;
	allowFlashSaleWithTier?: boolean;
	allowFlashSaleWithOffer?: boolean;
	allowBundleWithCoupon?: boolean;
}) => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		create: { id: 1, ...payload },
		update: payload,
		select: {
			allowFlashSaleWithCoupon: true,
			allowFlashSaleWithTier: true,
			allowFlashSaleWithOffer: true,
			allowBundleWithCoupon: true,
		},
	});
};

export const BundleFlashServices = {
	getPublicBundles,
	getPublicBundleBySlug,
	getPublicFlashSales,
	getAdminBundles,
	createBundle,
	updateBundle,
	deleteBundle,
	getAdminFlashSales,
	createFlashSale,
	updateFlashSale,
	deleteFlashSale,
	getStackingSettings,
	updateStackingSettings,
};
