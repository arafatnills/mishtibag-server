import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import httpStatus from "http-status";
import type { IDistrictQuery } from "./location.interface";

const getAllDistricts = async (query: IDistrictQuery) => {
	const search = query.search?.trim();
	const where = search
		? {
				OR: [
					{ nameEn: { contains: search, mode: "insensitive" as const } },
					{ nameBn: { contains: search, mode: "insensitive" as const } },
				],
			}
		: undefined;

	const hasPagination = query.page !== undefined || query.limit !== undefined;

	if (!hasPagination) {
		return prisma.district.findMany({
			where,
			include: {
				deliveryZone: {
					select: {
						id: true,
						name: true,
						nameEn: true,
						charge: true,
					},
				},
			},
			orderBy: [{ nameEn: "asc" }, { id: "asc" }],
			take: 100,
		});
	}

	const parsedPage = Number(query.page);
	const parsedLimit = Number(query.limit);
	const page = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
	const limit =
		Number.isInteger(parsedLimit) && parsedLimit >= 1
			? Math.min(100, parsedLimit)
			: 15;
	const skip = (page - 1) * limit;

	const [data, total] = await Promise.all([
		prisma.district.findMany({
			where,
			include: {
				deliveryZone: {
					select: {
						id: true,
						name: true,
						nameEn: true,
						charge: true,
					},
				},
			},
			orderBy: [{ nameEn: "asc" }, { id: "asc" }],
			skip,
			take: limit,
		}),
		prisma.district.count({ where }),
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

const getThanasByDistrict = async (districtId: number) => {
	if (!Number.isInteger(districtId) || districtId <= 0) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid district ID");
	}

	const district = await prisma.district.findUnique({
		where: { id: districtId },
		select: { id: true, nameEn: true, nameBn: true },
	});

	if (!district) {
		throw new AppError(httpStatus.NOT_FOUND, "District not found");
	}

	const thanas = await prisma.thana.findMany({
		where: { districtId },
		orderBy: { nameEn: "asc" },
	});

	return thanas;
};

export const LocationServices = {
	getAllDistricts,
	getThanasByDistrict,
};
