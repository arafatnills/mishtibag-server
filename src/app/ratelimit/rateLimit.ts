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
