import "dotenv/config";
import { prisma } from "../app/lib/prisma";
import {
	AvailabilityStatus,
	FlashDiscountType,
	UnitType,
} from "../generated/prisma/enums";

export interface CatalogCategorySeed {
	slug: string;
	nameBn: string;
	nameEn: string;
	description: string;
	imageUrl: string;
	sortOrder: number;
}

export interface CatalogVariantSeed {
	sku: string;
	nameBn: string;
	nameEn: string;
	price: number;
	salePrice: number | null;
	stock: number;
	lowStockThreshold: number;
	sortOrder: number;
}

export interface CatalogPriceTierSeed {
	variantSku: string;
	minQty: number;
	unitPrice: number;
	labelBn: string;
	labelEn: string;
}

export interface CatalogProductSeed {
	slug: string;
	categorySlug: string;
	nameBn: string;
	nameEn: string;
	shortDescription: string;
	description: string;
	origin: string;
	unitType: UnitType;
	unitValue: number;
	availabilityStatus: AvailabilityStatus;
	expectedDeliveryFrom?: Date | null;
	expectedDeliveryTo?: Date | null;
	preOrderLimit?: number | null;
	preOrderRemaining?: number | null;
	preOrderNote?: string | null;
	preOrderNoteEn?: string | null;
	seasonEndsAt?: Date | null;
	isFeatured: boolean;
	sortOrder: number;
	lowStockThreshold: number;
	metaTitle: string;
	metaDescription: string;
	imageUrl: string;
	imageAlt: string;
	needsRealPhoto: boolean;
	variants: CatalogVariantSeed[];
	priceTiers?: CatalogPriceTierSeed[];
}

export interface CatalogBundleSeed {
	slug: string;
	nameBn: string;
	nameEn: string;
	descriptionBn: string;
	descriptionEn: string;
	imageUrl: string;
	needsRealPhoto: boolean;
	bundlePrice: number;
	isActive: boolean;
	isFeatured: boolean;
	sortOrder: number;
	startsAt: Date | null;
	endsAt: Date | null;
	items: Array<{
		productSlug: string;
		variantSku: string;
		quantity: number;
	}>;
}

export interface CatalogFlashSaleSeed {
	titleBn: string;
	titleEn: string;
	badgeTextBn: string;
	badgeTextEn: string;
	productSlug?: string;
	variantSku?: string;
	bundleSlug?: string;
	discountType: FlashDiscountType;
	discountValue: number;
	maxQuantity: number | null;
	soldQuantity: number;
	startsAt: Date;
	endsAt: Date;
	isActive: boolean;
	sortOrder: number;
}

export interface CatalogOfferSeed {
	title: string;
	titleEn: string;
	description: string;
	productSlug: string;
	variantSku: string | null;
	buyQuantity: number;
	freeQuantity: number;
	isActive: boolean;
}

function addHours(base: Date, hours: number): Date {
	return new Date(base.getTime() + hours * 60 * 60 * 1000);
}

function addDays(base: Date, days: number): Date {
	return addHours(base, days * 24);
}

function dhakaDate(year: number, month1To12: number, day: number): Date {
	const mm = String(month1To12).padStart(2, "0");
	const dd = String(day).padStart(2, "0");
	return new Date(`${year}-${mm}-${dd}T00:00:00+06:00`);
}

