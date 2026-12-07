import httpStatus from "http-status";
import z from "zod";
import type { Prisma } from "../../../generated/prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { parseQuery } from "../../utils/queryValidation";
import type {
	ICreateOfferPayload,
	IUpdateOfferPayload,
} from "./offer.interface";

const offerInclude = {
	product: {
		select: {
			id: true,
			nameBn: true,
			nameEn: true,
			slug: true,
			basePrice: true,
			salePrice: true,
			effectivePrice: true,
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
		},
	},
};

const PublicOfferQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(12),
});

const getPublicActiveOffers = async (rawQuery: unknown = {}) => {
	const query = parseQuery(PublicOfferQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;
	const now = new Date();
	const where: Prisma.OfferWhereInput = {
		isActive: true,
		product: { isActive: true },
		AND: [
			{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
			{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
		],
	};

	const [data, total] = await Promise.all([
		prisma.offer.findMany({
			where,
			include: offerInclude,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			skip,
			take: limit,
		}),
		prisma.offer.count({ where }),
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

const AdminOfferQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(50),
	search: z.string().trim().optional(),
	status: z.enum(["active", "inactive"]).optional(),
	sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

const getAllOffersAdmin = async (rawQuery: unknown = {}) => {
	const query = parseQuery(AdminOfferQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const andConditions: Prisma.OfferWhereInput[] = [];
	if (query.search) {
		andConditions.push({
			OR: [
				{ title: { contains: query.search, mode: "insensitive" } },
				{ titleEn: { contains: query.search, mode: "insensitive" } },
				{
					product: { nameBn: { contains: query.search, mode: "insensitive" } },
				},
				{
					product: { nameEn: { contains: query.search, mode: "insensitive" } },
				},
			],
		});
	}
	if (query.status === "active") {
		andConditions.push({ isActive: true });
	} else if (query.status === "inactive") {
		andConditions.push({ isActive: false });
	}

	const where: Prisma.OfferWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const [data, total] = await Promise.all([
		prisma.offer.findMany({
			where,
			include: offerInclude,
			orderBy: [{ createdAt: query.sortOrder }, { id: query.sortOrder }],
			skip,
			take: limit,
		}),
		prisma.offer.count({ where }),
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

const createOffer = async (payload: ICreateOfferPayload) => {
	const product = await prisma.product.findUnique({
		where: { id: payload.productId },
	});
	if (!product) {
		throw new AppError(httpStatus.NOT_FOUND, "Product not found");
	}

	if (payload.variantId) {
		const variant = await prisma.productVariant.findFirst({
			where: { id: payload.variantId, productId: payload.productId },
		});
		if (!variant) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Variant does not belong to the selected product",
			);
		}
	}

	return prisma.offer.create({
		data: payload,
		include: offerInclude,
	});
};

const updateOffer = async (id: string, payload: IUpdateOfferPayload) => {
	const existing = await prisma.offer.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Offer not found");
	}

	const productId = payload.productId ?? existing.productId;
	if (payload.variantId) {
		const variant = await prisma.productVariant.findFirst({
			where: { id: payload.variantId, productId },
		});
		if (!variant) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Variant does not belong to the selected product",
			);
		}
	}

	return prisma.offer.update({
		where: { id },
		data: payload,
		include: offerInclude,
	});
};

const deleteOffer = async (id: string) => {
	const existing = await prisma.offer.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Offer not found");
	}
	await prisma.offer.delete({ where: { id } });
	return null;
};

export const OfferServices = {
	getPublicActiveOffers,
	getAllOffersAdmin,
	createOffer,
	updateOffer,
	deleteOffer,
};
