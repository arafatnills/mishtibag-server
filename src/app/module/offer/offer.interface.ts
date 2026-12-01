export interface ICreateOfferPayload {
	title: string;
	titleEn?: string;
	description?: string;
	buyQuantity: number;
	freeQuantity: number;
	startsAt?: Date | null;
	endsAt?: Date | null;
	isActive?: boolean;
	productId: string;
	variantId?: string | null;
}

export interface IUpdateOfferPayload extends Partial<ICreateOfferPayload> {}
