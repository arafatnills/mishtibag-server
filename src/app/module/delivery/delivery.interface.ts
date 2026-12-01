export interface ICreateDeliveryZonePayload {
	name: string;
	nameEn?: string;
	charge: number;
	isDefault?: boolean;
	isActive?: boolean;
	sortOrder?: number;
}

export interface IUpdateDeliveryZonePayload {
	name?: string;
	nameEn?: string;
	charge?: number;
	isDefault?: boolean;
	isActive?: boolean;
	sortOrder?: number;
}

export interface IUpdateDistrictDeliveryPayload {
	deliveryZoneId?: string | null;
	deliveryChargeOverride?: number | null;
}
