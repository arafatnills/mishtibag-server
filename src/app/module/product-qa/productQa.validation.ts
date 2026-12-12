import z from "zod";
import { QaStatus } from "../../../generated/prisma/enums";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";

export const CreateProductQuestionZodSchema = z.object({
	productId: z.string().uuid("Invalid productId"),
	customerName: z
		.string()
		.trim()
		.min(2, "নাম কমপক্ষে ২ অক্ষরের হতে হবে")
		.max(80, "নাম সর্বোচ্চ ৮০ অক্ষরের হতে হবে"),
	phone: z.preprocess(
		(val) => {
			if (val === null || val === undefined) return undefined;
			if (typeof val === "string") {
				const t = val.trim();
				return t === "" ? undefined : normalizeBdPhone(t);
			}
			return val;
		},
		z
			.string()
			.refine((val) => BD_PHONE_REGEX.test(val), {
				message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন 017XXXXXXXX)",
			})
			.optional(),
	),
	question: z
		.string()
		.trim()
		.min(5, "প্রশ্ন কমপক্ষে ৫ অক্ষরের হতে হবে")
		.max(600, "প্রশ্ন সর্বোচ্চ ৬০০ অক্ষরের হতে হবে"),
	// Honeypot field — must stay empty for human submissions
	website: z.string().max(200).optional(),
});

export const PublicProductQaQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(30).default(10),
});

export const AdminQaListQueryZodSchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	status: z.enum(QaStatus).optional(),
	answered: z.enum(["yes", "no"]).optional(),
	productId: z.string().uuid().optional(),
	search: z.string().trim().max(80).optional(),
});

export const AnswerProductQuestionZodSchema = z.object({
	answer: z
		.string()
		.trim()
		.min(2, "উত্তর কমপক্ষে ২ অক্ষরের হতে হবে")
		.max(1500, "উত্তর সর্বোচ্চ ১৫০০ অক্ষরের হতে হবে"),
	approve: z.boolean().default(true),
});

export const UpdateProductQuestionAdminZodSchema = z.object({
	question: z.string().trim().min(5).max(600).optional(),
	answer: z.preprocess(
		(val) => (val === "" ? null : val),
		z.string().trim().max(1500).nullable().optional(),
	),
	status: z.enum(QaStatus).optional(),
	isActive: z.boolean().optional(),
});

export const UpdateQaSettingsZodSchema = z.object({
	qaAutoApprove: z.boolean().optional(),
	qaTelegramAlert: z.boolean().optional(),
	qaBlockedWords: z.preprocess(
		(val) =>
			Array.isArray(val)
				? val
						.map((w) => String(w).trim())
						.filter(Boolean)
						.join(", ")
				: val,
		z.string().max(2000).optional(),
	),
});

export const ProductQaValidation = {
	CreateProductQuestionZodSchema,
	PublicProductQaQueryZodSchema,
	AdminQaListQueryZodSchema,
	AnswerProductQuestionZodSchema,
	UpdateProductQuestionAdminZodSchema,
	UpdateQaSettingsZodSchema,
};
