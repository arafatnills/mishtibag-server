import type {
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";
import type { IQuery } from "../../interfaces";

export interface ICreateOrderItemInput {
	productId: string;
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
}

export interface IOrderQuery extends IQuery {
	orderStatus?: OrderStatus;
	paymentStatus?: PaymentStatus;
	paymentMethod?: PaymentMethod;
	districtId?: string;
	isPreOrder?: string;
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
