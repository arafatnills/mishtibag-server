export interface ICreateContactPayload {
	name: string;
	phone: string;
	email?: string;
	subject?: string;
	message: string;
}
