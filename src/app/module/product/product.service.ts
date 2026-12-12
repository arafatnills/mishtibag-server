import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import { deleteFromCloudinary, uploadToCloudinary } from "../../lib/cloudinary";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { getPagination, slugify } from "../../utils/helpers";
import { BrandServices } from "../brand/brand.service";
import { resolveProductAndVariantFlashSales } from "../bundle-flash/bundleFlash.pricing";
import { checkAndNotifyLowStockForProducts } from "../notification/lowStock.service";
import {
	buildAvailabilityWhereCondition,
	computeEffectiveAvailabilityStatus,
	parseAvailabilityFilter,
	toPublicProductDto,
} from "./product.availability";
import type {
	ICreateProductPayload,
	IProductQuery,
	IUpdateProductPayload,
	IVariantInput,
} from "./product.interface";

const productInclude = {
	category: {
		select: {
			id: true,
			nameBn: true,
			nameEn: true,
			slug: true,
		},
	},
	images: {
		orderBy: { sortOrder: "asc" as const },
	},
	variants: {
		where: { isActive: true },
		orderBy: { sortOrder: "asc" as const },
	},
	offers: {
		where: { isActive: true },
		orderBy: { buyQuantity: "asc" as const },
	},
};

const computeEffectivePriceAndStock = (
	basePrice: number,
	salePrice: number | null | undefined,
	stock: number,
	variants?: {
		price: number;
		salePrice: number | null;
		stock: number;
		isActive: boolean;
	}[],
) => {
	const activeVariants = (variants || []).filter((v) => v.isActive);
	if (activeVariants.length > 0) {
		const minPrice = Math.min(
			...activeVariants.map((v) => v.salePrice ?? v.price),
		);
		const totalStock = activeVariants.reduce((sum, v) => sum + v.stock, 0);
		return { effectivePrice: minPrice, stock: totalStock };
	}

	return {
		effectivePrice: salePrice ?? basePrice,
		stock,
	};
};

const fetchActiveFlashSalesMap = async (
	productIds: string[],
	now = new Date(),
) => {
	const map = new Map<
		string,
		Awaited<ReturnType<typeof prisma.flashSale.findMany>>
	>();
	if (productIds.length === 0) return map;
	const siteConfig = await BrandServices.getPublishedSiteConfig().catch(
		() => null,
	);
	if (!siteConfig?.features.bundlesFlashSales) return map;
	const sales = await prisma.flashSale
		.findMany({
			where: {
				isActive: true,
				productId: { in: productIds },
				startsAt: { lte: now },
				endsAt: { gte: now },
			},
			orderBy: { sortOrder: "asc" },
		})
		.catch(() => []);
	for (const sale of sales) {
		if (!sale.productId) continue;
		if (sale.maxQuantity !== null && sale.soldQuantity >= sale.maxQuantity) {
			continue;
		}
		const list = map.get(sale.productId) ?? [];
		list.push(sale);
		map.set(sale.productId, list);
	}
	return map;
};

const fetchActivePriceTiersMap = async (productIds: string[]) => {
	const map = new Map<
		string,
		Awaited<ReturnType<typeof prisma.productPriceTier.findMany>>
	>();
	if (productIds.length === 0) return map;
	const siteConfig = await BrandServices.getPublishedSiteConfig().catch(
		() => null,
	);
	if (!siteConfig?.features.bulkPricing) return map;
	const tiers = await prisma.productPriceTier
		.findMany({
			where: { productId: { in: productIds }, isActive: true },
			orderBy: { minQty: "asc" },
		})
		.catch(() => []);
	for (const tier of tiers) {
		const list = map.get(tier.productId) ?? [];
		list.push(tier);
		map.set(tier.productId, list);
	}
	return map;
};

const syncProductComputedFields = async (productId: string) => {
	const product = await prisma.product.findUnique({
		where: { id: productId },
		include: { variants: true },
	});
	if (!product) return;

	const computed = computeEffectivePriceAndStock(
		product.basePrice,
		product.salePrice,
		product.stock,
		product.variants,
	);

	await prisma.product.update({
		where: { id: productId },
		data: {
			effectivePrice: computed.effectivePrice,
			stock: computed.stock,
		},
	});
};

