import z from "zod";
import { nullableString } from "../../utils/zodHelpers";

export const VerifyBkashZodSchema = z.object({
	status: z.enum(["PAID", "FAILED"]),
	note: nullableString(),
});

export const PaymentValidation = {
	VerifyBkashZodSchema,
};
