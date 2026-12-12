import z from "zod";
import {
	OrderSource,
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";

export const normalizeOrderNumber = (raw: string): string => {
	const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
	const match = /^MB-?(\d{4})-?(\d{1,6})$/.exec(cleaned);
	if (match) {
		return `MB-${match[1]}-${match[2].padStart(6, "0")}`;
	}
	return cleaned;
};

const optionalPositiveInt = () =>
	z.preprocess((val) => {
		if (val === "" || val === null || val === undefined) return undefined;
		const num = Number(val);
		return Number.isNaN(num) || num <= 0 ? undefined : num;
	}, z.coerce.number().int().positive().optional());

const GiftFieldsShape = {
	isGift: z.boolean().optional().default(false),
	giftMessage: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z.string().trim().max(300, "গিফট বার্তা সর্বোচ্চ ৩০০ অক্ষরের হতে পারে").optional(),
	),
	giftHidePrices: z.boolean().optional().default(false),
	giftWrapSelected: z.boolean().optional().default(false),
	giftRecipientName: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z.string().trim().max(100).optional(),
	),
	giftRecipientPhone: z.preprocess(
		(val) => {
			if (val === null || val === undefined) return undefined;
			if (typeof val === "string") {
				const t = val.trim();
				return t === "" ? undefined : normalizeBdPhone(t);
			}
			return val;
		},
		z.string().optional(),
	),
	giftRecipientAddress: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z.string().trim().max(400).optional(),
	),
	giftRecipientDistrictId: optionalPositiveInt(),
	giftRecipientThanaId: optionalPositiveInt(),
	preferredDeliveryDate: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z
			.string()
			.trim()
			.regex(/^\d{4}-\d{2}-\d{2}$/, "সঠিক তারিখ দিন (YYYY-MM-DD)")
			.optional(),
	),
	deliverySlotId: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z.string().uuid("সঠিক ডেলিভারি স্লট নির্বাচন করুন").optional(),
	),
};

function validateGiftOrderFields(
	data: {
		isGift?: boolean;
		giftRecipientName?: string;
		giftRecipientPhone?: string;
		giftRecipientAddress?: string;
		giftRecipientDistrictId?: number;
		giftRecipientThanaId?: number;
	},
	ctx: z.RefinementCtx,
) {
	if (!data.isGift) return;
	if (!data.giftRecipientName || data.giftRecipientName.trim().length < 2) {
		ctx.addIssue({
			code: "custom",
			path: ["giftRecipientName"],
			message: "প্রাপকের নাম কমপক্ষে ২ অক্ষরের হতে হবে",
		});
	}
	if (
		!data.giftRecipientPhone ||
		!BD_PHONE_REGEX.test(data.giftRecipientPhone)
	) {
		ctx.addIssue({
			code: "custom",
			path: ["giftRecipientPhone"],
			message: "প্রাপকের সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন",
		});
	}
	if (
		!data.giftRecipientAddress ||
		data.giftRecipientAddress.trim().length < 5
	) {
		ctx.addIssue({
			code: "custom",
			path: ["giftRecipientAddress"],
			message: "প্রাপকের বিস্তারিত ঠিকানা লিখুন",
		});
	}
	if (!data.giftRecipientDistrictId) {
		ctx.addIssue({
			code: "custom",
			path: ["giftRecipientDistrictId"],
			message: "প্রাপকের জেলা নির্বাচন করুন",
		});
	}
	if (!data.giftRecipientThanaId) {
		ctx.addIssue({
			code: "custom",
			path: ["giftRecipientThanaId"],
			message: "প্রাপকের থানা/উপজেলা নির্বাচন করুন",
		});
	}
}

