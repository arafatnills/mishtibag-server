import z from "zod";
import { BD_PHONE_REGEX, normalizeBdPhone } from "../../utils/helpers";
import { nullableString } from "../../utils/zodHelpers";

export const LoginZodSchema = z.object({
	email: z.email("Valid email is required").trim().toLowerCase(),
	password: z.string().min(6, "Password must be at least 6 characters"),
	totpCode: z.string().trim().optional(),
});

export const ChangePasswordZodSchema = z.object({
	currentPassword: z.string().min(1, "Current password is required"),
	newPassword: z
		.string()
		.min(8, "New password must be at least 8 characters long")
		.regex(/[a-z]/, "Password must contain at least 1 lowercase letter")
		.regex(/[A-Z]/, "Password must contain at least 1 uppercase letter")
		.regex(/[0-9]/, "Password must contain at least 1 number"),
});

export const UpdateProfileZodSchema = z.object({
	name: z.preprocess(
		(val) => (val === null || val === "" ? undefined : val),
		z.string().trim().min(2, "Name must be at least 2 characters").optional(),
	),
	phone: nullableString()
		.transform((val) => {
			if (val === undefined || val === null) return val;
			return normalizeBdPhone(val);
		})
		.refine(
			(val) => val === undefined || val === null || BD_PHONE_REGEX.test(val),
			{
				message: "Invalid Bangladeshi phone number (01XXXXXXXXX)",
			},
		),
});

export const AuthValidation = {
	LoginZodSchema,
	ChangePasswordZodSchema,
	UpdateProfileZodSchema,
};
