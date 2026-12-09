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
	orderSource?: "WEBSITE" | "FACEBOOK" | "WHATSAPP" | "PHONE" | "OTHER";
	isPreOrder?: boolean;
	expectedDeliveryFrom?: Date | string | null;
	expectedDeliveryTo?: Date | string | null;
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

export type INotificationOrderItemInput = IWhatsAppOrderItemInput;
export type INotificationOrderInput = IWhatsAppOrderInput;

export interface ITelegramRuntimeConfig {
	botToken: string;
	chatIds: string[];
	apiBase: string;
	clientUrl?: string;
}

export interface ITelegramSendOptions {
	fetchFn?: typeof fetch;
	timeoutMs?: number;
	configOverride?: Partial<ITelegramRuntimeConfig>;
	isTest?: boolean;
}

export interface ITelegramSingleResult {
	chatId: string;
	success: boolean;
	httpStatus?: number;
	errorCode?: string;
	errorMessage?: string;
	messageId?: string;
}

export interface ITelegramAlertResult {
	success: boolean;
	errorCode?: string;
	errorMessage?: string;
	messageId?: string;
	results: ITelegramSingleResult[];
}
