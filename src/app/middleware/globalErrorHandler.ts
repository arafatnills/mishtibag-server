import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { Prisma } from "../../generated/prisma/client";
import config from "../config";
import { AppError } from "../utils/AppError";

export const globalErrorHandler = async (
	err: unknown,
	_req: Request,
	res: Response,
	_next: NextFunction,
) => {
	if (config.node_env === "development") {
		console.error("Error from Global Error Handler:", err);
	}

	let statusCode: number = httpStatus.INTERNAL_SERVER_ERROR;
	let errorMessage = "Internal Server Error";
	let errorName = "InternalServerError";
	let errorCode: string | undefined;
	let issues: Array<{ path: string; message: string }> | undefined;

	if (err instanceof AppError) {
		statusCode = err.statusCode;
		errorMessage = err.message;
		errorName = err.name;
		errorCode = err.errorCode;
		issues = err.issues;
	} else if (err instanceof Prisma.PrismaClientValidationError) {
		statusCode = httpStatus.BAD_REQUEST;
		errorMessage = "You have provided incorrect field type or missing fields";
		errorName = err.name;
	} else if (err instanceof Prisma.PrismaClientKnownRequestError) {
		errorName = err.name;
		if (err.code === "P2002") {
			statusCode = httpStatus.CONFLICT;
			errorMessage = "Duplicate value already exists";
		} else if (err.code === "P2003") {
			statusCode = httpStatus.BAD_REQUEST;
			errorMessage = "Referenced record does not exist";
		} else if (err.code === "P2025") {
			statusCode = httpStatus.NOT_FOUND;
			errorMessage = "Requested record was not found";
		}
	} else if (err instanceof Prisma.PrismaClientInitializationError) {
		errorName = err.name;
		if (err.errorCode === "P1000") {
			statusCode = httpStatus.UNAUTHORIZED;
			errorMessage = "Authentication failed against database server";
		} else if (err.errorCode === "P1001") {
			statusCode = httpStatus.BAD_REQUEST;
			errorMessage = "Cannot reach database server";
		}
	} else if (
		err instanceof SyntaxError &&
		"status" in err &&
		(err as { status?: number }).status === 400
	) {
		statusCode = httpStatus.BAD_REQUEST;
		errorMessage = "Invalid JSON payload";
		errorName = "SyntaxError";
	} else if (err instanceof Error) {
		errorName = err.name;
		// Multer file size/type errors
		if (err.message.includes("File too large")) {
			statusCode = httpStatus.BAD_REQUEST;
			errorMessage = "File size exceeds 5MB limit";
		} else if (config.node_env === "development") {
			errorMessage = err.message;
		}
	}

	res.status(statusCode).json({
		success: false,
		statusCode,
		errorCode,
		name: errorName,
		message: errorMessage,
		issues,
		error: config.node_env === "development" ? err : undefined,
		stack:
			config.node_env === "development" && err instanceof Error
				? err.stack
				: undefined,
	});
};
