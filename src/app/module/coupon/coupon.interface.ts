import type { DiscountType } from "../../../generated/prisma/enums";

export interface ICreateCouponPayload {
	code: string;
	description?: string;
	discountType: DiscountType;
	discountValue: number;
	minOrderAmount?: number;
	maxDiscountAmount?: number | null;
	usageLimit?: number | null;
	startsAt?: Date | null;
	endsAt?: Date | null;
	isActive?: boolean;
}

export interface IUpdateCouponPayload extends Partial<ICreateCouponPayload> {}

export interface IValidateCouponPayload {
	code: string;
	subtotal: number;
}
