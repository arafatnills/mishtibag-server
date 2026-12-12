import rateLimit from "express-rate-limit";

export const loginRateLimit = rateLimit({
	windowMs: 2 * 60 * 1000,
	max: 10,
	message: {
		success: false,
		message: "Too many login attempts. Please try again after 2 minutes.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const publicOrderRateLimit = rateLimit({
	windowMs: 5 * 60 * 1000,
	max: 20,
	message: {
		success: false,
		message: "Too many order requests. Please try again in a few minutes.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const couponValidateRateLimit = rateLimit({
	windowMs: 5 * 60 * 1000,
	max: 30,
	message: {
		success: false,
		message: "Too many coupon attempts. Please try again in a few minutes.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const trackOrderRateLimit = rateLimit({
	windowMs: 15 * 60 * 1000,
	max: 10,
	message: {
		success: false,
		message:
			"অনেকবার অর্ডার ট্র্যাক করার চেষ্টা করা হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const contactRateLimit = rateLimit({
	windowMs: 10 * 60 * 1000,
	max: 10,
	message: {
		success: false,
		message: "Too many messages sent. Please try again later.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const whatsappTestRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 5,
	message: {
		success: false,
		message:
			"Too many WhatsApp test alerts. Please wait a minute before trying again.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const telegramTestRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 5,
	message: {
		success: false,
		message:
			"Too many Telegram test alerts. Please wait a minute before trying again.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const metaTrackRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 60,
	message: {
		success: false,
		message: "Too many tracking requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const metaTestRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 5,
	message: {
		success: false,
		message:
			"Too many Meta test events. Please wait a minute before trying again.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const abandonedCartIpRateLimit = rateLimit({
	windowMs: 10 * 60 * 1000,
	max: 20,
	message: {
		success: false,
		message: "Too many abandoned-cart updates. Please try again later.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const abandonedCartTokenRateLimit = rateLimit({
	windowMs: 10 * 60 * 1000,
	max: 20,
	keyGenerator: (req) => String(req.body?.clientToken || "no-token"),
	validate: { keyGeneratorIpFallback: false },
	message: {
		success: false,
		message: "Too many abandoned-cart updates for this session.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const courierActionRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 60,
	message: {
		success: false,
		message: "Too many courier API requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const courierFraudRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 30,
	message: {
		success: false,
		message: "Too many customer risk check requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const adminManualOrderRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 30,
	message: {
		success: false,
		message: "Too many manual order requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const adminCustomerLookupRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 60,
	message: {
		success: false,
		message: "Too many customer lookup requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const courierWebhookRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 240,
	message: {
		success: false,
		message: "Webhook rate limit exceeded.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const summarySendRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 5,
	message: {
		success: false,
		message: "Too many daily summary trigger requests. Please wait a minute.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const reportRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 60,
	message: {
		success: false,
		message: "Too many report requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const exportCsvRateLimit = rateLimit({
	windowMs: 5 * 60 * 1000,
	max: 15,
	message: {
		success: false,
		message: "Too many CSV export requests. Please wait a few minutes.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const backupHeartbeatRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 30,
	message: {
		success: false,
		message: "Too many backup heartbeat requests.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const publicConfigRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 180,
	message: {
		success: false,
		message: "Too many config requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const publicStatusRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 600,
	message: {
		success: false,
		message: "Too many status requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const superAdminActionRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 60,
	message: {
		success: false,
		message: "Too many super-admin requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const superAdminLoginRateLimit = rateLimit({
	windowMs: 5 * 60 * 1000,
	max: 25,
	message: {
		success: false,
		message: "Invalid credentials",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const ogPublicRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 300,
	message: {
		success: false,
		message: "Too many preview requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const notifyRequestIpRateLimit = rateLimit({
	windowMs: 15 * 60 * 1000,
	max: 15,
	message: {
		success: false,
		message: "অনেকবার অনুরোধ পাঠানো হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const notifyRequestPhoneRateLimit = rateLimit({
	windowMs: 60 * 60 * 1000,
	max: 8,
	keyGenerator: (req) => {
		const raw =
			typeof req.body?.phone === "string"
				? req.body.phone.replace(/[^\d]/g, "")
				: "";
		const normalized =
			raw.startsWith("8801") && raw.length === 13 ? raw.slice(2) : raw;
		return normalized ? `notify-phone:${normalized}` : "notify-phone:unknown";
	},
	skip: (req) => typeof req.body?.phone !== "string" || !req.body.phone.trim(),
	validate: { keyGeneratorIpFallback: false },
	message: {
		success: false,
		message:
			"এই নম্বর থেকে অনেকবার অনুরোধ করা হয়েছে। অনুগ্রহ করে ১ ঘণ্টা পর আবার চেষ্টা করুন।",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const searchSuggestRateLimit = rateLimit({
	windowMs: 60 * 1000,
	max: 90,
	message: {
		success: false,
		message: "Too many search requests. Please slow down.",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const qaSubmitRateLimit = rateLimit({
	windowMs: 15 * 60 * 1000,
	max: 6,
	message: {
		success: false,
		message:
			"অনেকবার প্রশ্ন পাঠানো হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const loyaltyCheckRateLimit = rateLimit({
	windowMs: 15 * 60 * 1000,
	max: 20,
	message: {
		success: false,
		message:
			"অনেকবার পয়েন্ট যাচাইয়ের চেষ্টা করা হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।",
	},
	standardHeaders: true,
	legacyHeaders: false,
});

export const loyaltyReferralValidateRateLimit = rateLimit({
	windowMs: 15 * 60 * 1000,
	max: 30,
	message: {
		success: false,
		message:
			"অনেকবার রেফারেল কোড যাচাই করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর চেষ্টা করুন।",
	},
	standardHeaders: true,
	legacyHeaders: false,
});
