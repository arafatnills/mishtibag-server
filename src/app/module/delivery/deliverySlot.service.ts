import httpStatus from "http-status";
import { OrderStatus } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { parseQuery } from "../../utils/queryValidation";
import {
	computeAllowedDeliveryDateWindow,
	enumerateDateKeys,
	getDhakaWeekday,
	parseAllowedWeekdays,
} from "./deliverySlot.helpers";
import { PublicDeliverySlotsQueryZodSchema } from "./deliverySlot.validation";

const DEFAULT_SLOT_SETTINGS = {
	deliverySlotRequired: false,
	deliveryMinLeadDays: 1,
	deliveryMaxAdvanceDays: 14,
	deliveryCutoffTime: "18:00",
	deliveryAllowedWeekdays: "0,1,2,3,4,5,6",
};

const getSlotSettings = async () => {
	const row = await prisma.siteSetting
		.findUnique({
			where: { id: 1 },
			select: {
				deliverySlotRequired: true,
				deliveryMinLeadDays: true,
				deliveryMaxAdvanceDays: true,
				deliveryCutoffTime: true,
				deliveryAllowedWeekdays: true,
			},
		})
		.catch(() => null);
	return row ?? DEFAULT_SLOT_SETTINGS;
};

const updateSlotSettings = async (payload: {
	deliverySlotRequired?: boolean;
	deliveryMinLeadDays?: number;
	deliveryMaxAdvanceDays?: number;
	deliveryCutoffTime?: string;
	deliveryAllowedWeekdays?: string;
}) => {
	return prisma.siteSetting.upsert({
		where: { id: 1 },
		create: { id: 1, ...payload },
		update: payload,
		select: {
			deliverySlotRequired: true,
			deliveryMinLeadDays: true,
			deliveryMaxAdvanceDays: true,
			deliveryCutoffTime: true,
			deliveryAllowedWeekdays: true,
		},
	});
};

const getPublicAvailableSlots = async (rawQuery: Record<string, unknown>) => {
	const query = parseQuery(PublicDeliverySlotsQueryZodSchema, rawQuery);
	const settings = await getSlotSettings();
	const now = new Date();
	const isPreOrder = query.isPreOrder === "true";
	const poFrom =
		query.preOrderFrom && !Number.isNaN(Date.parse(query.preOrderFrom))
			? new Date(query.preOrderFrom)
			: null;
	const poTo =
		query.preOrderTo && !Number.isNaN(Date.parse(query.preOrderTo))
			? new Date(query.preOrderTo)
			: null;

	const window = computeAllowedDeliveryDateWindow({
		now,
		minLeadDays: settings.deliveryMinLeadDays,
		maxAdvanceDays: settings.deliveryMaxAdvanceDays,
		cutoffTime: settings.deliveryCutoffTime,
		isPreOrder,
		preOrderFrom: poFrom,
		preOrderTo: poTo,
	});

	const candidateDates = enumerateDateKeys(window.minDate, window.maxDate, 35);
	const allowedWeekdays = parseAllowedWeekdays(settings.deliveryAllowedWeekdays);

	const [slots, blackouts, bookings] = await Promise.all([
		prisma.deliverySlot.findMany({
			where: { isActive: true },
			orderBy: [{ sortOrder: "asc" }, { startTime: "asc" }],
		}),
		prisma.deliveryBlackoutDate.findMany({
			where: { date: { gte: window.minDate, lte: window.maxDate } },
		}),
		candidateDates.length > 0
			? prisma.order.groupBy({
					by: ["preferredDeliveryDate", "deliverySlotId"],
					where: {
						preferredDeliveryDate: { in: candidateDates },
						deliverySlotId: { not: null },
						orderStatus: {
							notIn: [OrderStatus.CANCELLED, OrderStatus.RETURNED],
						},
					},
					_count: { _all: true },
				})
			: Promise.resolve([]),
	]);

	const blackoutSet = new Set(blackouts.map((b) => b.date));
	const countMap = new Map<string, number>();
	for (const b of bookings) {
		if (!b.preferredDeliveryDate || !b.deliverySlotId) continue;
		countMap.set(`${b.preferredDeliveryDate}:${b.deliverySlotId}`, b._count._all);
	}

	const availableDates = candidateDates
		.filter(
			(dateKey) =>
				allowedWeekdays.has(getDhakaWeekday(dateKey)) &&
				!blackoutSet.has(dateKey),
		)
		.map((dateKey) => ({
			date: dateKey,
			weekday: getDhakaWeekday(dateKey),
			slots: slots.map((slot) => {
				const booked = countMap.get(`${dateKey}:${slot.id}`) ?? 0;
				const remaining =
					slot.maxCapacity !== null
						? Math.max(0, slot.maxCapacity - booked)
						: null;
				return {
					id: slot.id,
					nameBn: slot.nameBn,
					nameEn: slot.nameEn,
					startTime: slot.startTime,
					endTime: slot.endTime,
					maxCapacity: slot.maxCapacity,
					bookedCount: booked,
					remainingCapacity: remaining,
					isFull: slot.maxCapacity !== null && booked >= slot.maxCapacity,
				};
			}),
		}));

	return {
		required: settings.deliverySlotRequired,
		rules: settings,
		window,
		availableDates,
		serverTime: now.toISOString(),
	};
};

