import bcrypt from "bcryptjs";
import { Role } from "../../generated/prisma/enums";
import config from "../config";
import { prisma } from "../lib/prisma";

export const seedAdmin = async () => {
	const existing = await prisma.user.findUnique({
		where: { email: config.admin_email },
	});

	if (existing) {
		return;
	}

	const hashedPassword = await bcrypt.hash(
		config.admin_password,
		Number(config.bcrypt_salt_rounds),
	);

	await prisma.user.create({
		data: {
			name: config.admin_name,
			email: config.admin_email,
			password: hashedPassword,
			role: Role.ADMIN,
			needPasswordChange: false,
		},
	});

	console.log(`Admin seeded: ${config.admin_email}`);
};

export const seedSiteSetting = async () => {
	const existing = await prisma.siteSetting.findUnique({
		where: { id: 1 },
		select: { id: true },
	});

	if (existing) {
		return;
	}

	await prisma.siteSetting.create({
		data: {
			id: 1,
			shopName: "Mishtibag",
			tagline: "Pure Goodness, Naturally Yours",
			logoUrl: "/logo.png",
			phone: "01700000000",
			whatsapp: "8801700000000",
			email: "hello@mishtibag.com",
			address: "রাজশাহী ও ঢাকা, বাংলাদেশ",
			facebookUrl: "https://www.facebook.com/mishtibag",
			bkashNumber: "01700000000",
			bkashAccountType: "Personal",
			bkashInstructions:
				"১. আপনার বিকাশ অ্যাপে যান এবং 'Send Money' অপশন সিলেক্ট করুন।\n২. আমাদের বিকাশ নম্বরটি দিন এবং নির্ধারিত পরিমাণ টাকা পাঠান।\n৩. পেমেন্ট সম্পন্ন হলে যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি ও TrxID নিচে লিখুন।",
			codNote: "সারা বাংলাদেশে হোম ডেলিভারি — পণ্য হাতে পেয়ে টাকা পরিশোধ করুন।",
			announcementText:
				"খেজুরের পাটালি গুড় মাত্র ৩৯৯ টাকা/কেজি — ৫ কেজি নিলে ১ কেজি সম্পূর্ণ ফ্রি!",
			announcementActive: true,
			footerText:
				"সরাসরি বাগান ও উৎস থেকে সংগ্রহকৃত ১০০% খাঁটি ও ভেজালমুক্ত আম, খেজুরের গুড় ও প্রাকৃতিক মধু।",
			freeDeliveryThreshold: 3000,
			lowStockThreshold: 10,
			metaTitle: "Mishtibag — Pure Goodness, Naturally Yours",
			metaDescription:
				"সরাসরি উৎস থেকে সংগ্রহকৃত খাঁটি আম, খেজুরের গুড় ও প্রাকৃতিক মধু — সারা বাংলাদেশে হোম ডেলিভারি।",
		},
	});
};
