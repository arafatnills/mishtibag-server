import type { AbandonedCartStatus } from "../../../generated/prisma/enums";

export interface IAbandonedCartItemInput {
	productId: string;
	variantId?: string | null;
	quantity: number;
}

export interface IAbandonedCartItemSnapshot {
	productId: string;
	variantId: string | null;
	productNameBn: string;
	productNameEn: string;
	variantName: string | null;
	unitLabel: string;
	unitPrice: number;
	quantity: number;
	freeQuantity: number;
	lineTotal: number;
}

export interface IUpsertAbandonedCartPayload {
	clientToken: string;
	phone: string;
	name?: string | null;
	districtName?: string | null;
	thanaName?: string | null;
	language?: "bn" | "en";
	utmSource?: string | null;
	items: IAbandonedCartItemInput[];
}

export interface IUpdateAbandonedCartPayload {
	status?: AbandonedCartStatus;
	adminNote?: string | null;
}

export interface IBulkDeleteAbandonedCartPayload {
	confirm: true;
	mode: "expired" | "filtered";
	status?: AbandonedCartStatus;
	search?: string;
	dateFrom?: string;
	dateTo?: string;
	minTotal?: number;
}