const getAdminSlotsOverview = async () => {
	const [slots, blackoutDates, settings] = await Promise.all([
		prisma.deliverySlot.findMany({
			orderBy: [{ sortOrder: "asc" }, { startTime: "asc" }],
		}),
		prisma.deliveryBlackoutDate.findMany({
			orderBy: { date: "asc" },
		}),
		getSlotSettings(),
	]);
	return { slots, blackoutDates, settings };
};

const createSlot = async (payload: {
	nameBn: string;
	nameEn: string;
	startTime: string;
	endTime: string;
	maxCapacity?: number | null;
	sortOrder?: number;
	isActive?: boolean;
}) => {
	return prisma.deliverySlot.create({
		data: {
			nameBn: payload.nameBn,
			nameEn: payload.nameEn,
			startTime: payload.startTime,
			endTime: payload.endTime,
			maxCapacity: payload.maxCapacity ?? null,
			sortOrder: payload.sortOrder ?? 0,
			isActive: payload.isActive ?? true,
		},
	});
};

const updateSlot = async (
	id: string,
	payload: {
		nameBn?: string;
		nameEn?: string;
		startTime?: string;
		endTime?: string;
		maxCapacity?: number | null;
		sortOrder?: number;
		isActive?: boolean;
	},
) => {
	const existing = await prisma.deliverySlot.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "ডেলিভারি স্লট পাওয়া যায়নি");
	}
	return prisma.deliverySlot.update({
		where: { id },
		data: payload,
	});
};

const deleteSlot = async (id: string) => {
	const existing = await prisma.deliverySlot.findUnique({ where: { id } });
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "ডেলিভারি স্লট পাওয়া যায়নি");
	}
	await prisma.deliverySlot.delete({ where: { id } });
	return null;
};

const addBlackoutDate = async (payload: {
	date: string;
	reasonBn?: string | null;
	reasonEn?: string | null;
}) => {
	return prisma.deliveryBlackoutDate.upsert({
		where: { date: payload.date },
		create: {
			date: payload.date,
			reasonBn: payload.reasonBn ?? null,
			reasonEn: payload.reasonEn ?? null,
		},
		update: {
			reasonBn: payload.reasonBn ?? null,
			reasonEn: payload.reasonEn ?? null,
		},
	});
};

const deleteBlackoutDate = async (id: string) => {
	const existing = await prisma.deliveryBlackoutDate.findUnique({
		where: { id },
	});
	if (!existing) {
		throw new AppError(httpStatus.NOT_FOUND, "ব্ল্যাকআউট তারিখ পাওয়া যায়নি");
	}
	await prisma.deliveryBlackoutDate.delete({ where: { id } });
	return null;
};

export const DeliverySlotServices = {
	getSlotSettings,
	updateSlotSettings,
	getPublicAvailableSlots,
	getAdminSlotsOverview,
	createSlot,
	updateSlot,
	deleteSlot,
	addBlackoutDate,
	deleteBlackoutDate,
};
