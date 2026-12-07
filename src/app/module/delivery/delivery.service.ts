import httpStatus from "http-status";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import type {
	ICreateDeliveryZonePayload,
	IUpdateDeliveryZonePayload,
	IUpdateDistrictDeliveryPayload,
} from "./delivery.interface";

const getPublicZones = async () => {
	return prisma.deliveryZone.findMany({
		where: { isActive: true },
		orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
		take: 50,
	});
};

import z from "zod";
import type { Prisma } from "../../../generated/prisma/client";
import { parseQuery } from "../../utils/queryValidation";

const AdminDeliveryZoneQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(50),
	search: z.string().trim().optional(),
	status: z.enum(["active", "inactive"]).optional(),
});

const getAllZonesAdmin = async (rawQuery: unknown = {}) => {
	const query = parseQuery(AdminDeliveryZoneQueryZodSchema, rawQuery);
	const page = query.page;
	const limit = query.limit;
	const skip = (page - 1) * limit;

	const andConditions: Prisma.DeliveryZoneWhereInput[] = [];
	if (query.search) {
		andConditions.push({
			OR: [
				{ name: { contains: query.search, mode: "insensitive" } },
				{ nameEn: { contains: query.search, mode: "insensitive" } },
			],
		});
	}
	if (query.status === "active") {
		andConditions.push({ isActive: true });
	} else if (query.status === "inactive") {
		andConditions.push({ isActive: false });
	}

	const where: Prisma.DeliveryZoneWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const [data, total] = await Promise.all([
		prisma.deliveryZone.findMany({
			where,
			include: {
				_count: {
					select: { districts: true },
				},
			},
			orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
			skip,
			take: limit,
		}),
		prisma.deliveryZone.count({ where }),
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

const calculateDeliveryCharge = async (districtId: number, subtotal = 0) => {
	if (!Number.isInteger(districtId) || districtId <= 0) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid district ID");
	}

	const [district, defaultZone, siteSetting] = await Promise.all([
		prisma.district.findUnique({
			where: { id: districtId },
			include: { deliveryZone: true },
		}),
		prisma.deliveryZone.findFirst({
			where: { isDefault: true, isActive: true },
			orderBy: { sortOrder: "asc" },
		}),
		prisma.siteSetting.findUnique({ where: { id: 1 } }),
	]);

	if (!district) {
		throw new AppError(httpStatus.NOT_FOUND, "District not found");
	}

	const freeThreshold = siteSetting?.freeDeliveryThreshold ?? 0;

	let baseCharge = 130;
	let zoneName = "সারা বাংলাদেশ";

	if (district.deliveryChargeOverride !== null) {
		baseCharge = district.deliveryChargeOverride;
		zoneName = district.nameBn;
	} else if (district.deliveryZone && district.deliveryZone.isActive) {
		baseCharge = district.deliveryZone.charge;
		zoneName = district.deliveryZone.name;
	} else if (defaultZone) {
		baseCharge = defaultZone.charge;
		zoneName = defaultZone.name;
	}

	const isFreeDelivery = freeThreshold > 0 && subtotal >= freeThreshold;
	const charge = isFreeDelivery ? 0 : baseCharge;

	return {
		districtId: district.id,
		districtNameBn: district.nameBn,
		districtNameEn: district.nameEn,
		zoneName,
		baseCharge,
		charge,
		isFreeDelivery,
		freeDeliveryThreshold: freeThreshold,
	};
};

const createZone = async (payload: ICreateDeliveryZonePayload) => {
	if (payload.isDefault) {
		await prisma.deliveryZone.updateMany({
			where: { isDefault: true },
			data: { isDefault: false },
		});
	}

	return prisma.deliveryZone.create({
		data: payload,
	});
};

const updateZone = async (id: string, payload: IUpdateDeliveryZonePayload) => {
	const existing = await prisma.deliveryZone.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Delivery zone not found");
	}

	if (payload.isDefault) {
		await prisma.deliveryZone.updateMany({
			where: { isDefault: true, id: { not: id } },
			data: { isDefault: false },
		});
	}

	return prisma.deliveryZone.update({
		where: { id },
		data: payload,
	});
};

const deleteZone = async (id: string) => {
	const existing = await prisma.deliveryZone.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "Delivery zone not found");
	}

	await prisma.deliveryZone.delete({ where: { id } });
	return null;
};

const updateDistrictDelivery = async (
	districtId: number,
	payload: IUpdateDistrictDeliveryPayload,
) => {
	const district = await prisma.district.findUnique({
		where: { id: districtId },
	});
	if (!district) {
		throw new AppError(httpStatus.NOT_FOUND, "District not found");
	}

	if (payload.deliveryZoneId) {
		const zone = await prisma.deliveryZone.findUnique({
			where: { id: payload.deliveryZoneId },
		});
		if (!zone) {
			throw new AppError(httpStatus.NOT_FOUND, "Delivery zone not found");
		}
	}

	return prisma.district.update({
		where: { id: districtId },
		data: {
			...(payload.deliveryZoneId !== undefined && {
				deliveryZoneId: payload.deliveryZoneId,
			}),
			...(payload.deliveryChargeOverride !== undefined && {
				deliveryChargeOverride: payload.deliveryChargeOverride,
			}),
		},
		include: {
			deliveryZone: true,
		},
	});
};

export const DeliveryServices = {
	getPublicZones,
	getAllZonesAdmin,
	calculateDeliveryCharge,
	createZone,
	updateZone,
	deleteZone,
	updateDistrictDelivery,
};
