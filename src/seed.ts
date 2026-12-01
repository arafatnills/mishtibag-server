import fs from "fs";
import path from "path";
import { DiscountType, UnitType } from "./generated/prisma/enums";
import { prisma } from "./app/lib/prisma";
import { seedAdmin, seedSiteSetting } from "./app/utils/seed";

interface LocationDataFile {
	districts: {
		id: number;
		nameEn: string;
		nameBn: string;
		divisionEn: string;
		divisionBn: string;
	}[];
	thanas: {
		id: number;
		districtId: number;
		nameEn: string;
		nameBn: string;
	}[];
}

const seedLocationsAndDelivery = async () => {
	const dataPath = path.join(process.cwd(), "prisma/data/bd-locations.json");
	const raw = fs.readFileSync(dataPath, "utf8");
	const locations = JSON.parse(raw) as LocationDataFile;

	// 1. Seed Delivery Zones
	let rajshahiZone = await prisma.deliveryZone.findFirst({
		where: { nameEn: "Inside Rajshahi (Home District)" },
	});
	if (!rajshahiZone) {
		rajshahiZone = await prisma.deliveryZone.create({
			data: {
				name: "রাজশাহী জেলা (হোম ডেলিভারি)",
				nameEn: "Inside Rajshahi (Home District)",
				charge: 60,
				isDefault: false,
				sortOrder: 1,
			},
		});
	}

	let dhakaZone = await prisma.deliveryZone.findFirst({
		where: { nameEn: "Inside Dhaka" },
	});
	if (!dhakaZone) {
		dhakaZone = await prisma.deliveryZone.create({
			data: {
				name: "ঢাকা জেলা",
				nameEn: "Inside Dhaka",
				charge: 80,
				isDefault: false,
				sortOrder: 2,
			},
		});
	}

	let outsideZone = await prisma.deliveryZone.findFirst({
		where: { isDefault: true },
	});
	if (!outsideZone) {
		outsideZone = await prisma.deliveryZone.create({
			data: {
				name: "সারা বাংলাদেশ (অন্যান্য জেলা)",
				nameEn: "Rest of Bangladesh",
				charge: 130,
				isDefault: true,
				sortOrder: 3,
			},
		});
	}

	// 2. Seed all 64 Districts
	for (const d of locations.districts) {
		let deliveryZoneId = outsideZone.id;
		if (d.nameEn === "Rajshahi") {
			deliveryZoneId = rajshahiZone.id;
		} else if (d.nameEn === "Dhaka") {
			deliveryZoneId = dhakaZone.id;
		}

		await prisma.district.upsert({
			where: { id: d.id },
			update: {
				nameEn: d.nameEn,
				nameBn: d.nameBn,
				divisionEn: d.divisionEn,
				divisionBn: d.divisionBn,
			},
			create: {
				id: d.id,
				nameEn: d.nameEn,
				nameBn: d.nameBn,
				divisionEn: d.divisionEn,
				divisionBn: d.divisionBn,
				deliveryZoneId,
			},
		});
	}

	// 3. Seed all 495 Thanas / Upazilas
	await prisma.thana.createMany({
		data: locations.thanas.map((t) => ({
			id: t.id,
			districtId: t.districtId,
			nameEn: t.nameEn,
			nameBn: t.nameBn,
		})),
		skipDuplicates: true,
	});

	console.log(
		`Locations seeded: ${locations.districts.length} districts, ${locations.thanas.length} thanas`,
	);
};

