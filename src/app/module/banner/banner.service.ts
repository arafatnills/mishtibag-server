import httpStatus from "http-status";
import type { Prisma } from "../../../generated/prisma/client";
import { deleteFromCloudinary, uploadToCloudinary } from "../../lib/cloudinary";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { BrandServices } from "../brand/brand.service";
import type {
	IAdminBannerListQuery,
	IBannerUploadFiles,
	ICreateBannerPayload,
	IReorderBannersPayload,
	IUpdateBannerAutoplayPayload,
	IUpdateBannerPayload,
} from "./banner.interface";

const MAX_BANNERS = 10;

const getPublicBanners = async () => {
	const siteConfig = await BrandServices.getPublishedSiteConfig();
	if (!siteConfig.features.heroBanners) {
		return {
			banners: [],
			autoplay: { enabled: false, seconds: 3 },
		};
	}
	const now = new Date();
	const [banners, setting] = await Promise.all([
		prisma.banner.findMany({
			where: {
				isActive: true,
				AND: [
					{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
					{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
				],
			},
			orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
			select: {
				id: true,
				title: true,
				titleEn: true,
				subtitle: true,
				subtitleEn: true,
				imageUrl: true,
				mobileImageUrl: true,
				altText: true,
				altTextEn: true,
				link: true,
				buttonText: true,
				buttonTextEn: true,
				sortOrder: true,
			},
		}),
		prisma.siteSetting.upsert({
			where: { id: 1 },
			update: {},
			create: { id: 1 },
			select: {
				bannerAutoplayEnabled: true,
				bannerAutoplaySeconds: true,
			},
		}),
	]);

	return {
		banners,
		autoplay: {
			enabled: setting.bannerAutoplayEnabled,
			seconds: Math.min(10, Math.max(2, setting.bannerAutoplaySeconds)),
		},
	};
};

const getAllBannersAdmin = async (query: IAdminBannerListQuery) => {
	const page = query.page ?? 1;
	const limit = Math.min(50, Math.max(1, query.limit ?? 10));
	const skip = (page - 1) * limit;
	const search = query.search || query.searchTerm;
	const now = new Date();

	const where: Prisma.BannerWhereInput = {};
	if (search) {
		where.OR = [
			{ title: { contains: search, mode: "insensitive" } },
			{ titleEn: { contains: search, mode: "insensitive" } },
			{ subtitle: { contains: search, mode: "insensitive" } },
			{ subtitleEn: { contains: search, mode: "insensitive" } },
		];
	}

	if (query.status === "active") {
		where.isActive = true;
	} else if (query.status === "inactive") {
		where.isActive = false;
	} else if (query.status === "scheduled") {
		where.isActive = true;
		where.startsAt = { gt: now };
	} else if (query.status === "expired") {
		where.endsAt = { lt: now };
	}

	const [data, total] = await Promise.all([
		prisma.banner.findMany({
			where,
			orderBy: [
				{ sortOrder: query.sortOrder ?? "asc" },
				{ createdAt: "asc" },
				{ id: "asc" },
			],
			skip,
			take: limit,
		}),
		prisma.banner.count({ where }),
	]);

	return {
		data,
		meta: {
			page,
			limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / limit)),
		},
	};
};

const getBannerByIdAdmin = async (id: string) => {
	const banner = await prisma.banner.findUnique({ where: { id } });
	if (!banner) {
		throw new AppError(httpStatus.NOT_FOUND, "Banner not found");
	}
	return banner;
};

