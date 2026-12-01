import type {
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";
import type { IQuery } from "../../interfaces";

export interface IPaymentInitContext {
	orderId: string;
	orderNumber: string;
	amount: number;
	senderNumber?: string;
	trxId?: string;
}

export interface IPaymentInitResult {
	method: PaymentMethod;
	provider: string;
	status: PaymentStatus;
	amount: number;
	senderNumber?: string;
	trxId?: string;
}

export interface IPaymentProvider {
	readonly providerName: string;
	preparePayment(ctx: IPaymentInitContext): Promise<IPaymentInitResult>;
}

export interface IVerifyBkashPayload {
	status: "PAID" | "FAILED";
	note?: string;
}

export interface IPaymentQuery extends IQuery {
	status?: PaymentStatus;
	method?: PaymentMethod;
}
