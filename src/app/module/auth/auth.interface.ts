export interface ILoginPayload {
	email: string;
	password: string;
}

export interface IChangePasswordPayload {
	currentPassword: string;
	newPassword: string;
}

export interface IUpdateProfilePayload {
	name?: string;
	phone?: string;
}