const getPublicProducts = async (query: IProductQuery) => {
	const { page, limit, skip } = getPagination(query);
	const search = (query.search || query.searchTerm || "").trim();
	const now = new Date();

	const andConditions: Prisma.ProductWhereInput[] = [
		{ isActive: true },
		{ category: { isActive: true } },
	];

	if (search) {
		andConditions.push({
			OR: [
				{ nameBn: { contains: search, mode: "insensitive" } },
				{ nameEn: { contains: search, mode: "insensitive" } },
				{ shortDescription: { contains: search, mode: "insensitive" } },
				{ origin: { contains: search, mode: "insensitive" } },
			],
		});
	}

	if (query.category) {
		andConditions.push({
			OR: [
				{ category: { slug: query.category } },
				{ categoryId: query.category },
			],
		});
	}

	if (query.minPrice) {
		const min = Number(query.minPrice);
		if (!Number.isNaN(min)) {
			andConditions.push({ effectivePrice: { gte: min } });
		}
	}

	if (query.maxPrice) {
		const max = Number(query.maxPrice);
		if (!Number.isNaN(max)) {
			andConditions.push({ effectivePrice: { lte: max } });
		}
	}

	if (query.inStock === "true") {
		andConditions.push({ stock: { gt: 0 } });
	}

	if (query.featured === "true") {
		andConditions.push({ isFeatured: true });
	}

	const availabilityFilter = parseAvailabilityFilter(query.availability);
	if (availabilityFilter) {
		andConditions.push(
			buildAvailabilityWhereCondition(availabilityFilter, now),
		);
	}

	if (query.hasOffer === "true") {
		andConditions.push({
			offers: {
				some: {
					isActive: true,
					AND: [
						{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
						{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
					],
				},
			},
		});
	}

	let orderBy: Prisma.ProductOrderByWithRelationInput[] = [
		{ sortOrder: "asc" },
		{ createdAt: "desc" },
		{ id: "asc" },
	];

	switch (query.sort) {
		case "price_asc":
			orderBy = [{ effectivePrice: "asc" }, { id: "asc" }];
			break;
		case "price_desc":
			orderBy = [{ effectivePrice: "desc" }, { id: "asc" }];
			break;
		case "popular":
			orderBy = [{ soldCount: "desc" }, { createdAt: "desc" }, { id: "asc" }];
			break;
		case "newest":
			orderBy = [{ createdAt: "desc" }, { id: "asc" }];
			break;
	}

	const where: Prisma.ProductWhereInput = { AND: andConditions };

	const [data, total] = await Promise.all([
		prisma.product.findMany({
			where,
			include: productInclude,
			orderBy,
			skip,
			take: limit,
		}),
		prisma.product.count({ where }),
	]);

	const publicIds = data.map((p) => p.id);
	const [tiersMap, flashMap] = await Promise.all([
		fetchActivePriceTiersMap(publicIds),
		fetchActiveFlashSalesMap(publicIds, now),
	]);

	return {
		data: data.map((product) => {
			const dto = toPublicProductDto(product, now);
			const { productFlashSale, variantsWithFlash } =
				resolveProductAndVariantFlashSales({
					productId: product.id,
					regularPrice: product.salePrice ?? product.basePrice,
					variants: dto.variants,
					sales: flashMap.get(product.id) ?? [],
					now,
				});
			return {
				...dto,
				variants: variantsWithFlash,
				priceTiers: tiersMap.get(product.id) ?? [],
				flashSale: productFlashSale,
			};
		}),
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

const AdminProductsQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(15),
	search: z.string().trim().optional(),
	searchTerm: z.string().trim().optional(),
	category: z.string().trim().optional(),
	status: z.enum(["active", "inactive"]).optional(),
	isActive: z.enum(["true", "false"]).optional(),
	featured: z.enum(["true", "false"]).optional(),
	availability: z.string().trim().optional(),
	stock: z.enum(["in", "low", "out"]).optional(),
	minPrice: z.coerce.number().int().min(0).optional(),
	maxPrice: z.coerce.number().int().min(0).optional(),
	hasOffer: z.enum(["true", "false"]).optional(),
	sortBy: z
		.enum([
			"sortOrder",
			"createdAt",
			"effectivePrice",
			"stock",
			"soldCount",
			"nameBn",
		])
		.default("sortOrder"),
	sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

const getAllProductsAdmin = async (rawQuery: IProductQuery) => {
	const query = parseQuery(AdminProductsQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;
	const search = (query.search || query.searchTerm || "").trim();
	const now = new Date();

	const andConditions: Prisma.ProductWhereInput[] = [];

	if (search) {
		andConditions.push({
			OR: [
				{ nameBn: { contains: search, mode: "insensitive" } },
				{ nameEn: { contains: search, mode: "insensitive" } },
				{ slug: { contains: search, mode: "insensitive" } },
			],
		});
	}

	if (query.category) {
		andConditions.push({
			OR: [
				{ category: { slug: query.category } },
				{ categoryId: query.category },
			],
		});
	}

	if (query.status === "active" || query.isActive === "true") {
		andConditions.push({ isActive: true });
	} else if (query.status === "inactive" || query.isActive === "false") {
		andConditions.push({ isActive: false });
	}

	if (query.featured === "true") {
		andConditions.push({ isFeatured: true });
	} else if (query.featured === "false") {
		andConditions.push({ isFeatured: false });
	}

	if (query.stock === "out") {
		andConditions.push({ stock: { lte: 0 } });
	} else if (query.stock === "low") {
		andConditions.push({ stock: { gt: 0, lte: 10 } });
	} else if (query.stock === "in") {
		andConditions.push({ stock: { gt: 10 } });
	}

	if (query.minPrice !== undefined || query.maxPrice !== undefined) {
		const effectivePrice: Prisma.IntFilter = {};
		if (query.minPrice !== undefined) effectivePrice.gte = query.minPrice;
		if (query.maxPrice !== undefined) effectivePrice.lte = query.maxPrice;
		andConditions.push({ effectivePrice });
	}

	if (query.hasOffer === "true") {
		andConditions.push({ offers: { some: { isActive: true } } });
	} else if (query.hasOffer === "false") {
		andConditions.push({ offers: { none: { isActive: true } } });
	}

	const adminAvailability = parseAvailabilityFilter(query.availability);
	if (adminAvailability) {
		andConditions.push(buildAvailabilityWhereCondition(adminAvailability, now));
	}

	const where: Prisma.ProductWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const orderBy: Prisma.ProductOrderByWithRelationInput[] =
		query.sortBy === "sortOrder"
			? [{ sortOrder: query.sortOrder }, { createdAt: "desc" }, { id: "asc" }]
			: [{ [query.sortBy]: query.sortOrder }, { id: "asc" }];

	const [data, total] = await Promise.all([
		prisma.product.findMany({
			where,
			include: {
				...productInclude,
				variants: { orderBy: { sortOrder: "asc" } },
			},
			orderBy,
			skip,
			take: limit,
		}),
		prisma.product.count({ where }),
	]);

	const productIds = data.map((p) => p.id);
	const notifyCounts =
		productIds.length > 0
			? await prisma.stockNotifyRequest.groupBy({
					by: ["productId"],
					where: {
						productId: { in: productIds },
						status: "PENDING",
					},
					_count: { _all: true },
				})
			: [];
	const notifyCountMap = new Map(
		notifyCounts.map((item) => [item.productId, item._count._all]),
	);

	return {
		data: data.map((product) => ({
			...product,
			effectiveAvailabilityStatus: computeEffectiveAvailabilityStatus(
				product,
				now,
			),
			pendingNotifyCount: notifyCountMap.get(product.id) ?? 0,
		})),
		meta: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit),
		},
	};
};

const getProductBySlug = async (slug: string) => {
	const now = new Date();
	const product = await prisma.product.findUnique({
		where: { slug },
		include: productInclude,
	});

	if (!product || !product.isActive) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}

	const relatedProducts = await prisma.product.findMany({
		where: {
			categoryId: product.categoryId,
			isActive: true,
			id: { not: product.id },
		},
		include: productInclude,
		orderBy: [{ isFeatured: "desc" }, { soldCount: "desc" }],
		take: 4,
	});

	const allIds = [product.id, ...relatedProducts.map((r) => r.id)];
	const [tiersMap, flashMap] = await Promise.all([
		fetchActivePriceTiersMap(allIds),
		fetchActiveFlashSalesMap(allIds, now),
	]);

	const enrichProduct = (p: typeof product) => {
		const dto = toPublicProductDto(p, now);
		const { productFlashSale, variantsWithFlash } =
			resolveProductAndVariantFlashSales({
				productId: p.id,
				regularPrice: p.salePrice ?? p.basePrice,
				variants: dto.variants,
				sales: flashMap.get(p.id) ?? [],
				now,
			});
		return {
			...dto,
			variants: variantsWithFlash,
			priceTiers: tiersMap.get(p.id) ?? [],
			flashSale: productFlashSale,
		};
	};

	return {
		product: enrichProduct(product),
		relatedProducts: relatedProducts.map(enrichProduct),
	};
};

const getProductByIdAdmin = async (id: string) => {
	const product = await prisma.product.findUnique({
		where: { id },
		include: {
			...productInclude,
			variants: { orderBy: { sortOrder: "asc" } },
			offers: { orderBy: { createdAt: "desc" } },
		},
	});

	if (!product) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}

	const pendingNotifyCount = await prisma.stockNotifyRequest.count({
		where: { productId: id, status: "PENDING" },
	});
	const tiersMap = await fetchActivePriceTiersMap([id]);

	return {
		...product,
		effectiveAvailabilityStatus: computeEffectiveAvailabilityStatus(product),
		pendingNotifyCount,
		priceTiers: tiersMap.get(id) ?? [],
	};
};

const createProduct = async (
	payload: ICreateProductPayload,
	files: Express.Multer.File[] = [],
) => {
	const category = await prisma.category.findUnique({
		where: { id: payload.categoryId },
	});
	if (!category) {
		throw new AppError(httpStatus.NOT_FOUND, "Category not found");
	}

	const slug = payload.slug ? slugify(payload.slug) : slugify(payload.nameEn);
	if (!slug) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid product slug");
	}

	const existing = await prisma.product.findUnique({ where: { slug } });
	if (existing) {
		throw new AppError(
			httpStatus.CONFLICT,
			"A product with this slug already exists",
		);
	}

	const uploadedImages = await Promise.all(
		files.map((file, idx) =>
			uploadToCloudinary(file.buffer, "products").then((res) => ({
				url: res.url,
				publicId: res.publicId,
				sortOrder: idx,
			})),
		),
	);

	const urlImages = (payload.imageUrls || []).map((url, idx) => ({
		url,
		sortOrder: uploadedImages.length + idx,
	}));

	const variants = payload.variants || [];
	const computed = computeEffectivePriceAndStock(
		payload.basePrice,
		payload.salePrice,
		payload.stock ?? 0,
		variants.map((v) => ({
			price: v.price,
			salePrice: v.salePrice ?? null,
			stock: v.stock,
			isActive: v.isActive ?? true,
		})),
	);

	const { imageUrls: _imgUrls, variants: _vars, ...productFields } = payload;

	const initialPreOrderRemaining =
		payload.preOrderLimit !== undefined ? payload.preOrderLimit : null;

	return prisma.product.create({
		data: {
			...productFields,
			slug,
			preOrderRemaining: initialPreOrderRemaining,
			stock: computed.stock,
			effectivePrice: computed.effectivePrice,
			images: {
				create: [...uploadedImages, ...urlImages],
			},
			variants: {
				create: variants.map((v, idx) => ({
					nameBn: v.nameBn,
					nameEn: v.nameEn,
					sku: v.sku,
					price: v.price,
					salePrice: v.salePrice ?? null,
					stock: v.stock,
					lowStockThreshold: v.lowStockThreshold ?? null,
					isActive: v.isActive ?? true,
					sortOrder: v.sortOrder ?? idx,
				})),
			},
		},
		include: {
			...productInclude,
			variants: { orderBy: { sortOrder: "asc" } },
		},
	});
};