export const CreateOrderZodSchema = z
	.object({
		customerName: z.string().trim().min(2, "গ্রাহকের নাম কমপক্ষে ২ অক্ষরের হতে হবে"),
		phone: z
			.string()
			.trim()
			.transform(normalizeBdPhone)
			.refine((val) => BD_PHONE_REGEX.test(val), {
				message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)",
			}),
		email: z.email("সঠিক ইমেইল দিন").trim().optional().or(z.literal("")),
		address: z.string().trim().min(5, "বিস্তারিত ঠিকানা লিখুন"),
		districtId: z.number().int().positive("জেলা নির্বাচন করুন"),
		thanaId: z.number().int().positive("থানা/উপজেলা নির্বাচন করুন"),
		deliveryNote: z.string().trim().optional(),
		couponCode: z
			.string()
			.trim()
			.transform((v) => v.toUpperCase())
			.optional(),
		paymentMethod: z.enum(PaymentMethod),
		bkashSenderNumber: z.string().trim().optional(),
		bkashTrxId: z.string().trim().optional(),
		abandonedCartToken: z.string().trim().max(80).optional(),
		metaTracking: z
			.object({
				fbp: z.string().trim().max(200).optional(),
				fbc: z.string().trim().max(200).optional(),
				eventSourceUrl: z.string().trim().max(500).optional(),
				consentGiven: z.boolean().optional(),
			})
			.optional(),
		...GiftFieldsShape,
		redeemPoints: z.coerce.number().int().min(0).max(1000000).optional(),
		loyaltyVerifyOrderNumber: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z
				.string()
				.trim()
				.transform(normalizeOrderNumber)
				.refine((v) => /^MB-\d{4}-\d{6}$/.test(v), {
					message: "সঠিক অর্ডার নম্বর দিন (যেমন: MB-2026-000001)",
				})
				.optional(),
		),
		referralCode: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z
				.string()
				.trim()
				.min(4, "সঠিক রেফারেল কোড দিন")
				.max(24)
				.transform((v) => v.toUpperCase())
				.optional(),
		),
		items: z
			.array(
				z
					.object({
						productId: z.string().uuid("Invalid productId").optional(),
						bundleId: z.string().uuid("Invalid bundleId").optional(),
						variantId: z.string().uuid().nullable().optional(),
						quantity: z.number().int().min(1, "Quantity must be at least 1"),
					})
					.superRefine((val, ctx) => {
						const hasProd = Boolean(val.productId);
						const hasBundle = Boolean(val.bundleId);
						if (hasProd === hasBundle) {
							ctx.addIssue({
								code: "custom",
								message: "প্রতিটি আইটেমে পণ্য অথবা বান্ডেল নির্বাচন করতে হবে",
							});
						}
					}),
			)
			.min(1, "অর্ডারে কমপক্ষে একটি পণ্য থাকতে হবে"),
	})
	.superRefine((data, ctx) => {
		if (
			(data.redeemPoints ?? 0) > 0 &&
			!data.loyaltyVerifyOrderNumber?.trim()
		) {
			ctx.addIssue({
				code: "custom",
				path: ["loyaltyVerifyOrderNumber"],
				message: "পয়েন্ট রিডিম করতে আপনার একটি পূর্ববর্তী অর্ডার নম্বর দিন",
			});
		}
		validateGiftOrderFields(data, ctx);
	});

export const TrackOrderQueryZodSchema = z
	.object({
		orderNumber: z
			.string()
			.trim()
			.optional()
			.transform((v) => (v ? normalizeOrderNumber(v) : undefined)),
		phone: z
			.string()
			.trim()
			.optional()
			.transform((v) => (v ? normalizeBdPhone(v) : undefined)),
		page: z.coerce.number().int().min(1).default(1),
		limit: z.coerce.number().int().min(1).max(20).default(20),
	})
	.superRefine((data, ctx) => {
		if (!data.orderNumber && !data.phone) {
			ctx.addIssue({
				code: "custom",
				message: "অর্ডার আইডি অথবা ফোন নম্বর — যেকোনো একটি দিন",
			});
		}
		if (data.phone && !BD_PHONE_REGEX.test(data.phone)) {
			ctx.addIssue({
				code: "custom",
				path: ["phone"],
				message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)",
			});
		}
		if (data.orderNumber && !/^MB-\d{4}-\d{6}$/.test(data.orderNumber)) {
			ctx.addIssue({
				code: "custom",
				path: ["orderNumber"],
				message: "সঠিক অর্ডার আইডি দিন (যেমন: MB-2026-000001)",
			});
		}
	});

export const UpdateOrderStatusZodSchema = z.object({
	orderStatus: z.enum(OrderStatus),
	note: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z.string().trim().optional(),
	),
});

export const UpdateOrderPaymentStatusZodSchema = z.object({
	paymentStatus: z.enum(PaymentStatus),
	note: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z.string().trim().optional(),
	),
});

export const TrackOrderStepsQueryZodSchema = z.object({
	orderNumber: z
		.string()
		.trim()
		.transform(normalizeOrderNumber)
		.refine((v) => /^MB-\d{4}-\d{6}$/.test(v), {
			message: "সঠিক অর্ডার আইডি দিন (যেমন: MB-2026-000001)",
		}),
	phone: z
		.string()
		.trim()
		.optional()
		.transform((v) => (v ? normalizeBdPhone(v) : undefined))
		.refine((v) => !v || BD_PHONE_REGEX.test(v), {
			message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন",
		}),
});

const OrderItemInputZodSchema = z
	.object({
		productId: z.string().uuid("Invalid productId").optional(),
		bundleId: z.string().uuid("Invalid bundleId").optional(),
		variantId: z.string().uuid().nullable().optional(),
		quantity: z.number().int().min(1, "Quantity must be at least 1"),
	})
	.superRefine((val, ctx) => {
		const hasProd = Boolean(val.productId);
		const hasBundle = Boolean(val.bundleId);
		if (hasProd === hasBundle) {
			ctx.addIssue({
				code: "custom",
				message: "প্রতিটি আইটেমে পণ্য অথবা বান্ডেল নির্বাচন করতে হবে",
			});
		}
	});

