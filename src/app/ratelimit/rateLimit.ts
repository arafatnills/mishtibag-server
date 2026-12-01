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