const updateProduct = async (
	id: string,
	payload: IUpdateProductPayload,
	files: Express.Multer.File[] = [],
) => {
	const existing = await prisma.product.findUnique({
		where: { id },
		include: { variants: true, images: true },
	});
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}

	if (payload.categoryId) {
		const category = await prisma.category.findUnique({
			where: { id: payload.categoryId },
		});
		if (!category) {
			throw new AppError(httpStatus.NOT_FOUND, "Category not found");
		}
	}

	let slug = existing.slug;
	if (payload.slug) {
		slug = slugify(payload.slug);
		const conflict = await prisma.product.findFirst({
			where: { slug, id: { not: id } },
		});
		if (conflict) {
			throw new AppError(
				httpStatus.CONFLICT,
				"Another product already uses this slug",
			);
		}
	}

	const uploadedImages = await Promise.all(
		files.map((file, idx) =>
			uploadToCloudinary(file.buffer, "products").then((res) => ({
				url: res.url,
				publicId: res.publicId,
				sortOrder: existing.images.length + idx,
			})),
		),
	);

	const { imageUrls, variants, ...productFields } = payload;

	const mergedFrom =
		payload.expectedDeliveryFrom !== undefined
			? payload.expectedDeliveryFrom
			: existing.expectedDeliveryFrom;
	const mergedTo =
		payload.expectedDeliveryTo !== undefined
			? payload.expectedDeliveryTo
			: existing.expectedDeliveryTo;
	if (mergedFrom && mergedTo && mergedFrom > mergedTo) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Expected delivery start date must be on or before end date",
			"",
			"VALIDATION_ERROR",
		);
	}

	let nextPreOrderRemaining: number | null | undefined;
	if (payload.preOrderLimit !== undefined) {
		if (payload.preOrderLimit === null) {
			nextPreOrderRemaining = null;
		} else {
			const consumed =
				existing.preOrderLimit !== null && existing.preOrderRemaining !== null
					? Math.max(0, existing.preOrderLimit - existing.preOrderRemaining)
					: 0;
			nextPreOrderRemaining = Math.max(0, payload.preOrderLimit - consumed);
		}
	}

	await prisma.$transaction(async (tx) => {
		await tx.product.update({
			where: { id },
			data: {
				...productFields,
				...(nextPreOrderRemaining !== undefined && {
					preOrderRemaining: nextPreOrderRemaining,
				}),
				slug,
				...(uploadedImages.length > 0 && {
					images: { create: uploadedImages },
				}),
			},
		});

		if (imageUrls && imageUrls.length > 0) {
			await tx.productImage.createMany({
				data: imageUrls.map((url, idx) => ({
					productId: id,
					url,
					sortOrder: existing.images.length + uploadedImages.length + idx,
				})),
			});
		}

		if (variants !== undefined) {
			const incomingIds = variants.filter((v) => v.id).map((v) => v.id!);
			// Delete removed variants
			await tx.productVariant.deleteMany({
				where: {
					productId: id,
					id: { notIn: incomingIds },
				},
			});

			for (let idx = 0; idx < variants.length; idx++) {
				const v = variants[idx];
				if (v.id) {
					await tx.productVariant.update({
						where: { id: v.id },
						data: {
							nameBn: v.nameBn,
							nameEn: v.nameEn,
							sku: v.sku,
							price: v.price,
							salePrice: v.salePrice ?? null,
							stock: v.stock,
							lowStockThreshold: v.lowStockThreshold ?? null,
							isActive: v.isActive ?? true,
							sortOrder: v.sortOrder ?? idx,
						},
					});
				} else {
					await tx.productVariant.create({
						data: {
							productId: id,
							nameBn: v.nameBn,
							nameEn: v.nameEn,
							sku: v.sku,
							price: v.price,
							salePrice: v.salePrice ?? null,
							stock: v.stock,
							lowStockThreshold: v.lowStockThreshold ?? null,
							isActive: v.isActive ?? true,
							sortOrder: v.sortOrder ?? idx,
						},
					});
				}
			}
		}
	});

	await syncProductComputedFields(id);
	await checkAndNotifyLowStockForProducts([id]);
	const updatedProduct = await getProductByIdAdmin(id);
	const prevEffective = computeEffectiveAvailabilityStatus(existing);
	const becameAvailableFromUnavailable =
		(prevEffective === "COMING_SOON" || prevEffective === "OUT_OF_SEASON") &&
		(updatedProduct.effectiveAvailabilityStatus === "AVAILABLE" ||
			updatedProduct.effectiveAvailabilityStatus === "PRE_ORDER");

	return {
		...updatedProduct,
		becameAvailableFromUnavailable,
	};
};

