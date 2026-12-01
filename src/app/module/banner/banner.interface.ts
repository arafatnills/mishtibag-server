export interface ICreateBannerPayload {
	title: string;
	subtitle?: string;
	imageUrl?: string;
	link?: string;
	buttonText?: string;
	sortOrder?: number;
	isActive?: boolean;
}

export interface IUpdateBannerPayload extends Partial<ICreateBannerPayload> {}