const seedCatalog = async () => {
	// Categories
	const mangoCategory = await prisma.category.upsert({
		where: { slug: "mango" },
		update: {},
		create: {
			nameBn: "আম",
			nameEn: "Mango",
			slug: "mango",
			description: "রাজশাহী ও চাঁপাইনবাবগঞ্জের বাগান থেকে সরাসরি সংগ্রহকৃত ফরমালিনমুক্ত আম।",
			imageUrl: "/images/categories/mango.jpg",
			sortOrder: 1,
		},
	});

	const gurCategory = await prisma.category.upsert({
		where: { slug: "khejur-gur" },
		update: {},
		create: {
			nameBn: "খেজুরের গুড়",
			nameEn: "Khejur Gur",
			slug: "khejur-gur",
			description: "খাঁটি খেজুরের রস থেকে তৈরি চিনি ও কেমিক্যালমুক্ত পাটালি ও ঝোলা গুড়।",
			imageUrl: "/images/categories/khejur-gur.jpg",
			sortOrder: 2,
		},
	});

	const honeyCategory = await prisma.category.upsert({
		where: { slug: "modhu" },
		update: {},
		create: {
			nameBn: "মধু",
			nameEn: "Modhu / Honey",
			slug: "modhu",
			description: "সুন্দরবন ও প্রাকৃতিক ফুলের চাক থেকে সংগ্রহকৃত ১০০% খাঁটি ও কাঁচা মধু।",
			imageUrl: "/images/categories/honey.jpg",
			sortOrder: 3,
		},
	});

	// Sample Products
	const existingProducts = await prisma.product.count();
	if (existingProducts === 0) {
		// 1. Himsagar Mango
		await prisma.product.create({
			data: {
				nameBn: "রাজশাহীর হিমসাগর আম",
				nameEn: "Rajshahi Himsagar Mango",
				slug: "rajshahi-himsagar-mango",
				shortDescription: "আঁশবিহীন, মিষ্টি ও সুগন্ধি রাজশাহীর বিখ্যাত হিমসাগর আম।",
				description:
					"রাজশাহী ও চাঁপাইনবাবগঞ্জের নিজস্ব বাগান থেকে গাছপাকা অবস্থায় সংগ্রহ করা ১০০% ফরমালিন ও কার্বাইডমুক্ত হিমসাগর আম। প্রতিটি আম বাছাই করে নিরাপদ ক্যারেটে প্যাকেজিং করা হয়।",
				origin: "রাজশাহী / চাঁপাইনবাবগঞ্জ",
				unitType: UnitType.KG,
				unitValue: 1,
				basePrice: 160,
				salePrice: 145,
				effectivePrice: 680,
				stock: 300,
				isFeatured: true,
				sortOrder: 1,
				categoryId: mangoCategory.id,
				images: {
					create: [{ url: "/images/products/himsagar.jpg", sortOrder: 0 }],
				},
				variants: {
					create: [
						{
							nameBn: "৫ কেজি",
							nameEn: "5 kg",
							price: 725,
							salePrice: 680,
							stock: 120,
							sortOrder: 0,
						},
						{
							nameBn: "১০ কেজি",
							nameEn: "10 kg",
							price: 1400,
							salePrice: 1300,
							stock: 100,
							sortOrder: 1,
						},
						{
							nameBn: "২০ কেজি (ক্যারেট)",
							nameEn: "20 kg",
							price: 2700,
							salePrice: 2500,
							stock: 80,
							sortOrder: 2,
						},
					],
				},
			},
		});

		// 2. Langra Mango
		await prisma.product.create({
			data: {
				nameBn: "চাঁপাইনবাবগঞ্জের ল্যাংড়া আম",
				nameEn: "Chapai Langra Mango",
				slug: "chapai-langra-mango",
				shortDescription: "পাতলা খোসা, ছোট আঁটি ও অনন্য ঘ্রাণের আসল ল্যাংড়া আম।",
				description:
					"চাঁপাইনবাবগঞ্জের বাগান থেকে সরাসরি সংগ্রহকৃত ল্যাংড়া আম। পাকা অবস্থায়ও হালকা সবুজ থাকে এবং ভেতরে থাকে রসালো মিষ্টি শাঁস।",
				origin: "চাঁপাইনবাবগঞ্জ",
				unitType: UnitType.KG,
				unitValue: 1,
				basePrice: 150,
				salePrice: 135,
				effectivePrice: 650,
				stock: 220,
				isFeatured: true,
				sortOrder: 2,
				categoryId: mangoCategory.id,
				images: {
					create: [{ url: "/images/products/langra.jpg", sortOrder: 0 }],
				},
				variants: {
					create: [
						{
							nameBn: "৫ কেজি",
							nameEn: "5 kg",
							price: 690,
							salePrice: 650,
							stock: 120,
							sortOrder: 0,
						},
						{
							nameBn: "১০ কেজি",
							nameEn: "10 kg",
							price: 1350,
							salePrice: 1250,
							stock: 100,
							sortOrder: 1,
						},
					],
				},
			},
		});

		// 3. Amrapali Mango
		await prisma.product.create({
			data: {
				nameBn: "আম্রপালি আম",
				nameEn: "Amrapali Mango",
				slug: "amrapali-mango",
				shortDescription: "গাঢ় কমলা রঙের শাঁস ও প্রচণ্ড মিষ্টি আম্রপালি আম।",
				description:
					"সারা মৌসুমের শেষের দিকে আসা সবচেয়ে মিষ্টি আমগুলোর একটি হলো আম্রপালি। বাচ্চা থেকে বড় সবার প্রিয়।",
				origin: "নওগাঁ / রাজশাহী",
				unitType: UnitType.KG,
				unitValue: 1,
				basePrice: 155,
				effectivePrice: 700,
				stock: 150,
				isFeatured: false,
				sortOrder: 3,
				categoryId: mangoCategory.id,
				images: {
					create: [{ url: "/images/products/amrapali.jpg", sortOrder: 0 }],
				},
				variants: {
					create: [
						{
							nameBn: "৫ কেজি",
							nameEn: "5 kg",
							price: 700,
							stock: 90,
							sortOrder: 0,
						},
						{
							nameBn: "১০ কেজি",
							nameEn: "10 kg",
							price: 1350,
							stock: 60,
							sortOrder: 1,
						},
					],
				},
			},
		});

		// 4. Khejur Patali Gur (REQUIRED 399 BDT/kg + Buy 5 Get 1 Free Offer)
		const pataliGur = await prisma.product.create({
			data: {
				nameBn: "খাঁটি খেজুরের পাটালি গুড়",
				nameEn: "Pure Khejur Patali Gur",
				slug: "pure-khejur-patali-gur",
				shortDescription:
					"৩৯৯ টাকা/কেজি — ৫ কেজি একসাথে নিলে ১ কেজি পাটালি গুড় সম্পূর্ণ ফ্রি!",
				description:
					"যশোর ও রাজশাহীর ঐতিহ্যবাহী গাছিদের হাতের তৈরি ১০০% খাঁটি খেজুরের পাটালি গুড়। কোনো চিনি, হাইড্রোজ বা কৃত্রিম রং মেশানো হয় না। পিঠা-পায়েস ও প্রতিদিনের খাবারের জন্য সেরা।",
				origin: "যশোর / রাজশাহী",
				unitType: UnitType.KG,
				unitValue: 1,
				basePrice: 399,
				effectivePrice: 399,
				stock: 500,
				isFeatured: true,
				sortOrder: 1,
				categoryId: gurCategory.id,
				images: {
					create: [{ url: "/images/products/patali-gur.jpg", sortOrder: 0 }],
				},
			},
		});

		await prisma.offer.create({
			data: {
				title: "৫ কেজি পাটালি গুড় নিলে ১ কেজি ফ্রি!",
				titleEn: "Buy 5 kg Patali Gur, Get 1 kg Free",
				description:
					"পাটালি গুড় প্রতি কেজি মাত্র ৩৯৯ টাকা। ৫ কেজি একসাথে অর্ডার করলেই সাথে পাচ্ছেন ১ কেজি পাটালি গুড় সম্পূর্ণ ফ্রি (মোট ৬ কেজি)!",
				buyQuantity: 5,
				freeQuantity: 1,
				isActive: true,
				productId: pataliGur.id,
			},
		});

		// 5. Khejur Liquid Gur (Jhola Gur)
		await prisma.product.create({
			data: {
				nameBn: "খেজুরের নলেন ঝোলা গুড়",
				nameEn: "Khejur Nolen Liquid Gur",
				slug: "khejur-nolen-liquid-gur",
				shortDescription: "নলেন গুড়ের আসল ঘ্রাণ, ভাপা ও চিতই পিঠার জন্য সেরা।",
				description:
					"তাজা খেজুরের রস জ্বাল দিয়ে তৈরি ঘন ও সুগন্ধি নলেন ঝোলা গুড়। ফুড-গ্রেড জারে স্বাস্থ্যসম্মতভাবে প্যাকেজিং করা।",
				origin: "যশোর",
				unitType: UnitType.KG,
				unitValue: 1,
				basePrice: 420,
				salePrice: 390,
				effectivePrice: 390,
				stock: 180,
				isFeatured: true,
				sortOrder: 2,
				categoryId: gurCategory.id,
				images: {
					create: [{ url: "/images/products/liquid-gur.jpg", sortOrder: 0 }],
				},
				variants: {
					create: [
						{
							nameBn: "১ কেজি জার",
							nameEn: "1 kg Jar",
							price: 420,
							salePrice: 390,
							stock: 100,
							sortOrder: 0,
						},
						{
							nameBn: "২ কেজি জার",
							nameEn: "2 kg Jar",
							price: 820,
							salePrice: 760,
							stock: 80,
							sortOrder: 1,
						},
					],
				},
			},
		});

		// 6. Sundarban Khalisha Honey
		await prisma.product.create({
			data: {
				nameBn: "সুন্দরবনের খলিশা ফুলের খাঁটি মধু",
				nameEn: "Sundarban Khalisha Raw Honey",
				slug: "sundarban-khalisha-honey",
				shortDescription: "সুন্দরবনের মৌয়ালদের সংগ্রহকৃত ১০০% প্রাকৃতিক ও র’ মধু।",
				description:
					"সুন্দরবনের খলিশা ফুলের প্রাকৃতিক চাক থেকে সংগ্রহকৃত কাঁচা (Raw) মধু। কোনো প্রকার প্রসেসিং বা হিট ট্রিটমেন্ট ছাড়া বোতলজাত করা হয়েছে।",
				origin: "সুন্দরবন, সাতক্ষীরা",
				unitType: UnitType.GRAM,
				unitValue: 500,
				basePrice: 650,
				effectivePrice: 650,
				stock: 160,
				isFeatured: true,
				sortOrder: 1,
				categoryId: honeyCategory.id,
				images: {
					create: [
						{ url: "/images/products/sundarban-honey.jpg", sortOrder: 0 },
					],
				},
				variants: {
					create: [
						{
							nameBn: "৫০০ গ্রাম",
							nameEn: "500g",
							price: 650,
							stock: 90,
							sortOrder: 0,
						},
						{
							nameBn: "১ কেজি",
							nameEn: "1 kg",
							price: 1250,
							salePrice: 1190,
							stock: 70,
							sortOrder: 1,
						},
					],
				},
			},
		});

		// 7. Mustard Flower Honey
		await prisma.product.create({
			data: {
				nameBn: "সরিষা ফুলের খাঁটি মধু",
				nameEn: "Mustard Flower Natural Honey",
				slug: "mustard-flower-honey",
				shortDescription: "সিরাজগঞ্জ ও চলনবিলের সরিষা ক্ষেত থেকে সংগৃহীত খাঁটি মধু।",
				description:
					"শীতকালে সরিষা ফুলের মৌসুমে সংগ্রহকৃত প্রাকৃতিক মধু। ঠাণ্ডা অবস্থায় জমে ক্রিমের মতো হয়ে যাওয়া আসল সরিষা মধুর বৈশিষ্ট্য।",
				origin: "চলনবিল, সিরাজগঞ্জ",
				unitType: UnitType.GRAM,
				unitValue: 500,
				basePrice: 450,
				effectivePrice: 450,
				stock: 200,
				isFeatured: true,
				sortOrder: 2,
				categoryId: honeyCategory.id,
				images: {
					create: [{ url: "/images/products/mustard-honey.jpg", sortOrder: 0 }],
				},
				variants: {
					create: [
						{
							nameBn: "৫০০ গ্রাম",
							nameEn: "500g",
							price: 450,
							stock: 120,
							sortOrder: 0,
						},
						{
							nameBn: "১ কেজি",
							nameEn: "1 kg",
							price: 850,
							salePrice: 790,
							stock: 80,
							sortOrder: 1,
						},
					],
				},
			},
		});
	}

	// Sample Coupon
	await prisma.coupon.upsert({
		where: { code: "MISHTI10" },
		update: {},
		create: {
			code: "MISHTI10",
			description: "প্রথম অর্ডারে ১০% ছাড় (সর্বোচ্চ ৩০০ টাকা)",
			discountType: DiscountType.PERCENTAGE,
			discountValue: 10,
			minOrderAmount: 500,
			maxDiscountAmount: 300,
			isActive: true,
		},
	});

	// Banners
	const existingBanners = await prisma.banner.count();
	if (existingBanners === 0) {
		await prisma.banner.createMany({
			data: [
				{
					title: "পাটালি গুড় মাত্র ৩৯৯ টাকা/কেজি!",
					subtitle: "৫ কেজি একসাথে অর্ডার করলেই ১ কেজি পাটালি গুড় সম্পূর্ণ ফ্রি",
					imageUrl: "/images/banners/banner-gur.jpg",
					link: "/products/pure-khejur-patali-gur",
					buttonText: "অফারটি নিন",
					sortOrder: 1,
					isActive: true,
				},
				{
					title: "রাজশাহীর বাগান থেকে সরাসরি তাজা আম",
					subtitle: "১০০% ফরমালিন ও কেমিক্যালমুক্ত হিমসাগর, ল্যাংড়া ও আম্রপালি",
					imageUrl: "/images/banners/banner-mango.jpg",
					link: "/categories/mango",
					buttonText: "আম দেখুন",
					sortOrder: 2,
					isActive: true,
				},
				{
					title: "সুন্দরবনের খাঁটি ও প্রাকৃতিক মধু",
					subtitle: "ল্যাব-টেস্টেড র’ মধু — কোনো কৃত্রিম চিনি বা প্রসেসিং নয়",
					imageUrl: "/images/banners/banner-honey.jpg",
					link: "/categories/modhu",
					buttonText: "মধু কিনুন",
					sortOrder: 3,
					isActive: true,
				},
			],
		});
	}

	// Testimonials
	const existingTestimonials = await prisma.testimonial.count();
	if (existingTestimonials === 0) {
		await prisma.testimonial.createMany({
			data: [
				{
					name: "তানভীর আহমেদ",
					location: "ধানমন্ডি, ঢাকা",
					content:
						"পাটালি গুড়ের ঘ্রাণ আর স্বাদ একদম গ্রামের বাড়ির মতো! ৫ কেজি নিয়েছিলাম, সাথে ১ কেজি ফ্রি পেয়েছি এবং প্যাকেজিং ছিল দারুণ।",
					rating: 5,
					sortOrder: 1,
				},
				{
					name: "সাদিয়া ইসলাম",
					location: "উত্তরা, ঢাকা",
					content:
						"হিমসাগর আমগুলো একদম ফ্রেশ ও গাছপাকা ছিল। কোনো দাগ বা নষ্ট আম পাইনি। মিষ্টিব্যাগের সার্ভিস খুব ভালো লেগেছে।",
					rating: 5,
					sortOrder: 2,
				},
				{
					name: "মাহমুদুল হাসান",
					location: "চট্টগ্রাম",
					content:
						"সুন্দরবনের খলিশা মধু নিয়মিত নিচ্ছি। আসল মধুর ঘ্রাণ ও মান নিয়ে কোনো সন্দেহ নেই।",
					rating: 5,
					sortOrder: 3,
				},
			],
		});
	}

	console.log("Catalog, offers, coupons, banners, and testimonials seeded.");
};

const runSeed = async () => {
	try {
		await prisma.$connect();
		await seedAdmin();
		await seedSiteSetting();
		await seedLocationsAndDelivery();
		await seedCatalog();
		console.log("Database seed completed successfully!");
	} catch (error) {
		console.error("Seed failed:", error);
		process.exitCode = 1;
	} finally {
		await prisma.$disconnect();
	}
};

runSeed();