const deleteProduct = async (id: string) => {
	const existing = await prisma.product.findUnique({
		where: { id },
		include: { images: true },
	});
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}

	await prisma.product.delete({ where: { id } });

	await Promise.all(
		existing.images.map((img) => deleteFromCloudinary(img.publicId)),
	);

	return null;
};

const uploadProductImages = async (
	productId: string,
	files: Express.Multer.File[],
) => {
	const product = await prisma.product.findUnique({
		where: { id: productId },
		include: { images: true },
	});
	if (!product) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}
	if (!files.length) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"At least one image is required",
		);
	}

	const uploaded = await Promise.all(
		files.map((file, idx) =>
			uploadToCloudinary(file.buffer, "products").then((res) => ({
				productId,
				url: res.url,
				publicId: res.publicId,
				sortOrder: product.images.length + idx,
			})),
		),
	);

	await prisma.productImage.createMany({ data: uploaded });
	return getProductByIdAdmin(productId);
};

const deleteProductImage = async (productId: string, imageId: string) => {
	const image = await prisma.productImage.findFirst({
		where: { id: imageId, productId },
	});
	if (!image) {
		throw new AppError(httpStatus.NOT_FOUND, "Product image not found");
	}

	await prisma.productImage.delete({ where: { id: imageId } });
	await deleteFromCloudinary(image.publicId);
	return null;
};

