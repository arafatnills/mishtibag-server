import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../app/lib/prisma";

interface LocationDataFile {
	districts: Array<{
		id: number;
		nameEn: string;
		nameBn: string;
		divisionEn: string;
		divisionBn: string;
	}>;
	thanas: Array<{
		id: number;
		districtId: number;
		nameEn: string;
		nameBn: string;
	}>;
}

async function ensureDeliveryZone(params: {
	name: string;
	nameEn: string;
	charge: number;
	isDefault: boolean;
	sortOrder: number;
}) {
	const existing = await prisma.deliveryZone.findFirst({
		where: params.isDefault ? { isDefault: true } : { nameEn: params.nameEn },
	});
	if (existing) {
		return existing;
	}
	return prisma.deliveryZone.create({
		data: {
			name: params.name,
			nameEn: params.nameEn,
			charge: params.charge,
			isDefault: params.isDefault,
			isActive: true,
			sortOrder: params.sortOrder,
		},
	});
}

async function seedLocationsAndDelivery() {
	const dataPath = path.join(process.cwd(), "prisma/data/bd-locations.json");
	const locations = JSON.parse(
		fs.readFileSync(dataPath, "utf8"),
	) as LocationDataFile;

	const [rajshahiZone, dhakaZone, outsideZone] = await Promise.all([
		ensureDeliveryZone({
			name: "রাজশাহী জেলা (হোম ডেলিভারি)",
			nameEn: "Inside Rajshahi (Home District)",
			charge: 60,
			isDefault: false,
			sortOrder: 1,
		}),
		ensureDeliveryZone({
			name: "ঢাকা জেলা",
			nameEn: "Inside Dhaka",
			charge: 80,
			isDefault: false,
			sortOrder: 2,
		}),
		ensureDeliveryZone({
			name: "সারা বাংলাদেশ (অন্যান্য জেলা)",
			nameEn: "Rest of Bangladesh",
			charge: 130,
			isDefault: true,
			sortOrder: 3,
		}),
	]);

	// Seed all 64 Bangladesh districts idempotently in one batch
	await prisma.district.createMany({
		data: locations.districts.map((d) => {
			let deliveryZoneId = outsideZone.id;
			if (d.nameEn === "Rajshahi") {
				deliveryZoneId = rajshahiZone.id;
			} else if (d.nameEn === "Dhaka") {
				deliveryZoneId = dhakaZone.id;
			}
			return {
				id: d.id,
				nameEn: d.nameEn,
				nameBn: d.nameBn,
				divisionEn: d.divisionEn,
				divisionBn: d.divisionBn,
				deliveryZoneId,
			};
		}),
		skipDuplicates: true,
	});

	// Seed all 495 Thanas / Upazilas idempotently
	await prisma.thana.createMany({
		data: locations.thanas.map((t) => ({
			id: t.id,
			districtId: t.districtId,
			nameEn: t.nameEn,
			nameBn: t.nameBn,
		})),
		skipDuplicates: true,
	});

	// Seed default delivery time slots only when empty
	const existingSlots = await prisma.deliverySlot.count();
	if (existingSlots === 0) {
		await prisma.deliverySlot.createMany({
			data: [
				{
					nameBn: "সকাল ৯টা – দুপুর ১টা",
					nameEn: "Morning (9 AM – 1 PM)",
					startTime: "09:00",
					endTime: "13:00",
					maxCapacity: 50,
					sortOrder: 1,
					isActive: true,
				},
				{
					nameBn: "বিকাল ৩টা – রাত ৮টা",
					nameEn: "Afternoon (3 PM – 8 PM)",
					startTime: "15:00",
					endTime: "20:00",
					maxCapacity: 50,
					sortOrder: 2,
					isActive: true,
				},
			],
		});
	}

	const summary = {
		deliveryZones: await prisma.deliveryZone.count(),
		districts: await prisma.district.count(),
		thanas: await prisma.thana.count(),
		deliverySlots: await prisma.deliverySlot.count(),
	};
	console.log("Delivery locations & slots seeded:", summary);
}

seedLocationsAndDelivery()
	.catch((err) => {
		console.error("Location seed failed:", err);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
