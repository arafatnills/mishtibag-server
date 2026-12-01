import type { UnitType } from "../../../generated/prisma/enums";
import type { IQuery } from "../../interfaces";

export interface IVariantInput {
	id?: string;
	nameBn: string;
	nameEn?: string;
	sku?: string;
	price: number;
	salePrice?: number | null;
	stock: number;
	isActive?: boolean;
	sortOrder?: number;
}

export interface ICreateProductPayload {
	nameBn: string;
	nameEn: string;
	slug?: string;
	shortDescription?: string;
	description?: string;
	origin?: string;
	unitType?: UnitType;
	unitValue?: number;
	basePrice: number;
	salePrice?: number | null;
	stock?: number;
	isActive?: boolean;
	isFeatured?: boolean;
	sortOrder?: number;
	metaTitle?: string;
	metaDescription?: string;
	categoryId: string;
	imageUrls?: string[];
	variants?: IVariantInput[];
}

export interface IUpdateProductPayload extends Partial<ICreateProductPayload> {}

export interface IProductQuery extends IQuery {
	search?: string;
	category?: string;
	minPrice?: string;
	maxPrice?: string;
	inStock?: string;
	hasOffer?: string;
	featured?: string;
	sort?: string;
	isActive?: string;
}