const addVariant = async (productId: string, payload: IVariantInput) => {
	const product = await prisma.product.findUnique({ where: { id: productId } });
	if (!product) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}

	const variant = await prisma.productVariant.create({
		data: {
			productId,
			nameBn: payload.nameBn,
			nameEn: payload.nameEn,
			sku: payload.sku,
			price: payload.price,
			salePrice: payload.salePrice ?? null,
			stock: payload.stock,
			lowStockThreshold: payload.lowStockThreshold ?? null,
			isActive: payload.isActive ?? true,
			sortOrder: payload.sortOrder ?? 0,
		},
	});

	await syncProductComputedFields(productId);
	await checkAndNotifyLowStockForProducts([productId]);
	return variant;
};

const updateVariant = async (
	productId: string,
	variantId: string,
	payload: Partial<IVariantInput>,
) => {
	const variant = await prisma.productVariant.findFirst({
		where: { id: variantId, productId },
	});
	if (!variant) {
		throw new AppError(httpStatus.NOT_FOUND, "Variant not found");
	}

	const updated = await prisma.productVariant.update({
		where: { id: variantId },
		data: payload,
	});

	await syncProductComputedFields(productId);
	await checkAndNotifyLowStockForProducts([productId]);
	return updated;
};

const deleteVariant = async (productId: string, variantId: string) => {
	const variant = await prisma.productVariant.findFirst({
		where: { id: variantId, productId },
	});
	if (!variant) {
		throw new AppError(httpStatus.NOT_FOUND, "Variant not found");
	}

	await prisma.productVariant.delete({ where: { id: variantId } });
	await syncProductComputedFields(productId);
	await checkAndNotifyLowStockForProducts([productId]);
	return null;
};

export const ProductServices = {
	getPublicProducts,
	getAllProductsAdmin,
	getProductBySlug,
	getProductByIdAdmin,
	createProduct,
	updateProduct,
	deleteProduct,
	uploadProductImages,
	deleteProductImage,
	addVariant,
	updateVariant,
	deleteVariant,
};
