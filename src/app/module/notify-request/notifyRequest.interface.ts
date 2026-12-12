import type {
	NotifyChannel,
	NotifyRequestStatus,
} from "../../../generated/prisma/enums";

export interface ICreateNotifyRequestPayload {
	productId: string;
	variantId?: string | null;
	phone: string;
	name?: string | null;
	channel?: NotifyChannel;
	language?: "bn" | "en";
}

export interface IAdminNotifyQuery {
	page?: string | number;
	limit?: string | number;
	productId?: string;
	status?: NotifyRequestStatus | "ALL";
	channel?: NotifyChannel | "ALL";
	search?: string;
	dateFrom?: string;
	dateTo?: string;
}

export interface IAdminNotifySummaryQuery {
	page?: string | number;
	limit?: string | number;
	status?: "PENDING" | "ALL";
	search?: string;
}

export interface INotifyProductCustomersPayload {
	variantId?: string | null;
	sendWhatsapp?: boolean;
}

export interface IUpdateNotifyRequestStatusPayload {
	status: NotifyRequestStatus;
}

export interface IUpdateNotifySettingsPayload {
	notifyAllowOutOfStock?: boolean;
	notifyTemplateBn?: string;
	notifyTemplateEn?: string;
}
