import httpStatus from "http-status";
import { deleteFromCloudinary, uploadToCloudinary } from "../../lib/cloudinary";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { slugify } from "../../utils/helpers";
import type {
	ICreateCategoryPayload,
	IUpdateCategoryPayload,
} from "./category.interface";

const getPublicCategories = async () => {
	return prisma.category.findMany({
		where: { isActive: true },
		include: {
			_count: {
				select: {
					products: { where: { isActive: true } },
				},
			},
		},
		orderBy: { sortOrder: "asc" },
	});
};

const getAllCategoriesAdmin = async () => {
	return prisma.category.findMany({
		include: {
			_count: {
				select: { products: true },
			},
		},
		orderBy: { sortOrder: "asc" },
	});
};

const getCategoryBySlug = async (slug: string) => {
	const category = await prisma.category.findUnique({
		where: { slug },
		include: {
			_count: {
				select: {
					products: { where: { isActive: true } },
				},
			},
		},
	});

	if (!category || !category.isActive) {
		throw new AppError(httpStatus.NOT_FOUND, "Category not found");
	}

	return category;
};

const createCategory = async (
	payload: ICreateCategoryPayload,
	file?: Express.Multer.File,
) => {
	const slug = payload.slug ? slugify(payload.slug) : slugify(payload.nameEn);
	if (!slug) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid category slug");
	}

	const existing = await prisma.category.findUnique({ where: { slug } });
	if (existing) {
		throw new AppError(
			httpStatus.CONFLICT,
			"A category with this slug already exists",
		);
	}

	let imageUrl = payload.imageUrl;
	let imagePublicId: string | undefined;

	if (file) {
		const uploaded = await uploadToCloudinary(file.buffer, "categories");
		imageUrl = uploaded.url;
		imagePublicId = uploaded.publicId;
	}

	return prisma.category.create({
		data: {
			...payload,
			slug,
			imageUrl,
			imagePublicId,
		},
	});
};

const updateCategory = async (
	id: string,
	payload: IUpdateCategoryPayload,
	file?: Express.Multer.File,
) => {
	const existing = await prisma.category.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Category not found");
	}

	let slug = existing.slug;
	if (payload.slug) {
		slug = slugify(payload.slug);
		const conflict = await prisma.category.findFirst({
			where: { slug, id: { not: id } },
		});
		if (conflict) {
			throw new AppError(
				httpStatus.CONFLICT,
				"Another category already uses this slug",
			);
		}
	}

	let imageUrl = payload.imageUrl;
	let imagePublicId = existing.imagePublicId;

	if (file) {
		const uploaded = await uploadToCloudinary(file.buffer, "categories");
		imageUrl = uploaded.url;
		imagePublicId = uploaded.publicId;
		if (existing.imagePublicId) {
			await deleteFromCloudinary(existing.imagePublicId);
		}
	}

	return prisma.category.update({
		where: { id },
		data: {
			...payload,
			slug,
			...(imageUrl !== undefined && { imageUrl }),
			...(imagePublicId !== undefined && { imagePublicId }),
		},
	});
};

const deleteCategory = async (id: string) => {
	const existing = await prisma.category.findUnique({
		where: { id },
		include: { _count: { select: { products: true } } },
	});
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Category not found");
	}

	if (existing._count.products > 0) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Cannot delete a category that has products. Move or delete its products first.",
		);
	}

	await prisma.category.delete({ where: { id } });
	if (existing.imagePublicId) {
		await deleteFromCloudinary(existing.imagePublicId);
	}
	return null;
};

export const CategoryServices = {
	getPublicCategories,
	getAllCategoriesAdmin,
	getCategoryBySlug,
	createCategory,
	updateCategory,
	deleteCategory,
};
