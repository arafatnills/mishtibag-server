import type {
	OrderStatus,
	PaymentMethod,
	PaymentStatus,
} from "../../../generated/prisma/enums";

export interface ISteadfastRuntimeConfig {
	baseUrl: string;
	apiKey: string;
	secretKey: string;
	webhookToken: string;
	timeoutMs: number;
	retryDelayMs?: number;
}

export interface ISteadfastClientResult<T = unknown> {
	ok: boolean;
	httpStatus: number;
	data: T | null;
	errorCode?: string;
	errorMessage?: string;
	retryAfterSec?: number;
}

export interface ISteadfastBookingPayload {
	invoice: string;
	recipient_name: string;
	recipient_phone: string;
	recipient_address: string;
	cod_amount: number;
	note?: string;
}

export interface ISteadfastConsignment {
	consignment_id?: number | string;
	invoice?: string;
	tracking_code?: string;
	recipient_name?: string;
	recipient_phone?: string;
	recipient_address?: string;
	cod_amount?: number;
	status?: string;
	delivery_status?: string;
	note?: string;
	created_at?: string;
	updated_at?: string;
}

export interface ISteadfastStatusResult {
	status?: number;
	delivery_status?: string;
	consignment_id?: number | string;
	invoice?: string;
	tracking_code?: string;
	cod_amount?: number;
	return_status?: string | null;
	updated_at?: string;
	message?: string;
	[key: string]: unknown;
}

export interface ISteadfastOrderInput {
	id: string;
	orderNumber: string;
	customerName: string;
	phone: string;
	address: string;
	districtName: string;
	thanaName: string;
	grandTotal: number;
	paymentMethod: PaymentMethod;
	paymentStatus: PaymentStatus;
	orderStatus: OrderStatus;
	deliveryNote?: string | null;
	isPreOrder?: boolean;
	expectedDeliveryFrom?: Date | string | null;
	expectedDeliveryTo?: Date | string | null;
	consignmentId?: string | null;
	isGift?: boolean;
	giftWrapSelected?: boolean;
	giftMessage?: string | null;
	giftRecipientName?: string | null;
	giftRecipientPhone?: string | null;
	giftRecipientAddress?: string | null;
	giftRecipientDistrictName?: string | null;
	giftRecipientThanaName?: string | null;
	preferredDeliveryDate?: string | null;
	deliverySlotLabel?: string | null;
}

export interface IMappedCourierOutcome {
	normalizedStatus: string;
	targetOrderStatus: OrderStatus | null;
	targetPaymentStatus: PaymentStatus | null;
	needsAttention: boolean;
	isPartialDelivery: boolean;
	isApprovalPending: boolean;
	isReturned: boolean;
	labelBn: string;
	labelEn: string;
	publicStage:
		| "BOOKED"
		| "IN_TRANSIT"
		| "OUT_FOR_UPDATE"
		| "ON_HOLD"
		| "DELIVERED"
		| "RETURNING"
		| "RETURNED"
		| "ISSUE";
	publicLabelBn: string;
	publicLabelEn: string;
	shouldNotifyAttentionTelegram: boolean;
}

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "UNKNOWN";

export interface ITrackingStepNormalized {
	status: string;
	message: string;
	timestamp: string | null;
	trackingType?: number | null;
}

export interface ICustomerRiskResult {
	phone: string;
	riskLevel: RiskLevel;
	totalParcels: number | null;
	deliveredCount: number | null;
	cancelledCount: number | null;
	successRate: number | null;
	scoringDisabled?: boolean;
	rawResponse: unknown;
	cached: boolean;
	fetchedAt: string;
	unavailableReason?: string;
}

export interface IParsedSteadfastWebhook {
	kind: "DELIVERY_STATUS" | "RETURN_EVENT" | "PAYOUT_EVENT" | "UNKNOWN";
	invoice?: string;
	consignmentId?: string;
	trackingCode?: string;
	courierStatus?: string;
	returnStatus?: string;
	notificationType?: string;
	message?: string;
	codAmount?: number;
	eventTime?: Date;
	eventKey: string;
}
