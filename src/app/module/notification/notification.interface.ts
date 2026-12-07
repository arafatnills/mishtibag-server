export type WhatsAppMode = "text" | "template";

export interface IWhatsAppOrderItemInput {
	productNameBn: string;
	variantName?: string | null;
	quantity: number;
	freeQuantity?: number;
}

export interface IWhatsAppOrderInput {
	id: string;
	orderNumber: string;
	customerName: string;
	phone: string;
	districtName: string;
	thanaName: string;
	subtotal: number;
	discount: number;
	deliveryCharge: number;
	grandTotal: number;
	paymentMethod: "COD" | "BKASH";
	payment?: {
		trxId?: string | null;
	} | null;
	items: IWhatsAppOrderItemInput[];
}

export interface IWhatsAppRuntimeConfig {
	accessToken: string;
	phoneNumberId: string;
	businessAccountId?: string;
	adminNumbers: string[];
	templateName?: string;
	templateLang?: string;
	apiVersion?: string;
}

export interface IWhatsAppSendOptions {
	fetchFn?: typeof fetch;
	timeoutMs?: number;
	configOverride?: Partial<IWhatsAppRuntimeConfig>;
	isTest?: boolean;
}

export interface IWhatsAppSingleResult {
	recipient: string;
	success: boolean;
	httpStatus?: number;
	errorCode?: string;
	errorMessage?: string;
	messageId?: string;
}

export interface IWhatsAppAlertResult {
	success: boolean;
	mode: WhatsAppMode;
	errorCode?: string;
	errorMessage?: string;
	messageId?: string;
	results: IWhatsAppSingleResult[];
}
