export type BrandRadius = "sm" | "md" | "lg" | "xl";
export type BrandButtonStyle = "solid" | "outline" | "soft";
export type BrandHeaderStyle = "white" | "tinted";

export interface IBrandThemeInput {
	primary: string;
	primaryHover?: string;
	accent: string;
	background: string;
	surface: string;
	border: string;
	textColor: string;
	mutedText: string;
	danger: string;
	success: string;
}

export interface IBrandDerivedPalette {
	primaryHover: string;
	primaryMid: string;
	secondary: string;
	mintAccent: string;
	headerTint: string;
	accentTint: string;
	dangerTint: string;
	dangerBorder: string;
	textDisabled: string;
	ring: string;
}

export interface IBrandFeatures {
	preOrder: boolean;
	heroBanners: boolean;
	coupons: boolean;
	offers: boolean;
	progressBar: boolean;
	abandonedCart: boolean;
	courierPanel: boolean;
	whatsappAlerts: boolean;
	telegramAlerts: boolean;
	metaTracking: boolean;
	reports: boolean;
	manualOrders: boolean;
	notifyMe: boolean;
	recommendations: boolean;
	productQa: boolean;
	bulkPricing: boolean;
	bundlesFlashSales: boolean;
	giftOption: boolean;
	deliverySlots: boolean;
	loyaltyReferral: boolean;
}

export interface ISiteBrandPayload {
	shopName: string;
	shopNameEn: string;
	tagline: string;
	taglineEn: string;
	logoUrl: string;
	logoAlt: string;
	logoAltEn: string;
	faviconUrl: string;
	ogImageUrl: string;
	phone: string;
	whatsappNumber: string;
	email: string;
	address: string;
	addressEn: string;
	facebookUrl: string;
	instagramUrl: string;
	youtubeUrl: string;
	tiktokUrl: string;
	theme: IBrandThemeInput;
	radius: BrandRadius;
	buttonStyle: BrandButtonStyle;
	headerStyle: BrandHeaderStyle;
	features: IBrandFeatures;
}

export interface IPublicSiteConfig extends ISiteBrandPayload {
	version: number;
	siteEnabled: boolean;
	suspendedTitle: string;
	suspendedTitleEn: string;
	suspendedMessage: string;
	suspendedMessageEn: string;
	suspendedUpdatedAt: string | null;
	derivedTheme: IBrandDerivedPalette;
	publishedAt: string;
}

export const DEFAULT_SITE_SUSPENDED = {
	title: "সাইটটি সাময়িকভাবে বন্ধ আছে",
	titleEn: "Store Temporarily Unavailable",
	message:
		"রক্ষণাবেক্ষণের কাজের জন্য আমাদের স্টোরফ্রন্ট সাময়িকভাবে বন্ধ রাখা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।",
	messageEn:
		"Our storefront is temporarily offline for maintenance. Please check back shortly.",
};

export const DEFAULT_THEME_PALETTE: IBrandThemeInput = {
	primary: "#0A7D35",
	primaryHover: "#076A2C",
	accent: "#F2A516",
	background: "#FFFFFF",
	surface: "#F7FDF6",
	border: "#E4ECE3",
	textColor: "#1B2B1F",
	mutedText: "#5F6B62",
	danger: "#BB020E",
	success: "#0A7D35",
};

export const DEFAULT_BRAND_FEATURES: IBrandFeatures = {
	preOrder: true,
	heroBanners: true,
	coupons: true,
	offers: true,
	progressBar: true,
	abandonedCart: true,
	courierPanel: true,
	whatsappAlerts: true,
	telegramAlerts: true,
	metaTracking: true,
	reports: true,
	manualOrders: true,
	notifyMe: false,
	recommendations: false,
	productQa: false,
	bulkPricing: false,
	bundlesFlashSales: false,
	giftOption: false,
	deliverySlots: false,
	loyaltyReferral: false,
};

export const DEFAULT_SITE_BRAND: ISiteBrandPayload = {
	shopName: "মিষ্টিবাগ",
	shopNameEn: "Mishtibag",
	tagline: "প্রকৃতির আসল স্বাদ, সরাসরি আপনার ঘরে",
	taglineEn: "Pure Goodness, Naturally Yours",
	logoUrl: "/logo.png",
	logoAlt: "মিষ্টিবাগ লোগো",
	logoAltEn: "Mishtibag Logo",
	faviconUrl: "/logo.png",
	ogImageUrl: "/logo.png",
	phone: "01700000000",
	whatsappNumber: "8801700000000",
	email: "hello@mishtibag.com",
	address: "রাজশাহী ও ঢাকা, বাংলাদেশ",
	addressEn: "Rajshahi & Dhaka, Bangladesh",
	facebookUrl: "https://www.facebook.com/mishtibag",
	instagramUrl: "",
	youtubeUrl: "",
	tiktokUrl: "",
	theme: { ...DEFAULT_THEME_PALETTE },
	radius: "lg",
	buttonStyle: "solid",
	headerStyle: "white",
	features: { ...DEFAULT_BRAND_FEATURES },
};

export type FeatureKey = keyof IBrandFeatures;
