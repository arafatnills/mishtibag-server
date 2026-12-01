export interface ICreateTestimonialPayload {
	name: string;
	location?: string;
	content: string;
	rating?: number;
	imageUrl?: string;
	isActive?: boolean;
	sortOrder?: number;
}

export interface IUpdateTestimonialPayload
	extends Partial<ICreateTestimonialPayload> {}
