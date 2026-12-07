import type { NextFunction, Request, Response } from "express";
import type z from "zod";
import { catchAsync } from "../utils/catchAsync";
import { toValidationError } from "../utils/zodHelpers";

export const validateRequest = (zodSchema: z.ZodTypeAny) => {
	return catchAsync((req: Request, _res: Response, next: NextFunction) => {
		const payload = req.body ?? {};
		const result = zodSchema.safeParse(payload);

		if (!result.success) {
			throw toValidationError(result.error);
		}

		req.body = result.data;
		next();
	});
};
