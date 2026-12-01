export interface ICreateCategoryPayload {
	nameBn: string;
	nameEn: string;
	slug?: string;
	description?: string;
	imageUrl?: string;
	isActive?: boolean;
	sortOrder?: number;
}

export interface IUpdateCategoryPayload {
	nameBn?: string;
	nameEn?: string;
	slug?: string;
	description?: string;
	imageUrl?: string;
	isActive?: boolean;
	sortOrder?: number;
}