const createBanner = async (
	payload: ICreateBannerPayload,
	files?: IBannerUploadFiles,
) => {
	const totalCount = await prisma.banner.count();
	if (totalCount >= MAX_BANNERS) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Maximum ${MAX_BANNERS} hero banners allowed`,
		);
	}

	let imageUrl = payload.imageUrl || "";
	let imagePublicId: string | undefined;
	let mobileImageUrl = payload.mobileImageUrl ?? null;
	let mobileImagePublicId: string | undefined;

	if (files?.image) {
		const uploaded = await uploadToCloudinary(files.image.buffer, "banners");
		imageUrl = uploaded.url;
		imagePublicId = uploaded.publicId;
	}

	if (!imageUrl) {
		throw new AppError(httpStatus.BAD_REQUEST, "Banner image is required");
	}

	if (files?.mobileImage) {
		const uploadedMobile = await uploadToCloudinary(
			files.mobileImage.buffer,
			"banners",
		);
		mobileImageUrl = uploadedMobile.url;
		mobileImagePublicId = uploadedMobile.publicId;
	}

	let sortOrder = payload.sortOrder;
	if (sortOrder === undefined) {
		const agg = await prisma.banner.aggregate({ _max: { sortOrder: true } });
		sortOrder = (agg._max.sortOrder ?? -1) + 1;
	}

	return prisma.banner.create({
		data: {
			...payload,
			sortOrder,
			imageUrl,
			imagePublicId,
			mobileImageUrl,
			mobileImagePublicId,
		},
	});
};

const updateBanner = async (
	id: string,
	payload: IUpdateBannerPayload,
	files?: IBannerUploadFiles,
) => {
	const existing = await prisma.banner.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Banner not found");
	}

	const nextStartsAt =
		payload.startsAt !== undefined ? payload.startsAt : existing.startsAt;
	const nextEndsAt =
		payload.endsAt !== undefined ? payload.endsAt : existing.endsAt;
	if (nextStartsAt && nextEndsAt && nextEndsAt < nextStartsAt) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"endsAt: End date must be on or after start date",
		);
	}

	let imageUrl = payload.imageUrl;
	let imagePublicId: string | null | undefined;

	if (files?.image) {
		const uploaded = await uploadToCloudinary(files.image.buffer, "banners");
		imageUrl = uploaded.url;
		imagePublicId = uploaded.publicId;
		if (existing.imagePublicId) {
			await deleteFromCloudinary(existing.imagePublicId);
		}
	}

	let mobileImageUrl = payload.mobileImageUrl;
	let mobileImagePublicId: string | null | undefined;

	if (files?.mobileImage) {
		const uploadedMobile = await uploadToCloudinary(
			files.mobileImage.buffer,
			"banners",
		);
		mobileImageUrl = uploadedMobile.url;
		mobileImagePublicId = uploadedMobile.publicId;
		if (existing.mobileImagePublicId) {
			await deleteFromCloudinary(existing.mobileImagePublicId);
		}
	} else if (payload.mobileImageUrl === null) {
		mobileImagePublicId = null;
		if (existing.mobileImagePublicId) {
			await deleteFromCloudinary(existing.mobileImagePublicId);
		}
	}

	return prisma.banner.update({
		where: { id },
		data: {
			...payload,
			...(imageUrl !== undefined && { imageUrl }),
			...(imagePublicId !== undefined && { imagePublicId }),
			...(mobileImageUrl !== undefined && { mobileImageUrl }),
			...(mobileImagePublicId !== undefined && { mobileImagePublicId }),
		},
	});
};

const reorderBanners = async (payload: IReorderBannersPayload) => {
	const updates =
		"orderedIds" in payload
			? payload.orderedIds.map((id, index) => ({ id, sortOrder: index }))
			: payload.items;

	const ids = updates.map((u) => u.id);
	const existing = await prisma.banner.findMany({
		where: { id: { in: ids } },
		select: { id: true },
	});
	if (existing.length !== new Set(ids).size) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"One or more banner IDs do not exist",
		);
	}

	await prisma.$transaction(
		updates.map((item) =>
			prisma.banner.update({
				where: { id: item.id },
				data: { sortOrder: item.sortOrder },
			}),
		),
	);

	return prisma.banner.findMany({
		orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
	});
};

const updateAutoplaySettings = async (
	payload: IUpdateBannerAutoplayPayload,
) => {
	const setting = await prisma.siteSetting.upsert({
		where: { id: 1 },
		update: payload,
		create: { id: 1, ...payload },
		select: {
			bannerAutoplayEnabled: true,
			bannerAutoplaySeconds: true,
		},
	});

	return {
		enabled: setting.bannerAutoplayEnabled,
		seconds: Math.min(10, Math.max(2, setting.bannerAutoplaySeconds)),
	};
};

const deleteBanner = async (id: string) => {
	const existing = await prisma.banner.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Banner not found");
	}

	await prisma.banner.delete({ where: { id } });
	if (existing.imagePublicId) {
		await deleteFromCloudinary(existing.imagePublicId);
	}
	if (existing.mobileImagePublicId) {
		await deleteFromCloudinary(existing.mobileImagePublicId);
	}
	return null;
};

export const BannerServices = {
	getPublicBanners,
	getAllBannersAdmin,
	getBannerByIdAdmin,
	createBanner,
	updateBanner,
	reorderBanners,
	updateAutoplaySettings,
	deleteBanner,
};
