import z from "zod";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";

export const CreateContactZodSchema = z.object({
	name: z.string().trim().min(2, "আপনার নাম লিখুন"),
	phone: z
		.string()
		.trim()
		.transform(normalizeBdPhone)
		.refine((val) => BD_PHONE_REGEX.test(val), {
			message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন",
		}),
	email: z.email("সঠিক ইমেইল দিন").trim().optional().or(z.literal("")),
	subject: z.string().trim().optional(),
	message: z.string().trim().min(5, "বার্তা কমপক্ষে ৫ অক্ষরের হতে হবে"),
});

export const ContactValidation = {
	CreateContactZodSchema,
};
