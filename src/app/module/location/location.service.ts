import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import httpStatus from "http-status";
import type { IDistrictQuery } from "./location.interface";

const getAllDistricts = async (query: IDistrictQuery) => {
  const search = query.search?.trim();

  const districts = await prisma.district.findMany({
    where: search
      ? {
          OR: [
            { nameEn: { contains: search, mode: "insensitive" } },
            { nameBn: { contains: search, mode: "insensitive" } },
          ],
        }
      : undefined,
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
    orderBy: { nameEn: "asc" },
  });

  return districts;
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
