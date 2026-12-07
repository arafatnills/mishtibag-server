export class AppError extends Error {
	public statusCode: number;
	public errorCode?: string;
	public issues?: Array<{ path: string; message: string }>;

	constructor(
		statusCode: number,
		message: string,
		stack = "",
		errorCode?: string,
		issues?: Array<{ path: string; message: string }>,
	) {
		super(message); // throw new Error(message)

		this.statusCode = statusCode;
		this.errorCode = errorCode;
		this.issues = issues;

		if (stack) {
			this.stack = stack;
		} else {
			Error.captureStackTrace(this, this.constructor);
		}
	}
}

//throw new AppError(404, "Not Found")
