import httpStatus from "http-status";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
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

const getPublicActiveOffers = async () => {
	const now = new Date();
	return prisma.offer.findMany({
		where: {
			isActive: true,
			product: { isActive: true },
			AND: [
				{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
				{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
			],
		},
		include: offerInclude,
		orderBy: { createdAt: "desc" },
	});
};

const getAllOffersAdmin = async () => {
	return prisma.offer.findMany({
		include: offerInclude,
		orderBy: { createdAt: "desc" },
	});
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