export function buildRealCatalogDataset(now = new Date()) {
	// Next upcoming Bangladeshi mango season (May–August) relative to Dhaka year
	const dhakaYear = Number(
		new Intl.DateTimeFormat("en-CA", {
			timeZone: "Asia/Dhaka",
			year: "numeric",
		}).format(now),
	);
	const dhakaMonth = Number(
		new Intl.DateTimeFormat("en-CA", {
			timeZone: "Asia/Dhaka",
			month: "numeric",
		}).format(now),
	);
	const upcomingMangoYear = dhakaMonth >= 9 ? dhakaYear + 1 : dhakaYear;
	const endedMangoSeason = dhakaDate(
		dhakaMonth >= 9 ? dhakaYear : dhakaYear - 1,
		8,
		20,
	);
	const upcomingGopalbhogFrom = dhakaDate(upcomingMangoYear, 5, 15);
	const upcomingGopalbhogTo = dhakaDate(upcomingMangoYear, 6, 15);
	const upcomingGopalbhogSeasonEnd = dhakaDate(upcomingMangoYear, 6, 20);
	const upcomingHimsagarFrom = dhakaDate(upcomingMangoYear, 5, 25);
	const upcomingHimsagarTo = dhakaDate(upcomingMangoYear, 7, 5);

	const categories: CatalogCategorySeed[] = [
		{
			slug: "khejur-gur",
			nameBn: "গুড়",
			nameEn: "Gur",
			description:
				"যশোর, নাটোর ও রাজশাহীর খেজুর ও আখের গুড় — পাটালি, ঝোলা, নলেন দানা ও গুঁড়া গুড়।",
			imageUrl: "/images/categories/khejur-gur.jpg",
			sortOrder: 1,
		},
		{
			slug: "modhu",
			nameBn: "মধু",
			nameEn: "Honey",
			description: "সুন্দরবনের খলিশা, সরিষা ফুল, লিচু ফুল ও কালোজিরা ফুলের প্রাকৃতিক মধু।",
			imageUrl: "/images/categories/honey.jpg",
			sortOrder: 2,
		},
		{
			slug: "mango",
			nameBn: "আম",
			nameEn: "Mango",
			description:
				"রাজশাহী, চাঁপাইনবাবগঞ্জ ও নওগাঁর বাগান থেকে মৌসুমি (মে–আগস্ট) হিমসাগর, গোপালভোগ, ল্যাংড়া ও আম্রপালি আম।",
			imageUrl: "/images/categories/mango.jpg",
			sortOrder: 3,
		},
		{
			slug: "combo-gift-packs",
			nameBn: "কম্বো ও গিফট প্যাক",
			nameEn: "Combo & Gift Packs",
			description:
				"পরিবার ও প্রিয়জনদের জন্য সাশ্রয়ী শীতের গুড় ও মধুর কম্বো এবং গিফট প্যাক।",
			imageUrl: "/logo.png",
			sortOrder: 4,
		},
	];

	const products: CatalogProductSeed[] = [
		// ── GUR CATEGORY (Winter active in December) ──
		{
			slug: "pure-khejur-patali-gur",
			categorySlug: "khejur-gur",
			nameBn: "যশোরের খাঁটি খেজুরের পাটালি গুড়",
			nameEn: "Jashore Pure Khejur Patali Gur",
			shortDescription:
				"শীতের নতুন খেজুর রসের সুগন্ধি পাটালি গুড় — পিঠা, পায়েস ও দৈনন্দিন ব্যবহারের জন্য।",
			description:
				"যশোর ও রাজশাহীর অভিজ্ঞ গাছিদের সংগৃহীত তাজা খেজুর রস মাটির হাঁড়িতে জ্বাল দিয়ে এই পাটালি গুড় তৈরি করা হয়। চিনি বা হাইড্রোজ ছাড়া তৈরি বলে গুড়ে প্রাকৃতিক বাদামি রঙ ও আসল খেজুরের ঘ্রাণ থাকে। ফুড-গ্রেড বক্সে বায়ুরোধী অবস্থায় ঠান্ডা ও শুষ্ক জায়গায় রাখলে কয়েক মাস ভালো থাকে।",
			origin: "যশোর ও রাজশাহী",
			unitType: UnitType.KG,
			unitValue: 1,
			availabilityStatus: AvailabilityStatus.AVAILABLE,
			isFeatured: true,
			sortOrder: 1,
			lowStockThreshold: 20,
			metaTitle: "যশোরের খাঁটি খেজুরের পাটালি গুড় | মিষ্টিবাগ",
			metaDescription:
				"যশোরের গাছিদের তৈরি তাজা খেজুরের পাটালি গুড় কিনুন ৫০০ গ্রাম থেকে ৫ কেজি প্যাকে।",
			imageUrl: "/images/products/patali-gur.jpg",
			imageAlt: "যশোরের খাঁটি খেজুরের পাটালি গুড়",
			needsRealPhoto: false,
			variants: [
				{
					sku: "MB-KPG-500G",
					nameBn: "৫০০ গ্রাম",
					nameEn: "500 g",
					price: 220,
					salePrice: null,
					stock: 140,
					lowStockThreshold: 15,
					sortOrder: 0,
				},
				{
					sku: "MB-KPG-1KG",
					nameBn: "১ কেজি",
					nameEn: "1 kg",
					price: 420,
					salePrice: 399,
					stock: 220,
					lowStockThreshold: 25,
					sortOrder: 1,
				},
				{
					sku: "MB-KPG-2KG",
					nameBn: "২ কেজি",
					nameEn: "2 kg",
					price: 820,
					salePrice: 780,
					stock: 110,
					lowStockThreshold: 15,
					sortOrder: 2,
				},
				{
					sku: "MB-KPG-5KG",
					nameBn: "৫ কেজি পারিবারিক প্যাক",
					nameEn: "5 kg Family Pack",
					price: 1995,
					salePrice: 1890,
					stock: 60,
					lowStockThreshold: 10,
					sortOrder: 3,
				},
			],
			priceTiers: [
				{
					variantSku: "MB-KPG-1KG",
					minQty: 10,
					unitPrice: 379,
					labelBn: "১০+ কেজি পাইকারি মূল্যে ৳৩৭৯",
					labelEn: "10+ kg Bulk Rate ৳379",
				},
				{
					variantSku: "MB-KPG-1KG",
					minQty: 20,
					unitPrice: 359,
					labelBn: "২০+ কেজি পাইকারি মূল্যে ৳৩৫৯",
					labelEn: "20+ kg Wholesale Rate ৳359",
				},
			],
		},
		{
			slug: "khejur-nolen-liquid-gur",
			categorySlug: "khejur-gur",
			nameBn: "খেজুরের নলেন ঝোলা গুড়",
			nameEn: "Khejur Nolen Jhola (Liquid) Gur",
			shortDescription:
				"ভাপা ও চিতই পিঠা, পায়েস এবং রুটির সাথে খাওয়ার জন্য ঘন নলেন ঝোলা গুড়।",
			description:
				"ভোরবেলার প্রথম সংগ্রহ করা নলেন খেজুর রস কম আঁচে জ্বাল দিয়ে তৈরি ঘন ও সোনালি-বাদামি ঝোলা গুড়। লিকেজ প্রতিরোধী ফুড-গ্রেড জারে সিল করে পাঠানো হয়। ব্যবহারের পর ঢাকনা ভালোভাবে আটকে ফ্রিজে রাখলে দীর্ঘদিন সতেজ ঘ্রাণ বজায় থাকে।",
			origin: "খাজুরা, যশোর",
			unitType: UnitType.KG,
			unitValue: 1,
			availabilityStatus: AvailabilityStatus.AVAILABLE,
			isFeatured: true,
			sortOrder: 2,
			lowStockThreshold: 15,
			metaTitle: "খেজুরের নলেন ঝোলা গুড় | মিষ্টিবাগ",
			metaDescription:
				"যশোরের তাজা নলেন ঝোলা গুড় ১ কেজি ও ২ কেজি ফুড-গ্রেড জারে অর্ডার করুন।",
			imageUrl: "/images/products/liquid-gur.jpg",
			imageAlt: "খেজুরের নলেন ঝোলা গুড়",
			needsRealPhoto: false,
			variants: [
				{
					sku: "MB-KLG-1KG",
					nameBn: "১ কেজি জার",
					nameEn: "1 kg Jar",
					price: 430,
					salePrice: 395,
					stock: 150,
					lowStockThreshold: 20,
					sortOrder: 0,
				},
				{
					sku: "MB-KLG-2KG",
					nameBn: "২ কেজি জার",
					nameEn: "2 kg Jar",
					price: 840,
					salePrice: 770,
					stock: 85,
					lowStockThreshold: 12,
					sortOrder: 1,
				},
			],
			priceTiers: [
				{
					variantSku: "MB-KLG-1KG",
					minQty: 10,
					unitPrice: 375,
					labelBn: "১০+ জার পাইকারি ৳৩৭৫",
					labelEn: "10+ jars Bulk Rate ৳375",
				},
				{
					variantSku: "MB-KLG-1KG",
					minQty: 20,
					unitPrice: 355,
					labelBn: "২০+ জার পাইকারি ৳৩৫৫",
					labelEn: "20+ jars Wholesale Rate ৳355",
				},
			],
		},
		{
			slug: "khejur-nolen-dana-cubes",
			categorySlug: "khejur-gur",
			nameBn: "খেজুরের নলেন দানা ও কিউব গুড়",
			nameEn: "Khejur Nolen Dana & Cube Gur",
			shortDescription:
				"চা, কফি ও পিঠার জন্য সহজে ব্যবহারযোগ্য নলেন খেজুরের ছোট কিউব ও দানা গুড়।",
			description:
				"তাজা নলেন গুড় হালকা শুকিয়ে ছোট কিউব ও দানাদার আকারে তৈরি করা হয়েছে, যাতে চামচ বা হাত দিয়ে ভাঙা ছাড়াই সরাসরি দুধ-চা বা মিষ্টান্নে ব্যবহার করা যায়। পরবর্তী তাজা ব্যাচ প্রি-অর্ডারে বুকিং চলছে এবং নির্দিষ্ট ডেলিভারি উইন্ডোতে পাঠানো হবে।",
			origin: "নাটোর ও যশোর",
			unitType: UnitType.KG,
			unitValue: 1,
			availabilityStatus: AvailabilityStatus.PRE_ORDER,
			expectedDeliveryFrom: addDays(now, 4),
			expectedDeliveryTo: addDays(now, 9),
			preOrderLimit: 120,
			preOrderRemaining: 120,
			preOrderNote: "নতুন শীতকালীন ব্যাচ আগামী ৪–৯ দিনের মধ্যে ডেলিভারি শুরু হবে",
			preOrderNoteEn:
				"Fresh winter batch ships within 4–9 days from order date",
			isFeatured: true,
			sortOrder: 3,
			lowStockThreshold: 15,
			metaTitle: "খেজুরের নলেন দানা ও কিউব গুড় | মিষ্টিবাগ",
			metaDescription:
				"তাজা নলেন দানা ও কিউব গুড় ৫০০ গ্রাম ও ১ কেজি প্যাক প্রি-অর্ডার করুন।",
			imageUrl: "/logo.png",
			imageAlt: "খেজুরের নলেন দানা ও কিউব গুড়",
			needsRealPhoto: true,
			variants: [
				{
					sku: "MB-KDC-500G",
					nameBn: "৫০০ গ্রাম",
					nameEn: "500 g",
					price: 250,
					salePrice: 230,
					stock: 70,
					lowStockThreshold: 10,
					sortOrder: 0,
				},
				{
					sku: "MB-KDC-1KG",
					nameBn: "১ কেজি",
					nameEn: "1 kg",
					price: 480,
					salePrice: 440,
					stock: 50,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
			],
		},
		{
			slug: "akher-dana-gur",
			categorySlug: "khejur-gur",
			nameBn: "দেশি আখের গুড় (দানা পাটালি)",
			nameEn: "Deshi Akher Gur (Sugarcane Jaggery)",
			shortDescription:
				"নাটোর ও পাবনার আখ থেকে তৈরি গাঢ় স্বাদ ও দানাদার টেক্সচারের খাঁটি আখের গুড়।",
			description:
				"দেশি আখের রস পরিষ্কার করে কাঠের চুলায় ধীরে ধীরে জ্বাল দিয়ে তৈরি ঐতিহ্যবাহী আখের গুড়। চিরায়ত গুড়ের স্বাদ, মুড়ি-খই, নাড়ু এবং শরবতের জন্য দারুণ উপযোগী। আর্দ্রতা এড়াতে এয়ারটাইট পাত্রে সংরক্ষণ করুন।",
			origin: "নাটোর ও পাবনা",
			unitType: UnitType.KG,
			unitValue: 1,
			availabilityStatus: AvailabilityStatus.AVAILABLE,
			isFeatured: true,
			sortOrder: 4,
			lowStockThreshold: 20,
			metaTitle: "দেশি আখের গুড় (দানা পাটালি) | মিষ্টিবাগ",
			metaDescription: "নাটোর ও পাবনার খাঁটি আখের গুড় ১ কেজি ও ৫ কেজি প্যাকে অর্ডার করুন।",
			imageUrl: "/logo.png",
			imageAlt: "দেশি আখের গুড়",
			needsRealPhoto: true,
			variants: [
				{
					sku: "MB-AKG-1KG",
					nameBn: "১ কেজি",
					nameEn: "1 kg",
					price: 260,
					salePrice: 240,
					stock: 160,
					lowStockThreshold: 20,
					sortOrder: 0,
				},
				{
					sku: "MB-AKG-5KG",
					nameBn: "৫ কেজি",
					nameEn: "5 kg",
					price: 1250,
					salePrice: 1150,
					stock: 75,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
			],
			priceTiers: [
				{
					variantSku: "MB-AKG-1KG",
					minQty: 10,
					unitPrice: 228,
					labelBn: "১০+ কেজি পাইকারি ৳২২৮",
					labelEn: "10+ kg Bulk Rate ৳228",
				},
				{
					variantSku: "MB-AKG-1KG",
					minQty: 20,
					unitPrice: 215,
					labelBn: "২০+ কেজি পাইকারি ৳২১৫",
					labelEn: "20+ kg Wholesale Rate ৳215",
				},
			],
		},
		{
			slug: "akher-gura-gur",
			categorySlug: "khejur-gur",
			nameBn: "আখের গুঁড়া গুড় (পাউডার)",
			nameEn: "Akher Gura (Powdered) Gur",
			shortDescription:
				"সাদা চিনির বদলে চা, শরবত ও ওটসে ব্যবহারের জন্য ঝরঝরে আখের গুঁড়া গুড়।",
			description:
				"আখের রস ঘন করে রোদে শুকিয়ে মিহি দানায় পরিণত করা গুঁড়া গুড়। তরল বা চায়ে দ্রুত গলে যায় এবং দৈনন্দিন রান্নায় মাপমতো ব্যবহার করা সহজ। জিপ-লক পাউচ বা কাঁচের বয়ামে রাখলে জমাট বাঁধে না।",
			origin: "চারঘাট, রাজশাহী",
			unitType: UnitType.KG,
			unitValue: 1,
			availabilityStatus: AvailabilityStatus.AVAILABLE,
			isFeatured: false,
			sortOrder: 5,
			lowStockThreshold: 15,
			metaTitle: "আখের গুঁড়া গুড় (পাউডার) | মিষ্টিবাগ",
			metaDescription:
				"দৈনন্দিন ব্যবহারের জন্য ঝরঝরে আখের গুঁড়া গুড় ৫০০ গ্রাম ও ১ কেজি প্যাক।",
			imageUrl: "/logo.png",
			imageAlt: "আখের গুঁড়া গুড়",
			needsRealPhoto: true,
			variants: [
				{
					sku: "MB-AGG-500G",
					nameBn: "৫০০ গ্রাম",
					nameEn: "500 g",
					price: 145,
					salePrice: 135,
					stock: 130,
					lowStockThreshold: 15,
					sortOrder: 0,
				},
				{
					sku: "MB-AGG-1KG",
					nameBn: "১ কেজি",
					nameEn: "1 kg",
					price: 270,
					salePrice: 250,
					stock: 120,
					lowStockThreshold: 15,
					sortOrder: 1,
				},
			],
		},

		// ── HONEY CATEGORY (Available year-round) ──
		{
			slug: "sundarban-khalisha-honey",
			categorySlug: "modhu",
			nameBn: "সুন্দরবনের খলিশা ফুলের মধু",
			nameEn: "Sundarban Khalisha Flower Honey",
			shortDescription:
				"সুন্দরবনের মৌয়ালদের চাক থেকে সংগৃহীত মিষ্টি সুগন্ধযুক্ত খলিশা ফুলের কাঁচা মধু।",
			description:
				"সুন্দরবনের ম্যানগ্রোভ বনের খলিশা ফুলের মৌসুমে স্থানীয় মৌয়ালদের সংগৃহীত কাঁচা ও আনফিল্টার্ড (হিট-ট্রিটমেন্ট ছাড়া) মধু। প্রাকৃতিকভাবেই কিছুটা পাতলা থেকে মাঝারি ঘনত্বের এবং হালকা ফুলেল ঘ্রাণযুক্ত। কাঁচের বয়ামে সাধারণ কক্ষ তাপমাত্রায় সংরক্ষণ করা ভালো।",
			origin: "সুন্দরবন, সাতক্ষীরা",
			unitType: UnitType.GRAM,
			unitValue: 500,
			availabilityStatus: AvailabilityStatus.AVAILABLE,
			isFeatured: true,
			sortOrder: 1,
			lowStockThreshold: 15,
			metaTitle: "সুন্দরবনের খলিশা ফুলের মধু | মিষ্টিবাগ",
			metaDescription:
				"সুন্দরবনের খলিশা ফুলের কাঁচা মধু ২৫০ গ্রাম, ৫০০ গ্রাম ও ১ কেজি বয়ামে কিনুন।",
			imageUrl: "/images/products/sundarban-honey.jpg",
			imageAlt: "সুন্দরবনের খলিশা ফুলের মধু",
			needsRealPhoto: false,
			variants: [
				{
					sku: "MB-SKH-250G",
					nameBn: "২৫০ গ্রাম",
					nameEn: "250 g",
					price: 380,
					salePrice: 350,
					stock: 110,
					lowStockThreshold: 12,
					sortOrder: 0,
				},
				{
					sku: "MB-SKH-500G",
					nameBn: "৫০০ গ্রাম",
					nameEn: "500 g",
					price: 720,
					salePrice: 680,
					stock: 95,
					lowStockThreshold: 12,
					sortOrder: 1,
				},
				{
					sku: "MB-SKH-1KG",
					nameBn: "১ কেজি",
					nameEn: "1 kg",
					price: 1380,
					salePrice: 1290,
					stock: 65,
					lowStockThreshold: 10,
					sortOrder: 2,
				},
			],
			priceTiers: [
				{
					variantSku: "MB-SKH-500G",
					minQty: 10,
					unitPrice: 645,
					labelBn: "১০+ বয়াম পাইকারি ৳৬৪৫",
					labelEn: "10+ jars Bulk Rate ৳645",
				},
				{
					variantSku: "MB-SKH-500G",
					minQty: 20,
					unitPrice: 610,
					labelBn: "২০+ বয়াম পাইকারি ৳৬১০",
					labelEn: "20+ jars Wholesale Rate ৳610",
				},
			],
		},
		{
			slug: "mustard-flower-honey",
			categorySlug: "modhu",
			nameBn: "সরিষা ফুলের খাঁটি মধু",
			nameEn: "Mustard (Shorisha) Flower Honey",
			shortDescription:
				"চলনবিল ও সিরাজগঞ্জের সরিষা ক্ষেতের মৌবাক্স থেকে সংগৃহীত ঘন ও ক্রিমি মধু।",
			description:
				"শীতকালে সরিষা ফুল ফোটার সময় চলনবিল ও সিরাজগঞ্জ অঞ্চলের মৌচাষিদের খামার থেকে সংগৃহীত প্রাকৃতিক মধু। তাপমাত্রা কম থাকলে সরিষা মধু স্বাভাবিকভাবেই জমে সাদাটে ক্রিমের মতো হয়ে যায়, যা এর সাধারণ প্রাকৃতিক ধর্ম। রোদ ও আর্দ্রতা থেকে দূরে শুকনো জায়গায় রাখুন।",
			origin: "চলনবিল, সিরাজগঞ্জ",
			unitType: UnitType.GRAM,
			unitValue: 500,
			availabilityStatus: AvailabilityStatus.AVAILABLE,
			isFeatured: true,
			sortOrder: 2,
			lowStockThreshold: 20,
			metaTitle: "সরিষা ফুলের মধু | মিষ্টিবাগ",
			metaDescription:
				"চলনবিলের সরিষা ফুলের মধু ২৫০ গ্রাম, ৫০০ গ্রাম ও ১ কেজি প্যাকে কিনুন।",
			imageUrl: "/images/products/mustard-honey.jpg",
			imageAlt: "সরিষা ফুলের মধু",
			needsRealPhoto: false,
			variants: [
				{
					sku: "MB-MFH-250G",
					nameBn: "২৫০ গ্রাম",
					nameEn: "250 g",
					price: 260,
					salePrice: 240,
					stock: 140,
					lowStockThreshold: 15,
					sortOrder: 0,
				},
				{
					sku: "MB-MFH-500G",
					nameBn: "৫০০ গ্রাম",
					nameEn: "500 g",
					price: 490,
					salePrice: 450,
					stock: 130,
					lowStockThreshold: 15,
					sortOrder: 1,
				},
				{
					sku: "MB-MFH-1KG",
					nameBn: "১ কেজি",
					nameEn: "1 kg",
					price: 920,
					salePrice: 850,
					stock: 90,
					lowStockThreshold: 12,
					sortOrder: 2,
				},
			],
			priceTiers: [
				{
					variantSku: "MB-MFH-500G",
					minQty: 10,
					unitPrice: 425,
					labelBn: "১০+ বয়াম পাইকারি ৳৪২৫",
					labelEn: "10+ jars Bulk Rate ৳425",
				},
				{
					variantSku: "MB-MFH-500G",
					minQty: 20,
					unitPrice: 405,
					labelBn: "২০+ বয়াম পাইকারি ৳৪০৫",
					labelEn: "20+ jars Wholesale Rate ৳405",
				},
			],
		},
		{
			slug: "litchi-flower-honey",
			categorySlug: "modhu",
			nameBn: "লিচু ফুলের মধু",
			nameEn: "Litchi Flower Honey",
			shortDescription:
				"দিনাজপুর ও ঈশ্বরদীর লিচু বাগান থেকে সংগৃহীত হালকা স্বাদ ও সুগন্ধযুক্ত মধু।",
			description:
				"লিচু গাছে মুকুল ও ফুল আসার মৌসুমে দিনাজপুর ও ঈশ্বরদীর বাগান থেকে সংগৃহীত হালকা সোনালি রঙের মধু। স্বাদ মৃদু মিষ্টি ও কোমল হওয়ায় বাচ্চা ও বড়দের নাশতা, পাউরুটি এবং ফলের সাথে খেতে ভালো লাগে। শুকনো ও পরিষ্কার চামচ দিয়ে বয়াম থেকে তুলুন।",
			origin: "দিনাজপুর ও ঈশ্বরদী",
			unitType: UnitType.GRAM,
			unitValue: 500,
			availabilityStatus: AvailabilityStatus.AVAILABLE,
			isFeatured: false,
			sortOrder: 3,
			lowStockThreshold: 12,
			metaTitle: "লিচু ফুলের মধু | মিষ্টিবাগ",
			metaDescription: "দিনাজপুরের লিচু ফুলের মধু ২৫০ গ্রাম, ৫০০ গ্রাম ও ১ কেজি প্যাক।",
			imageUrl: "/logo.png",
			imageAlt: "লিচু ফুলের মধু",
			needsRealPhoto: true,
			variants: [
				{
					sku: "MB-LFH-250G",
					nameBn: "২৫০ গ্রাম",
					nameEn: "250 g",
					price: 300,
					salePrice: 280,
					stock: 80,
					lowStockThreshold: 10,
					sortOrder: 0,
				},
				{
					sku: "MB-LFH-500G",
					nameBn: "৫০০ গ্রাম",
					nameEn: "500 g",
					price: 560,
					salePrice: 520,
					stock: 75,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
				{
					sku: "MB-LFH-1KG",
					nameBn: "১ কেজি",
					nameEn: "1 kg",
					price: 1050,
					salePrice: 980,
					stock: 55,
					lowStockThreshold: 8,
					sortOrder: 2,
				},
			],
		},
		{
			slug: "kalojira-flower-honey",
			categorySlug: "modhu",
			nameBn: "কালোজিরা ফুলের মধু",
			nameEn: "Black Seed (Kalojira) Flower Honey",
			shortDescription:
				"শরীয়তপুর ও ফরিদপুরের কালোজিরা ক্ষেত থেকে সংগৃহীত গাঢ় রঙ ও স্বতন্ত্র ঘ্রাণের মধু।",
			description:
				"কালোজিরা ফুলের মৌসুমে শরীয়তপুর ও ফরিদপুর অঞ্চলের খামার থেকে সংগ্রহ করা গাঢ় অ্যাম্বার রঙের মধু। স্বাদে হালকা ঝাঁজ ও খেজুর-ক্যারামেলের মতো মৃদু নোট থাকে, যা চামচে সরাসরি বা কুসুম গরম পানির সাথে জনপ্রিয়। অন্ধকার ও ঠান্ডা স্থানে ঢাকনা আটকে সংরক্ষণ করুন।",
			origin: "শরীয়তপুর ও ফরিদপুর",
			unitType: UnitType.GRAM,
			unitValue: 500,
			availabilityStatus: AvailabilityStatus.AVAILABLE,
			isFeatured: true,
			sortOrder: 4,
			lowStockThreshold: 10,
			metaTitle: "কালোজিরা ফুলের মধু | মিষ্টিবাগ",
			metaDescription:
				"শরীয়তপুরের কালোজিরা ফুলের মধু ২৫০ গ্রাম, ৫০০ গ্রাম ও ১ কেজি বয়াম।",
			imageUrl: "/logo.png",
			imageAlt: "কালোজিরা ফুলের মধু",
			needsRealPhoto: true,
			variants: [
				{
					sku: "MB-KFH-250G",
					nameBn: "২৫০ গ্রাম",
					nameEn: "250 g",
					price: 420,
					salePrice: 390,
					stock: 90,
					lowStockThreshold: 10,
					sortOrder: 0,
				},
				{
					sku: "MB-KFH-500G",
					nameBn: "৫০০ গ্রাম",
					nameEn: "500 g",
					price: 800,
					salePrice: 750,
					stock: 80,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
				{
					sku: "MB-KFH-1KG",
					nameBn: "১ কেজি",
					nameEn: "1 kg",
					price: 1520,
					salePrice: 1420,
					stock: 45,
					lowStockThreshold: 8,
					sortOrder: 2,
				},
			],
		},

		// ── MANGO CATEGORY (Out of season in December; May–August window) ──
		{
			slug: "rajshahi-himsagar-mango",
			categorySlug: "mango",
			nameBn: "রাজশাহীর হিমসাগর আম",
			nameEn: "Rajshahi Himsagar Mango",
			shortDescription:
				"আঁশবিহীন, ঘন মিষ্টি ও তীব্র সুগন্ধযুক্ত মৌসুমি হিমসাগর আম (মে–জুলাই)।",
			description:
				"রাজশাহী ও চাঁপাইনবাবগঞ্জের বাগান থেকে গাছপাকা অবস্থায় সংগ্রহ করা জনপ্রিয় হিমসাগর আম। আঁশ না থাকায় শাঁস মোলায়েম ও অত্যন্ত মিষ্টি হয়। এখন শীতকাল হওয়ায় আমের মৌসুম বন্ধ; মে থেকে জুলাই মৌসুমে স্টক আসার সাথে সাথে জানতে Notify Me ব্যবহার করুন।",
			origin: "রাজশাহী ও চাঁপাইনবাবগঞ্জ",
			unitType: UnitType.KG,
			unitValue: 5,
			availabilityStatus: AvailabilityStatus.OUT_OF_SEASON,
			expectedDeliveryFrom: upcomingHimsagarFrom,
			expectedDeliveryTo: upcomingHimsagarTo,
			seasonEndsAt: endedMangoSeason,
			preOrderNote: "মৌসুম: মে – জুলাই। মৌসুম শুরু হলে জানতে Notify Me করুন।",
			preOrderNoteEn: "Season: May – July. Use Notify Me to get alerted.",
			isFeatured: true,
			sortOrder: 1,
			lowStockThreshold: 10,
			metaTitle: "রাজশাহীর হিমসাগর আম | মিষ্টিবাগ",
			metaDescription:
				"রাজশাহী ও চাঁপাইনবাবগঞ্জের হিমসাগর আম (মে–জুলাই মৌসুম) — ৫ ও ১০ কেজি ক্যারেট।",
			imageUrl: "/images/products/himsagar.jpg",
			imageAlt: "রাজশাহীর হিমসাগর আম",
			needsRealPhoto: false,
			variants: [
				{
					sku: "MB-HIM-5KG",
					nameBn: "৫ কেজি ক্যারেট",
					nameEn: "5 kg Crate",
					price: 820,
					salePrice: 780,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 0,
				},
				{
					sku: "MB-HIM-10KG",
					nameBn: "১০ কেজি ক্যারেট",
					nameEn: "10 kg Crate",
					price: 1560,
					salePrice: 1480,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
			],
		},
		{
			slug: "gopalbhog-mango",
			categorySlug: "mango",
			nameBn: "রাজশাহীর গোপালভোগ আম",
			nameEn: "Rajshahi Gopalbhog Mango",
			shortDescription:
				"আমের মৌসুমের শুরুর দিকের সুগন্ধি ও মিষ্টি গোপালভোগ আম (মে মাসে আসছে)।",
			description:
				"গ্রীষ্মের শুরুতেই (সাধারণত মে মাসের মাঝামাঝি) বাজারে আসা অন্যতম প্রথম ও জনপ্রিয় জাত গোপালভোগ। মাঝারি আকার, ছোট আঁটি ও চমৎকার ঘ্রাণের জন্য পরিচিত। মৌসুম শুরু হওয়ার সাথে সাথে অগ্রিম আপডেট পেতে Notify Me অপশন ব্যবহার করুন।",
			origin: "পুঠিয়া ও বাঘা, রাজশাহী",
			unitType: UnitType.KG,
			unitValue: 5,
			availabilityStatus: AvailabilityStatus.COMING_SOON,
			expectedDeliveryFrom: upcomingGopalbhogFrom,
			expectedDeliveryTo: upcomingGopalbhogTo,
			seasonEndsAt: upcomingGopalbhogSeasonEnd,
			preOrderNote: "আগাম মৌসুম: মে–জুন ২০২৭। স্টক আসামাত্র জানাতে Notify Me ক্লিক করুন।",
			preOrderNoteEn:
				"Upcoming season: May–June. Leave your number with Notify Me.",
			isFeatured: true,
			sortOrder: 2,
			lowStockThreshold: 10,
			metaTitle: "রাজশাহীর গোপালভোগ আম | মিষ্টিবাগ",
			metaDescription:
				"আগাম গ্রীষ্মের গোপালভোগ আম ৫ কেজি ও ১০ কেজি ক্যারেট — মে মাসে আসছে।",
			imageUrl: "/logo.png",
			imageAlt: "রাজশাহীর গোপালভোগ আম",
			needsRealPhoto: true,
			variants: [
				{
					sku: "MB-GOP-5KG",
					nameBn: "৫ কেজি ক্যারেট",
					nameEn: "5 kg Crate",
					price: 790,
					salePrice: 750,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 0,
				},
				{
					sku: "MB-GOP-10KG",
					nameBn: "১০ কেজি ক্যারেট",
					nameEn: "10 kg Crate",
					price: 1500,
					salePrice: 1420,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
			],
		},
		{
			slug: "chapai-langra-mango",
			categorySlug: "mango",
			nameBn: "চাঁপাইনবাবগঞ্জের ল্যাংড়া আম",
			nameEn: "Chapainawabganj Langra Mango",
			shortDescription:
				"পাতলা খোসা, ছোট আঁটি ও রসালো মিষ্টি-টক ভারসাম্যের আসল ল্যাংড়া আম (জুন–জুলাই)।",
			description:
				"চাঁপাইনবাবগঞ্জের পুরোনো বাগানের পাকা অবস্থায়ও হালকা সবুজ থাকা ল্যাংড়া আম। খোসা খুব পাতলা ও আঁটি ছোট হওয়ায় প্রতিটি আমের শাঁসের পরিমাণ বেশি থাকে। গ্রীষ্মকালীন মৌসুম (জুন–জুলাই) শুরু হলে পাওয়া যাবে।",
			origin: "শিবগঞ্জ, চাঁপাইনবাবগঞ্জ",
			unitType: UnitType.KG,
			unitValue: 5,
			availabilityStatus: AvailabilityStatus.OUT_OF_SEASON,
			expectedDeliveryFrom: dhakaDate(upcomingMangoYear, 6, 10),
			expectedDeliveryTo: dhakaDate(upcomingMangoYear, 7, 25),
			seasonEndsAt: endedMangoSeason,
			preOrderNote: "মৌসুম: জুন – জুলাই।",
			preOrderNoteEn: "Season: June – July.",
			isFeatured: true,
			sortOrder: 3,
			lowStockThreshold: 10,
			metaTitle: "চাঁপাইনবাবগঞ্জের ল্যাংড়া আম | মিষ্টিবাগ",
			metaDescription:
				"চাঁপাইনবাবগঞ্জের ল্যাংড়া আম ৫ কেজি ও ১০ কেজি ক্যারেট (জুন–জুলাই মৌসুম)।",
			imageUrl: "/images/products/langra.jpg",
			imageAlt: "চাঁপাইনবাবগঞ্জের ল্যাংড়া আম",
			needsRealPhoto: false,
			variants: [
				{
					sku: "MB-LAN-5KG",
					nameBn: "৫ কেজি ক্যারেট",
					nameEn: "5 kg Crate",
					price: 760,
					salePrice: 720,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 0,
				},
				{
					sku: "MB-LAN-10KG",
					nameBn: "১০ কেজি ক্যারেট",
					nameEn: "10 kg Crate",
					price: 1450,
					salePrice: 1380,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
			],
		},
		{
			slug: "khirsapat-mango",
			categorySlug: "mango",
			nameBn: "চাঁপাইনবাবগঞ্জের ক্ষীরসাপাত আম",
			nameEn: "Chapainawabganj Khirsapat Mango",
			shortDescription:
				"জিআই স্বীকৃত ঐতিহ্যবাহী ক্ষীরসাপাত আম — ঘন শাঁস ও সমৃদ্ধ স্বাদ (মে–জুন)।",
			description:
				"চাঁপাইনবাবগঞ্জের বিখ্যাত ক্ষীরসাপাত আম, যা ঘন কমলা-হলুদ শাঁস ও চমৎকার মিষ্টতার জন্য সবার পছন্দের। ক্যারেটে বাতাস চলাচলের ব্যবস্থা রেখে যত্নসহকারে প্যাক করা হয়। বর্তমানে অফ-সিজন; মে–জুন মৌসুমে অর্ডার নেওয়া হবে।",
			origin: "চাঁপাইনবাবগঞ্জ",
			unitType: UnitType.KG,
			unitValue: 5,
			availabilityStatus: AvailabilityStatus.OUT_OF_SEASON,
			expectedDeliveryFrom: dhakaDate(upcomingMangoYear, 5, 25),
			expectedDeliveryTo: dhakaDate(upcomingMangoYear, 6, 30),
			seasonEndsAt: endedMangoSeason,
			preOrderNote: "মৌসুম: মে – জুন।",
			preOrderNoteEn: "Season: May – June.",
			isFeatured: false,
			sortOrder: 4,
			lowStockThreshold: 10,
			metaTitle: "চাঁপাইনবাবগঞ্জের ক্ষীরসাপাত আম | মিষ্টিবাগ",
			metaDescription: "চাঁপাইনবাবগঞ্জের ক্ষীরসাপাত আম ৫ কেজি ও ১০ কেজি ক্যারেট।",
			imageUrl: "/logo.png",
			imageAlt: "চাঁপাইনবাবগঞ্জের ক্ষীরসাপাত আম",
			needsRealPhoto: true,
			variants: [
				{
					sku: "MB-KHI-5KG",
					nameBn: "৫ কেজি ক্যারেট",
					nameEn: "5 kg Crate",
					price: 860,
					salePrice: 820,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 0,
				},
				{
					sku: "MB-KHI-10KG",
					nameBn: "১০ কেজি ক্যারেট",
					nameEn: "10 kg Crate",
					price: 1640,
					salePrice: 1560,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
			],
		},
		{
			slug: "amrapali-mango",
			categorySlug: "mango",
			nameBn: "নওগাঁর আম্রপালি আম",
			nameEn: "Naogaon Amrapali Mango",
			shortDescription:
				"গাঢ় কমলা শাঁস ও প্রাকৃতিকভাবে বেশি মিষ্টতার নওগাঁর আম্রপালি আম (জুলাই–আগস্ট)।",
			description:
				"নওগাঁ ও রাজশাহীর বাগান থেকে মৌসুমের শেষভাগে (জুলাই–আগস্ট) আসা গাঢ় কমলা শাঁসের আম্রপালি আম। সহজে পচে না এবং ঘরোয়া তাপমাত্রায় রেখে ধীরে ধীরে পাকাতে সুবিধা হয়। মৌসুমি নোটিফিকেশনের জন্য Notify Me চালু আছে।",
			origin: "সাপাহার, নওগাঁ",
			unitType: UnitType.KG,
			unitValue: 5,
			availabilityStatus: AvailabilityStatus.OUT_OF_SEASON,
			expectedDeliveryFrom: dhakaDate(upcomingMangoYear, 7, 1),
			expectedDeliveryTo: dhakaDate(upcomingMangoYear, 8, 15),
			seasonEndsAt: endedMangoSeason,
			preOrderNote: "মৌসুম: জুলাই – আগস্ট।",
			preOrderNoteEn: "Season: July – August.",
			isFeatured: false,
			sortOrder: 5,
			lowStockThreshold: 10,
			metaTitle: "নওগাঁর আম্রপালি আম | মিষ্টিবাগ",
			metaDescription: "নওগাঁর সাপাহারের আম্রপালি আম ৫ ও ১০ কেজি ক্যারেট (জুলাই–আগস্ট)।",
			imageUrl: "/images/products/amrapali.jpg",
			imageAlt: "নওগাঁর আম্রপালি আম",
			needsRealPhoto: false,
			variants: [
				{
					sku: "MB-AMR-5KG",
					nameBn: "৫ কেজি ক্যারেট",
					nameEn: "5 kg Crate",
					price: 740,
					salePrice: 700,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 0,
				},
				{
					sku: "MB-AMR-10KG",
					nameBn: "১০ কেজি ক্যারেট",
					nameEn: "10 kg Crate",
					price: 1420,
					salePrice: 1340,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
			],
		},
		{
			slug: "fazli-mango",
			categorySlug: "mango",
			nameBn: "রাজশাহীর ফজলি আম",
			nameEn: "Rajshahi Fazli Mango",
			shortDescription:
				"বড় আকার ও বেশি শাঁসযুক্ত মৌসুমের শেষের ঐতিহ্যবাহী ফজলি আম (জুলাই–আগস্ট)।",
			description:
				"আকারে বড় ও আঁশ কম থাকা রাজশাহীর ঐতিহ্যবাহী ফজলি আম। কেটে খাওয়া ছাড়াও আমের জুস, মিল্কশেক বা আচার-মোরা্ব্বার জন্য দারুণ উপযোগী। জুলাই থেকে আগস্ট মৌসুমে সংগ্রহ করা হয়।",
			origin: "বাঘা, রাজশাহী",
			unitType: UnitType.KG,
			unitValue: 5,
			availabilityStatus: AvailabilityStatus.OUT_OF_SEASON,
			expectedDeliveryFrom: dhakaDate(upcomingMangoYear, 7, 10),
			expectedDeliveryTo: dhakaDate(upcomingMangoYear, 8, 25),
			seasonEndsAt: endedMangoSeason,
			preOrderNote: "মৌসুম: জুলাই – আগস্ট।",
			preOrderNoteEn: "Season: July – August.",
			isFeatured: false,
			sortOrder: 6,
			lowStockThreshold: 10,
			metaTitle: "রাজশাহীর ফজলি আম | মিষ্টিবাগ",
			metaDescription: "রাজশাহীর বড় আকারের ফজলি আম ৫ কেজি ও ১০ কেজি ক্যারেট।",
			imageUrl: "/logo.png",
			imageAlt: "রাজশাহীর ফজলি আম",
			needsRealPhoto: true,
			variants: [
				{
					sku: "MB-FAZ-5KG",
					nameBn: "৫ কেজি ক্যারেট",
					nameEn: "5 kg Crate",
					price: 680,
					salePrice: 650,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 0,
				},
				{
					sku: "MB-FAZ-10KG",
					nameBn: "১০ কেজি ক্যারেট",
					nameEn: "10 kg Crate",
					price: 1300,
					salePrice: 1240,
					stock: 0,
					lowStockThreshold: 10,
					sortOrder: 1,
				},
			],
		},

		// ── COMBO & GIFT PACKS CATEGORY (Keeps category non-empty) ──
		{
			slug: "shiter-pitha-gur-honey-gift-box",
			categorySlug: "combo-gift-packs",
			nameBn: "শীতের পিঠা ও মধুর গিফট বক্স",
			nameEn: "Winter Pitha Gur & Honey Gift Box",
			shortDescription:
				"পাটালি গুড় (৫০০ গ্রাম), নলেন ঝোলা গুড় (৫০০ গ্রাম) ও সরিষা মধুর (৫০০ গ্রাম) রেডি গিফট বক্স।",
			description:
				"আত্মীয়-স্বজন বা কর্পোরেট উপহারের জন্য সাজানো রেডি গিফট প্যাক। বক্সের ভেতরে আলাদা বায়ুরোধী পাত্রে পাটালি গুড়, নলেন ঝোলা গুড় ও সরিষা ফুলের মধু সুরক্ষিতভাবে প্যাক করা থাকে। চেকআউটে গিফট অপশন ব্যবহার করে প্রাপকের ঠিকানায় সরাসরি পাঠাতে পারেন।",
			origin: "যশোর ও সিরাজগঞ্জ",
			unitType: UnitType.PIECE,
			unitValue: 1,
			availabilityStatus: AvailabilityStatus.AVAILABLE,
			isFeatured: false,
			sortOrder: 1,
			lowStockThreshold: 8,
			metaTitle: "শীতের পিঠা ও মধুর গিফট বক্স | মিষ্টিবাগ",
			metaDescription:
				"উপহারের জন্য সাজানো খেজুর পাটালি, ঝোলা গুড় ও সরিষা মধুর রেডি গিফট বক্স।",
			imageUrl: "/logo.png",
			imageAlt: "শীতের পিঠা ও মধুর গিফট বক্স",
			needsRealPhoto: true,
			variants: [
				{
					sku: "MB-WGB-1BOX",
					nameBn: "১টি গিফট বক্স (১.৫ কেজি)",
					nameEn: "1 Gift Box (1.5 kg)",
					price: 960,
					salePrice: 890,
					stock: 45,
					lowStockThreshold: 8,
					sortOrder: 0,
				},
			],
		},
	];

	const bundles: CatalogBundleSeed[] = [
		{
			slug: "winter-gur-combo",
			nameBn: "শীতের ৩ গুড়ের কম্বো প্যাক",
			nameEn: "Winter Gur Trio Combo",
			descriptionBn:
				"যশোরের পাটালি গুড় (১ কেজি) + নলেন ঝোলা গুড় (১ কেজি) + দেশি আখের গুড় (১ কেজি) — মোট ৩ কেজির সাশ্রয়ী শীতের কম্বো।",
			descriptionEn:
				"Pure Khejur Patali 1 kg + Nolen Liquid Gur 1 kg Jar + Akher Gur 1 kg — 3 kg winter savings pack.",
			imageUrl: "/images/products/patali-gur.jpg",
			needsRealPhoto: false,
			bundlePrice: 920, // Regular sum: 399 + 395 + 240 = 1034 (Save 114 BDT)
			isActive: true,
			isFeatured: true,
			sortOrder: 1,
			startsAt: null,
			endsAt: null,
			items: [
				{
					productSlug: "pure-khejur-patali-gur",
					variantSku: "MB-KPG-1KG",
					quantity: 1,
				},
				{
					productSlug: "khejur-nolen-liquid-gur",
					variantSku: "MB-KLG-1KG",
					quantity: 1,
				},
				{
					productSlug: "akher-dana-gur",
					variantSku: "MB-AKG-1KG",
					quantity: 1,
				},
			],
		},
		{
			slug: "gur-honey-gift-box",
			nameBn: "গুড় ও মধুর প্রিমিয়াম গিফট বক্স",
			nameEn: "Gur & Honey Gift Box",
			descriptionBn:
				"পাটালি গুড় (১ কেজি) + সুন্দরবনের খলিশা মধু (৫০০ গ্রাম) + কালোজিরা ফুলের মধু (২৫০ গ্রাম) — পরিবারের জন্য বিশেষ উপহার প্যাক।",
			descriptionEn:
				"Patali Gur 1 kg + Sundarban Khalisha Honey 500 g + Kalojira Honey 250 g curated gift pack.",
			imageUrl: "/images/products/sundarban-honey.jpg",
			needsRealPhoto: false,
			bundlePrice: 1320, // Regular sum: 399 + 680 + 390 = 1469 (Save 149 BDT)
			isActive: true,
			isFeatured: true,
			sortOrder: 2,
			startsAt: null,
			endsAt: null,
			items: [
				{
					productSlug: "pure-khejur-patali-gur",
					variantSku: "MB-KPG-1KG",
					quantity: 1,
				},
				{
					productSlug: "sundarban-khalisha-honey",
					variantSku: "MB-SKH-500G",
					quantity: 1,
				},
				{
					productSlug: "kalojira-flower-honey",
					variantSku: "MB-KFH-250G",
					quantity: 1,
				},
			],
		},
		{
			slug: "family-winter-saver-pack",
			nameBn: "পরিবার সাশ্রয়ী শীতের প্যাক",
			nameEn: "Winter Family Saver Pack",
			descriptionBn:
				"২ কেজি খেজুরের পাটালি + ১ কেজি নলেন ঝোলা গুড় + ৫০০ গ্রাম সরিষা ফুলের মধু — পুরো মাসের শীতের আয়োজন এক প্যাকে।",
			descriptionEn:
				"2 kg Patali Gur + 1 kg Nolen Liquid Gur + 500 g Mustard Honey for whole-family winter cooking.",
			imageUrl: "/images/products/liquid-gur.jpg",
			needsRealPhoto: false,
			bundlePrice: 1450, // Regular sum: 780 + 395 + 450 = 1625 (Save 175 BDT)
			isActive: true,
			isFeatured: true,
			sortOrder: 3,
			startsAt: null,
			endsAt: null,
			items: [
				{
					productSlug: "pure-khejur-patali-gur",
					variantSku: "MB-KPG-2KG",
					quantity: 1,
				},
				{
					productSlug: "khejur-nolen-liquid-gur",
					variantSku: "MB-KLG-1KG",
					quantity: 1,
				},
				{
					productSlug: "mustard-flower-honey",
					variantSku: "MB-MFH-500G",
					quantity: 1,
				},
			],
		},
		{
			slug: "sweet-tooth-pitha-combo",
			nameBn: "পিঠা উৎসব স্পেশাল কম্বো",
			nameEn: "Pitha Festival Sweet Combo",
			descriptionBn:
				"৫০০ গ্রাম পাটালি গুড় + ১ কেজি নলেন ঝোলা গুড় + ৫০০ গ্রাম আখের গুঁড়া গুড় + ২৫০ গ্রাম লিচু ফুলের মধু।",
			descriptionEn:
				"500 g Patali Gur + 1 kg Nolen Jhola Gur + 500 g Akher Gura Gur + 250 g Litchi Honey.",
			imageUrl: "/images/products/mustard-honey.jpg",
			needsRealPhoto: true,
			bundlePrice: 910, // Regular sum: 220 + 395 + 135 + 280 = 1030 (Save 120 BDT)
			isActive: true,
			isFeatured: false,
			sortOrder: 4,
			startsAt: null,
			endsAt: null,
			items: [
				{
					productSlug: "pure-khejur-patali-gur",
					variantSku: "MB-KPG-500G",
					quantity: 1,
				},
				{
					productSlug: "khejur-nolen-liquid-gur",
					variantSku: "MB-KLG-1KG",
					quantity: 1,
				},
				{
					productSlug: "akher-gura-gur",
					variantSku: "MB-AGG-500G",
					quantity: 1,
				},
				{
					productSlug: "litchi-flower-honey",
					variantSku: "MB-LFH-250G",
					quantity: 1,
				},
			],
		},
		{
			slug: "summer-mango-tasting-combo",
			nameBn: "মৌসুমি আম টেস্টিং কম্বো (সিজনাল)",
			nameEn: "Seasonal Mango Tasting Combo",
			descriptionBn:
				"৫ কেজি হিমসাগর + ৫ কেজি ল্যাংড়া আম — গ্রীষ্মকালীন আম মৌসুমে (মে–জুলাই) উপলব্ধ হবে।",
			descriptionEn:
				"5 kg Himsagar + 5 kg Langra Crate — scheduled for the May–July summer mango harvest.",
			imageUrl: "/images/products/himsagar.jpg",
			needsRealPhoto: false,
			bundlePrice: 1350, // Regular sum: 780 + 720 = 1500 (Save 150 BDT), non-orderable off-season
			isActive: true,
			isFeatured: false,
			sortOrder: 5,
			startsAt: dhakaDate(upcomingMangoYear, 5, 20),
			endsAt: dhakaDate(upcomingMangoYear, 7, 31),
			items: [
				{
					productSlug: "rajshahi-himsagar-mango",
					variantSku: "MB-HIM-5KG",
					quantity: 1,
				},
				{
					productSlug: "chapai-langra-mango",
					variantSku: "MB-LAN-5KG",
					quantity: 1,
				},
			],
		},
	];

	const flashSales: CatalogFlashSaleSeed[] = [
		{
			titleBn: "শীতের পাটালি গুড় ফ্ল্যাশ সেল",
			titleEn: "Winter Patali Gur Flash Deal",
			badgeTextBn: "ফ্ল্যাশ -১২%",
			badgeTextEn: "FLASH -12%",
			productSlug: "pure-khejur-patali-gur",
			variantSku: "MB-KPG-1KG",
			discountType: FlashDiscountType.PERCENT,
			discountValue: 12,
			maxQuantity: 60,
			soldQuantity: 0,
			startsAt: addHours(now, -2),
			endsAt: addHours(now, 72),
			isActive: true,
			sortOrder: 1,
		},
		{
			titleBn: "সুন্দরবনের মধু আসন্ন ফ্ল্যাশ অফার",
			titleEn: "Sundarban Honey Upcoming Flash Deal",
			badgeTextBn: "আসন্ন -১০%",
			badgeTextEn: "UPCOMING -10%",
			productSlug: "sundarban-khalisha-honey",
			variantSku: "MB-SKH-1KG",
			discountType: FlashDiscountType.PERCENT,
			discountValue: 10,
			maxQuantity: 40,
			soldQuantity: 0,
			startsAt: addDays(now, 7),
			endsAt: addDays(now, 10),
			isActive: true,
			sortOrder: 2,
		},
		{
			titleBn: "শীত শুরু সরিষা মধু ফ্ল্যাশ (সমাপ্ত)",
			titleEn: "Early Winter Mustard Honey Flash (Ended)",
			badgeTextBn: "শেষ হয়েছে",
			badgeTextEn: "ENDED",
			productSlug: "mustard-flower-honey",
			variantSku: "MB-MFH-500G",
			discountType: FlashDiscountType.FIXED_AMOUNT,
			discountValue: 50,
			maxQuantity: 50,
			soldQuantity: 18,
			startsAt: addDays(now, -6),
			endsAt: addDays(now, -2),
			isActive: true,
			sortOrder: 3,
		},
	];

	const offers: CatalogOfferSeed[] = [
		{
			title: "৫ কেজি পাটালি গুড় নিলে ১ কেজি ফ্রি!",
			titleEn: "Buy 5 kg Patali Gur, Get 1 kg Free",
			description:
				"যশোরের ১ কেজি খেজুর পাটালি গুড় একসাথে ৫টি অর্ডার করলেই সাথে পাচ্ছেন ১ কেজি পাটালি গুড় সম্পূর্ণ ফ্রি (মোট ৬ কেজি)!",
			productSlug: "pure-khejur-patali-gur",
			variantSku: "MB-KPG-1KG",
			buyQuantity: 5,
			freeQuantity: 1,
			isActive: true,
		},
		{
			title: "৫ কেজি আখের গুড় নিলে ১ কেজি ফ্রি!",
			titleEn: "Buy 5 kg Akher Gur, Get 1 kg Free",
			description:
				"দেশি আখের গুড় (১ কেজি প্যাক) একসাথে ৫ কেজি নিলে আরও ১ কেজি আখের গুড় সম্পূর্ণ ফ্রি পাবেন।",
			productSlug: "akher-dana-gur",
			variantSku: "MB-AKG-1KG",
			buyQuantity: 5,
			freeQuantity: 1,
			isActive: true,
		},
	];

	return { categories, products, bundles, flashSales, offers };
}

function getMaskedDbInfo() {
	const raw = process.env.DATABASE_URL;
	if (!raw) {
		throw new Error("DATABASE_URL is not configured");
	}
	const u = new URL(raw);
	return {
		host: u.hostname,
		database: u.pathname.replace(/^\//, ""),
	};
}

function parseCliFlags(argv: string[]) {
	const hasDryRun = argv.includes("--dry-run");
	const hasConfirm = argv.includes("--confirm");
	const unknown = argv.filter((a) => a !== "--dry-run" && a !== "--confirm");
	if (unknown.length > 0) {
		throw new Error(
			`Unknown arguments: ${unknown.join(", ")}. Allowed flags: --dry-run (default), --confirm`,
		);
	}
	if (hasDryRun && hasConfirm) {
		throw new Error(
			"Pass either --dry-run OR --confirm, not both in the same command.",
		);
	}
	return { confirm: hasConfirm };
}

async function inspectCurrentCatalogState(
	dataset: ReturnType<typeof buildRealCatalogDataset>,
) {
	const newCatSlugs = new Set(dataset.categories.map((c) => c.slug));
	const newProdSlugs = new Set(dataset.products.map((p) => p.slug));

	const [existingCategories, existingProducts, orderItemProductRefs, counts] =
		await Promise.all([
			prisma.category.findMany({
				select: {
					id: true,
					slug: true,
					nameBn: true,
					_count: { select: { products: true } },
				},
			}),
			prisma.product.findMany({
				select: { id: true, slug: true, nameBn: true, isActive: true },
			}),
			prisma.orderItem.findMany({
				where: { productId: { not: null } },
				select: { productId: true },
				distinct: ["productId"],
			}),
			Promise.all([
				prisma.category.count(),
				prisma.product.count(),
				prisma.productImage.count(),
				prisma.productVariant.count(),
				prisma.offer.count(),
				prisma.productPriceTier.count(),
				prisma.bundle.count(),
				prisma.bundleItem.count(),
				prisma.flashSale.count(),
				prisma.productCoPurchase.count(),
				prisma.stockNotifyRequest.count(),
				prisma.productQuestion.count(),
				prisma.order.count(),
				prisma.orderItem.count(),
			]).then(
				([
					categories,
					products,
					productImages,
					variants,
					offers,
					priceTiers,
					bundles,
					bundleItems,
					flashSales,
					coPurchases,
					notifyRequests,
					productQuestions,
					orders,
					orderItems,
				]) => ({
					categories,
					products,
					productImages,
					variants,
					offers,
					priceTiers,
					bundles,
					bundleItems,
					flashSales,
					coPurchases,
					notifyRequests,
					productQuestions,
					orders,
					orderItems,
				}),
			),
		]);

	const referencedProductIds = new Set(
		orderItemProductRefs
			.map((r) => r.productId)
			.filter((id): id is string => Boolean(id)),
	);

	const productsToUpsertInPlace = existingProducts.filter((p) =>
		newProdSlugs.has(p.slug),
	);
	const productsToArchive = existingProducts.filter(
		(p) => !newProdSlugs.has(p.slug) && referencedProductIds.has(p.id),
	);
	const productsToDelete = existingProducts.filter(
		(p) => !newProdSlugs.has(p.slug) && !referencedProductIds.has(p.id),
	);

	const categoriesToUpsert = existingCategories.filter((c) =>
		newCatSlugs.has(c.slug),
	);
	const unmappedCategories = existingCategories.filter(
		(c) => !newCatSlugs.has(c.slug),
	);

	return {
		counts,
		referencedProductIds,
		productsToUpsertInPlace,
		productsToArchive,
		productsToDelete,
		categoriesToUpsert,
		unmappedCategories,
	};
}

async function runReseed() {
	const { confirm } = parseCliFlags(process.argv.slice(2));
	const dbInfo = getMaskedDbInfo();
	const now = new Date();
	const dataset = buildRealCatalogDataset(now);
	const plan = await inspectCurrentCatalogState(dataset);

	console.log("=========================================================");
	console.log(
		`Mishtibag Real Catalog Reseed (${confirm ? "CONFIRM MODE — WILL WRITE" : "DRY-RUN MODE — NO CHANGES"})`,
	);
	console.log(`Target DB: host=${dbInfo.host} database=${dbInfo.database}`);
	console.log(`Run time (UTC): ${now.toISOString()}`);
	console.log("=========================================================");
	console.log("Current DB counts:", plan.counts);
	console.log("\nPlanned cleanup / updates:");
	console.log(
		`- Will clear auxiliary dummy rows: bundles=${plan.counts.bundles}, bundleItems=${plan.counts.bundleItems}, flashSales=${plan.counts.flashSales}, priceTiers=${plan.counts.priceTiers}, coPurchases=${plan.counts.coPurchases}, notifyRequests=${plan.counts.notifyRequests}, productQuestions=${plan.counts.productQuestions}`,
	);
	console.log(
		`- Products upserted in place (keeping existing IDs for order snapshots): ${plan.productsToUpsertInPlace.map((p) => p.slug).join(", ") || "none"}`,
	);
	console.log(
		`- Products archived (referenced by orders, inactive & hidden): ${plan.productsToArchive.map((p) => p.slug).join(", ") || "none"}`,
	);
	console.log(
		`- Products hard-deleted (unreferenced dummy rows): ${plan.productsToDelete.map((p) => p.slug).join(", ") || "none"}`,
	);
	console.log(
		`- Unmapped old categories to delete/archive: ${plan.unmappedCategories.map((c) => c.slug).join(", ") || "none"}`,
	);
	console.log("\nPlanned new/upserted catalog:");
	console.log(
		`- Categories (${dataset.categories.length}): ${dataset.categories.map((c) => `${c.slug} [${c.nameBn} / ${c.nameEn}]`).join(", ")}`,
	);
	console.log(
		`- Products (${dataset.products.length}): ${dataset.products.map((p) => `${p.slug} (${p.availabilityStatus}, ${p.variants.length} variants)`).join(", ")}`,
	);
	console.log(
		`- Bulk Price Tiers (${dataset.products.reduce((s, p) => s + (p.priceTiers?.length ?? 0), 0)})`,
	);
	console.log(
		`- Combo Bundles (${dataset.bundles.length}): ${dataset.bundles.map((b) => `${b.slug} (৳${b.bundlePrice})`).join(", ")}`,
	);
	console.log(
		`- Flash Sales (${dataset.flashSales.length}): ${dataset.flashSales.map((f) => `${f.titleEn} [${f.startsAt.toISOString()} -> ${f.endsAt.toISOString()}]`).join(", ")}`,
	);
	console.log(
		`- Offers (${dataset.offers.length}): ${dataset.offers.map((o) => o.titleEn).join(", ")}`,
	);
	console.log(
		"- Untouched tables: orders, order_items, users, site_settings, site_brands, banners, testimonials, coupons, delivery_zones/slots, abandoned_carts.",
	);

	if (!confirm) {
		console.log(
			"\nDry-run complete. Re-run with `-- --confirm` to apply changes.",
		);
		return;
	}

	const txOptions = { maxWait: 15000, timeout: 45000 };
	const removedProductIds = [
		...plan.productsToArchive.map((p) => p.id),
		...plan.productsToDelete.map((p) => p.id),
	];
	const datasetOfferKeys = new Set(
		dataset.offers.map((o) => `${o.productSlug}::${o.title}`),
	);

	// Batch 1: Safe cleanup & archiving (respecting Restrict FKs)
	await prisma.$transaction(async (tx) => {
		await tx.flashSale.deleteMany({});
		await tx.bundleItem.deleteMany({});
		await tx.bundle.deleteMany({});
		await tx.productPriceTier.deleteMany({});
		await tx.productCoPurchase.deleteMany({});
		await tx.stockNotifyRequest.deleteMany({});
		await tx.productQuestion.deleteMany({});

		if (removedProductIds.length > 0) {
			await tx.offer.deleteMany({
				where: { productId: { in: removedProductIds } },
			});
		}

		// Clean existing seed/old offers matching our canonical offer products so variants update cleanly
		const existingOffers = await tx.offer.findMany({
			include: { product: { select: { slug: true } } },
		});
		for (const off of existingOffers) {
			if (
				off.variantId === null ||
				datasetOfferKeys.has(`${off.product.slug}::${off.title}`)
			) {
				await tx.offer.delete({ where: { id: off.id } });
			}
		}

		for (const p of plan.productsToArchive) {
			await tx.product.update({
				where: { id: p.id },
				data: {
					isActive: false,
					isFeatured: false,
					stock: 0,
					sortOrder: 9999,
				},
			});
		}

		for (const p of plan.productsToDelete) {
			await tx.product.delete({ where: { id: p.id } });
		}

		for (const c of plan.unmappedCategories) {
			const remainingProducts = await tx.product.count({
				where: { categoryId: c.id },
			});
			if (remainingProducts === 0) {
				await tx.category.delete({ where: { id: c.id } });
			} else {
				await tx.category.update({
					where: { id: c.id },
					data: { isActive: false, sortOrder: 9999 },
				});
			}
		}
	}, txOptions);

	// Batch 2: Idempotent upsert of categories, products, variants, and images
	const { productBySlug, variantByKey } = await prisma.$transaction(
		async (tx) => {
			const categoryBySlug = new Map<string, string>();
			for (const cat of dataset.categories) {
				const upsertedCat = await tx.category.upsert({
					where: { slug: cat.slug },
					update: {
						nameBn: cat.nameBn,
						nameEn: cat.nameEn,
						description: cat.description,
						imageUrl: cat.imageUrl,
						isActive: true,
						sortOrder: cat.sortOrder,
					},
					create: {
						slug: cat.slug,
						nameBn: cat.nameBn,
						nameEn: cat.nameEn,
						description: cat.description,
						imageUrl: cat.imageUrl,
						isActive: true,
						sortOrder: cat.sortOrder,
					},
				});
				categoryBySlug.set(cat.slug, upsertedCat.id);
			}

			const prodMap = new Map<string, string>();
			const varMap = new Map<string, string>();

			for (const prod of dataset.products) {
				const categoryId = categoryBySlug.get(prod.categorySlug);
				if (!categoryId) {
					throw new Error(`Missing category for slug ${prod.categorySlug}`);
				}
				const prices = prod.variants.map((v) => v.salePrice ?? v.price);
				const basePrice = Math.min(...prod.variants.map((v) => v.price));
				const minSale = Math.min(...prices);
				const effectivePrice = minSale;
				const salePrice = minSale < basePrice ? minSale : null;
				const totalStock = prod.variants.reduce((sum, v) => sum + v.stock, 0);

				const upsertedProd = await tx.product.upsert({
					where: { slug: prod.slug },
					update: {
						categoryId,
						nameBn: prod.nameBn,
						nameEn: prod.nameEn,
						shortDescription: prod.shortDescription,
						description: prod.description,
						origin: prod.origin,
						unitType: prod.unitType,
						unitValue: prod.unitValue,
						basePrice,
						salePrice,
						effectivePrice,
						stock: totalStock,
						lowStockThreshold: prod.lowStockThreshold,
						isActive: true,
						isFeatured: prod.isFeatured,
						sortOrder: prod.sortOrder,
						availabilityStatus: prod.availabilityStatus,
						expectedDeliveryFrom: prod.expectedDeliveryFrom ?? null,
						expectedDeliveryTo: prod.expectedDeliveryTo ?? null,
						preOrderLimit: prod.preOrderLimit ?? null,
						preOrderRemaining: prod.preOrderRemaining ?? null,
						preOrderNote: prod.preOrderNote ?? null,
						preOrderNoteEn: prod.preOrderNoteEn ?? null,
						seasonEndsAt: prod.seasonEndsAt ?? null,
						metaTitle: prod.metaTitle,
						metaDescription: prod.metaDescription,
					},
					create: {
						slug: prod.slug,
						categoryId,
						nameBn: prod.nameBn,
						nameEn: prod.nameEn,
						shortDescription: prod.shortDescription,
						description: prod.description,
						origin: prod.origin,
						unitType: prod.unitType,
						unitValue: prod.unitValue,
						basePrice,
						salePrice,
						effectivePrice,
						stock: totalStock,
						lowStockThreshold: prod.lowStockThreshold,
						isActive: true,
						isFeatured: prod.isFeatured,
						sortOrder: prod.sortOrder,
						availabilityStatus: prod.availabilityStatus,
						expectedDeliveryFrom: prod.expectedDeliveryFrom ?? null,
						expectedDeliveryTo: prod.expectedDeliveryTo ?? null,
						preOrderLimit: prod.preOrderLimit ?? null,
						preOrderRemaining: prod.preOrderRemaining ?? null,
						preOrderNote: prod.preOrderNote ?? null,
						preOrderNoteEn: prod.preOrderNoteEn ?? null,
						seasonEndsAt: prod.seasonEndsAt ?? null,
						metaTitle: prod.metaTitle,
						metaDescription: prod.metaDescription,
					},
				});

				prodMap.set(prod.slug, upsertedProd.id);

				// Sync images idempotently without touching unrelated Cloudinary assets
				await tx.productImage.deleteMany({
					where: { productId: upsertedProd.id },
				});
				await tx.productImage.create({
					data: {
						productId: upsertedProd.id,
						url: prod.imageUrl,
						publicId: null,
						alt: prod.imageAlt,
						sortOrder: 0,
					},
				});

				// Upsert variants by SKU to keep re-runs idempotent & preserve any remaining references
				const targetSkus = new Set(prod.variants.map((v) => v.sku));
				const existingVariants = await tx.productVariant.findMany({
					where: { productId: upsertedProd.id },
				});
				const existingBySku = new Map(
					existingVariants
						.filter((v): v is typeof v & { sku: string } => Boolean(v.sku))
						.map((v) => [v.sku, v]),
				);

				for (const oldVar of existingVariants) {
					if (!oldVar.sku || !targetSkus.has(oldVar.sku)) {
						await tx.productVariant.delete({ where: { id: oldVar.id } });
					}
				}

				for (const v of prod.variants) {
					const matched = existingBySku.get(v.sku);
					if (matched) {
						const updatedVar = await tx.productVariant.update({
							where: { id: matched.id },
							data: {
								sku: v.sku,
								nameBn: v.nameBn,
								nameEn: v.nameEn,
								price: v.price,
								salePrice: v.salePrice,
								stock: v.stock,
								lowStockThreshold: v.lowStockThreshold,
								isActive: true,
								sortOrder: v.sortOrder,
							},
						});
						varMap.set(`${prod.slug}:${v.sku}`, updatedVar.id);
					} else {
						const createdVar = await tx.productVariant.create({
							data: {
								productId: upsertedProd.id,
								sku: v.sku,
								nameBn: v.nameBn,
								nameEn: v.nameEn,
								price: v.price,
								salePrice: v.salePrice,
								stock: v.stock,
								lowStockThreshold: v.lowStockThreshold,
								isActive: true,
								sortOrder: v.sortOrder,
							},
						});
						varMap.set(`${prod.slug}:${v.sku}`, createdVar.id);
					}
				}
			}

			return { productBySlug: prodMap, variantByKey: varMap };
		},
		txOptions,
	);

	// Batch 3: Price tiers, Combo Bundles, Flash Sales, and Buy-X-Get-Y Offers
	await prisma.$transaction(async (tx) => {
		for (const prod of dataset.products) {
			if (!prod.priceTiers?.length) continue;
			const productId = productBySlug.get(prod.slug);
			if (!productId) continue;
			for (const tier of prod.priceTiers) {
				const variantId = variantByKey.get(`${prod.slug}:${tier.variantSku}`);
				if (!variantId) {
					throw new Error(
						`Missing variant ${tier.variantSku} for price tier on ${prod.slug}`,
					);
				}
				await tx.productPriceTier.create({
					data: {
						productId,
						variantId,
						minQty: tier.minQty,
						unitPrice: tier.unitPrice,
						labelBn: tier.labelBn,
						labelEn: tier.labelEn,
						isActive: true,
					},
				});
			}
		}

		const bundleBySlug = new Map<string, string>();
		for (const bundle of dataset.bundles) {
			const createdBundle = await tx.bundle.upsert({
				where: { slug: bundle.slug },
				update: {
					nameBn: bundle.nameBn,
					nameEn: bundle.nameEn,
					descriptionBn: bundle.descriptionBn,
					descriptionEn: bundle.descriptionEn,
					imageUrl: bundle.imageUrl,
					imagePublicId: null,
					bundlePrice: bundle.bundlePrice,
					isActive: bundle.isActive,
					isFeatured: bundle.isFeatured,
					sortOrder: bundle.sortOrder,
					startsAt: bundle.startsAt,
					endsAt: bundle.endsAt,
				},
				create: {
					slug: bundle.slug,
					nameBn: bundle.nameBn,
					nameEn: bundle.nameEn,
					descriptionBn: bundle.descriptionBn,
					descriptionEn: bundle.descriptionEn,
					imageUrl: bundle.imageUrl,
					imagePublicId: null,
					bundlePrice: bundle.bundlePrice,
					isActive: bundle.isActive,
					isFeatured: bundle.isFeatured,
					sortOrder: bundle.sortOrder,
					startsAt: bundle.startsAt,
					endsAt: bundle.endsAt,
				},
			});
			bundleBySlug.set(bundle.slug, createdBundle.id);

			await tx.bundleItem.deleteMany({
				where: { bundleId: createdBundle.id },
			});
			for (const item of bundle.items) {
				const productId = productBySlug.get(item.productSlug);
				const variantId = variantByKey.get(
					`${item.productSlug}:${item.variantSku}`,
				);
				if (!productId || !variantId) {
					throw new Error(
						`Missing item ${item.productSlug}:${item.variantSku} for bundle ${bundle.slug}`,
					);
				}
				await tx.bundleItem.create({
					data: {
						bundleId: createdBundle.id,
						productId,
						variantId,
						quantity: item.quantity,
					},
				});
			}
		}

		for (const fs of dataset.flashSales) {
			const productId = fs.productSlug
				? (productBySlug.get(fs.productSlug) ?? null)
				: null;
			const variantId =
				fs.productSlug && fs.variantSku
					? (variantByKey.get(`${fs.productSlug}:${fs.variantSku}`) ?? null)
					: null;
			const bundleId = fs.bundleSlug
				? (bundleBySlug.get(fs.bundleSlug) ?? null)
				: null;

			await tx.flashSale.create({
				data: {
					titleBn: fs.titleBn,
					titleEn: fs.titleEn,
					badgeTextBn: fs.badgeTextBn,
					badgeTextEn: fs.badgeTextEn,
					productId,
					variantId,
					bundleId,
					discountType: fs.discountType,
					discountValue: fs.discountValue,
					maxQuantity: fs.maxQuantity,
					soldQuantity: fs.soldQuantity,
					startsAt: fs.startsAt,
					endsAt: fs.endsAt,
					isActive: fs.isActive,
					sortOrder: fs.sortOrder,
				},
			});
		}

		for (const offer of dataset.offers) {
			const productId = productBySlug.get(offer.productSlug);
			if (!productId) continue;
			const variantId = offer.variantSku
				? (variantByKey.get(`${offer.productSlug}:${offer.variantSku}`) ?? null)
				: null;
			const existingOffer = await tx.offer.findFirst({
				where: { productId, title: offer.title },
			});
			if (existingOffer) {
				await tx.offer.update({
					where: { id: existingOffer.id },
					data: {
						titleEn: offer.titleEn,
						description: offer.description,
						variantId,
						buyQuantity: offer.buyQuantity,
						freeQuantity: offer.freeQuantity,
						isActive: offer.isActive,
					},
				});
			} else {
				await tx.offer.create({
					data: {
						title: offer.title,
						titleEn: offer.titleEn,
						description: offer.description,
						productId,
						variantId,
						buyQuantity: offer.buyQuantity,
						freeQuantity: offer.freeQuantity,
						isActive: offer.isActive,
					},
				});
			}
		}
	}, txOptions);

	const after = await inspectCurrentCatalogState(dataset);
	console.log("\n=========================================================");
	console.log("RESEED COMPLETED SUCCESSFULLY");
	console.log("Updated DB counts:", after.counts);
	console.log("=========================================================");
}

const isDirectExecution =
	typeof process.argv[1] === "string" &&
	process.argv[1].endsWith("reseed-real-catalog.ts");

if (isDirectExecution) {
	runReseed()
		.catch((err) => {
			console.error("Reseed failed:", err);
			process.exitCode = 1;
		})
		.finally(async () => {
			await prisma.$disconnect();
		});
}
