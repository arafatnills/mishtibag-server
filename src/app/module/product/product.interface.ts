import type z from "zod";
import type { IQuery } from "../../interfaces";
import type {
	CreateProductZodSchema,
	UpdateProductZodSchema,
	VariantInputZodSchema,
} from "./product.validation";

export type IVariantInput = z.infer<typeof VariantInputZodSchema>;
export type ICreateProductPayload = z.infer<typeof CreateProductZodSchema>;
export type IUpdateProductPayload = z.infer<typeof UpdateProductZodSchema>;

export interface IProductQuery extends IQuery {
	search?: string;
	category?: string;
	minPrice?: string;
	maxPrice?: string;
	inStock?: string;
	hasOffer?: string;
	featured?: string;
	availability?: string;
	sort?: string;
	isActive?: string;
}
