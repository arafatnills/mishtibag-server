import z from "zod";

export const VerifyBkashZodSchema = z.object({
	status: z.enum(["PAID", "FAILED"]),
	note: z.string().trim().optional(),
});

export const PaymentValidation = {
	VerifyBkashZodSchema,
};