export const ManualOrderPreviewZodSchema = z.object({
	districtId: z.number().int().positive("জেলা নির্বাচন করুন"),
	thanaId: z.number().int().positive("থানা/উপজেলা নির্বাচন করুন"),
	couponCode: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z
			.string()
			.trim()
			.transform((v) => v.toUpperCase())
			.optional(),
	),
	deliveryChargeOverride: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z.coerce.number().int().min(0, "ডেলিভারি চার্জ ০ বা বেশি হতে হবে").optional(),
	),
	isGift: z.boolean().optional().default(false),
	giftWrapSelected: z.boolean().optional().default(false),
	giftRecipientDistrictId: optionalPositiveInt(),
	giftRecipientThanaId: optionalPositiveInt(),
	customerPhone: z.preprocess(
		(val) => {
			if (val === null || val === undefined) return undefined;
			if (typeof val === "string") {
				const t = val.trim();
				return t === "" ? undefined : normalizeBdPhone(t);
			}
			return val;
		},
		z.string().optional(),
	),
	redeemPoints: z.coerce.number().int().min(0).max(1000000).optional(),
	referralCode: z.preprocess(
		(val) => (val === "" || val === null ? undefined : val),
		z
			.string()
			.trim()
			.min(4)
			.max(24)
			.transform((v) => v.toUpperCase())
			.optional(),
	),
	items: z
		.array(OrderItemInputZodSchema)
		.min(1, "অর্ডারে কমপক্ষে একটি পণ্য থাকতে হবে"),
});

export const CreateManualOrderZodSchema = z
	.object({
		customerName: z.string().trim().min(2, "গ্রাহকের নাম কমপক্ষে ২ অক্ষরের হতে হবে"),
		phone: z
			.string()
			.trim()
			.transform(normalizeBdPhone)
			.refine((val) => BD_PHONE_REGEX.test(val), {
				message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)",
			}),
		email: z.email("সঠিক ইমেইল দিন").trim().optional().or(z.literal("")),
		address: z.string().trim().min(5, "বিস্তারিত ঠিকানা লিখুন"),
		districtId: z.number().int().positive("জেলা নির্বাচন করুন"),
		thanaId: z.number().int().positive("থানা/উপজেলা নির্বাচন করুন"),
		deliveryNote: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z.string().trim().max(500).optional(),
		),
		couponCode: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z
				.string()
				.trim()
				.transform((v) => v.toUpperCase())
				.optional(),
		),
		paymentMethod: z.enum(PaymentMethod),
		paymentStatus: z.enum(PaymentStatus).optional(),
		bkashSenderNumber: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z.string().trim().optional(),
		),
		bkashTrxId: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z.string().trim().optional(),
		),
		orderSource: z.enum([
			OrderSource.FACEBOOK,
			OrderSource.WHATSAPP,
			OrderSource.PHONE,
			OrderSource.OTHER,
		]),
		orderStatus: z
			.enum([OrderStatus.PENDING, OrderStatus.CONFIRMED])
			.default(OrderStatus.CONFIRMED),
		adminNote: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z.string().trim().max(1000).optional(),
		),
		deliveryChargeOverride: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z.coerce
				.number()
				.int()
				.min(0, "ডেলিভারি চার্জ ০ বা তার বেশি হতে হবে")
				.max(100000)
				.optional(),
		),
		deliveryOverrideReason: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z.string().trim().max(300).optional(),
		),
		...GiftFieldsShape,
		redeemPoints: z.coerce.number().int().min(0).max(1000000).optional(),
		referralCode: z.preprocess(
			(val) => (val === "" || val === null ? undefined : val),
			z
				.string()
				.trim()
				.min(4)
				.max(24)
				.transform((v) => v.toUpperCase())
				.optional(),
		),
		items: z
			.array(OrderItemInputZodSchema)
			.min(1, "অর্ডারে কমপক্ষে একটি পণ্য থাকতে হবে"),
	})
	.superRefine((data, ctx) => {
		if (
			data.deliveryChargeOverride !== undefined &&
			!data.deliveryOverrideReason?.trim()
		) {
			ctx.addIssue({
				code: "custom",
				path: ["deliveryOverrideReason"],
				message: "ডেলিভারি চার্জ পরিবর্তন করলে কারণ উল্লেখ করা আবশ্যক",
			});
		}
		validateGiftOrderFields(data, ctx);
	});

export const OrderValidation = {
	CreateOrderZodSchema,
	ManualOrderPreviewZodSchema,
	CreateManualOrderZodSchema,
	TrackOrderQueryZodSchema,
	TrackOrderStepsQueryZodSchema,
	UpdateOrderStatusZodSchema,
	UpdateOrderPaymentStatusZodSchema,
};
