import type z from "zod";
import type {
	CreateCategoryZodSchema,
	UpdateCategoryZodSchema,
} from "./category.validation";

export type ICreateCategoryPayload = z.infer<typeof CreateCategoryZodSchema>;
export type IUpdateCategoryPayload = z.infer<typeof UpdateCategoryZodSchema>;
