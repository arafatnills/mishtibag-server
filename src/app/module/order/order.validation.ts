import z from "zod";
import {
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

export const CreateOrderZodSchema = z.object({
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
	items: z
		.array(
			z.object({
				productId: z.string().uuid("Invalid productId"),
				variantId: z.string().uuid().nullable().optional(),
				quantity: z.number().int().min(1, "Quantity must be at least 1"),
			}),
		)
		.min(1, "অর্ডারে কমপক্ষে একটি পণ্য থাকতে হবে"),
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

export const OrderValidation = {
	CreateOrderZodSchema,
	TrackOrderQueryZodSchema,
	UpdateOrderStatusZodSchema,
	UpdateOrderPaymentStatusZodSchema,
};
