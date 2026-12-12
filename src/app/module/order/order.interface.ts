import type {
	OrderSource,
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";
import type { IQuery } from "../../interfaces";

export interface ICreateOrderItemInput {
	productId?: string | null;
	bundleId?: string | null;
	variantId?: string | null;
	quantity: number;
}

export interface ICreateOrderPayload {
	customerName: string;
	phone: string;
	email?: string;
	address: string;
	districtId: number;
	thanaId: number;
	deliveryNote?: string;
	couponCode?: string;
	paymentMethod: PaymentMethod;
	bkashSenderNumber?: string;
	bkashTrxId?: string;
	abandonedCartToken?: string;
	metaTracking?: {
		fbp?: string;
		fbc?: string;
		eventSourceUrl?: string;
		consentGiven?: boolean;
	};
	items: ICreateOrderItemInput[];
	isGift?: boolean;
	giftMessage?: string;
	giftHidePrices?: boolean;
	giftWrapSelected?: boolean;
	giftRecipientName?: string;
	giftRecipientPhone?: string;
	giftRecipientAddress?: string;
	giftRecipientDistrictId?: number;
	giftRecipientThanaId?: number;
	preferredDeliveryDate?: string;
	deliverySlotId?: string;
	redeemPoints?: number;
	loyaltyVerifyOrderNumber?: string;
	referralCode?: string;
}

export interface IManualOrderPreviewPayload {
	districtId: number;
	thanaId: number;
	couponCode?: string;
	deliveryChargeOverride?: number | null;
	items: ICreateOrderItemInput[];
	isGift?: boolean;
	giftWrapSelected?: boolean;
	giftRecipientDistrictId?: number;
	giftRecipientThanaId?: number;
	customerPhone?: string;
	redeemPoints?: number;
	referralCode?: string;
}

export interface ICreateManualOrderPayload {
	customerName: string;
	phone: string;
	email?: string;
	address: string;
	districtId: number;
	thanaId: number;
	deliveryNote?: string;
	couponCode?: string;
	paymentMethod: PaymentMethod;
	paymentStatus?: PaymentStatus;
	bkashSenderNumber?: string;
	bkashTrxId?: string;
	orderSource: Exclude<OrderSource, "WEBSITE">;
	orderStatus?: "PENDING" | "CONFIRMED";
	adminNote?: string;
	deliveryChargeOverride?: number | null;
	deliveryOverrideReason?: string;
	items: ICreateOrderItemInput[];
	isGift?: boolean;
	giftMessage?: string;
	giftHidePrices?: boolean;
	giftWrapSelected?: boolean;
	giftRecipientName?: string;
	giftRecipientPhone?: string;
	giftRecipientAddress?: string;
	giftRecipientDistrictId?: number;
	giftRecipientThanaId?: number;
	preferredDeliveryDate?: string;
	deliverySlotId?: string;
	redeemPoints?: number;
	referralCode?: string;
}

export interface IOrderQuery extends IQuery {
	orderStatus?: OrderStatus;
	paymentStatus?: PaymentStatus;
	paymentMethod?: PaymentMethod;
	orderSource?: OrderSource;
	districtId?: string;
	isPreOrder?: string;
	isGift?: string;
	preferredDeliveryDate?: string;
	deliverySlotId?: string;
	tomorrow?: string;
	courierStatus?: string;
	courierBooked?: string;
	courierAttention?: string;
	startDate?: string;
	endDate?: string;
	search?: string;
}

export interface ITrackOrderQuery {
	orderNumber?: string;
	phone?: string;
	page: number;
	limit: number;
}

export interface IUpdateOrderStatusPayload {
	orderStatus: OrderStatus;
	note?: string;
}

export interface IUpdateOrderPaymentStatusPayload {
	paymentStatus: PaymentStatus;
	note?: string;
}
