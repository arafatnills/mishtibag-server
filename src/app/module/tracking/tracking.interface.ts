export type MetaMirroredEventName =
	| "ViewContent"
	| "AddToCart"
	| "InitiateCheckout"
	| "AddPaymentInfo"
	| "Search";

export type MetaServerEventName = MetaMirroredEventName | "Purchase";

export interface IMetaContentItem {
	id: string;
	quantity: number;
	item_price?: number;
}

export interface IMetaCustomDataInput {
	currency?: "BDT";
	value?: number;
	content_ids?: string[];
	contents?: IMetaContentItem[];
	content_type?: "product";
	content_name?: string;
	num_items?: number;
	search_string?: string;
	order_id?: string;
}

export interface IMetaUserDataInput {
	email?: string | null;
	phone?: string | null;
	firstName?: string | null;
	lastName?: string | null;
	city?: string | null;
	country?: string | null;
	externalId?: string | null;
	clientIpAddress?: string | null;
	clientUserAgent?: string | null;
	fbp?: string | null;
	fbc?: string | null;
}

export interface IMetaEventInput {
	eventName: MetaServerEventName;
	eventId: string;
	eventTime?: number;
	eventSourceUrl?: string | null;
	userData?: IMetaUserDataInput;
	customData?: IMetaCustomDataInput;
}

export interface IMetaRuntimeConfig {
	pixelId: string;
	accessToken: string;
	testEventCode?: string;
	apiVersion?: string;
}

export interface IMetaSendOptions {
	fetchFn?: typeof fetch;
	timeoutMs?: number;
	configOverride?: Partial<IMetaRuntimeConfig>;
}

export interface IMetaSendResult {
	success: boolean;
	httpStatus?: number;
	eventsReceived?: number;
	errorCode?: string;
	errorMessage?: string;
}

export interface IMetaTrackingContext {
	fbp?: string;
	fbc?: string;
	eventSourceUrl?: string;
	consentGiven?: boolean;
}

export interface IRequestMetaContext {
	clientIpAddress?: string;
	clientUserAgent?: string;
	refererUrl?: string;
}
