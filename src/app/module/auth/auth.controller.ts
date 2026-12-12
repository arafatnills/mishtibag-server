import type { CookieOptions, Request, Response } from "express";
import httpStatus from "http-status";
import config from "../../config";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AuthServices } from "./auth.service";

const getCookieOptions = (maxAgeMs: number): CookieOptions => ({
	httpOnly: true,
	secure: config.node_env !== "development",
	sameSite: config.node_env === "development" ? "lax" : "none",
	maxAge: maxAgeMs,
});

const loginUser = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthServices.loginUser(req.body);
	if ("siteSuspended" in result && result.siteSuspended) {
		res.status(httpStatus.SERVICE_UNAVAILABLE).json({
			success: false,
			code: "SITE_SUSPENDED",
			errorCode: "SITE_SUSPENDED",
			title: result.siteStatus.title,
			titleEn: result.siteStatus.titleEn,
			message: result.siteStatus.message,
			messageEn: result.siteStatus.messageEn,
		});
		return;
	}
	const { accessToken, refreshToken, user } = result;

	res.cookie("accessToken", accessToken, getCookieOptions(1000 * 60 * 60 * 24));
	res.cookie(
		"refreshToken",
		refreshToken,
		getCookieOptions(1000 * 60 * 60 * 24 * 7),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "User logged in successfully",
		data: {
			accessToken,
			refreshToken,
			user,
		},
	});
});

const getMe = catchAsync(async (req: Request, res: Response) => {
	if (!req.user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
	}
	const result = await AuthServices.getMe(req.user);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "User profile fetched successfully",
		data: result,
	});
});

const refreshToken = catchAsync(async (req: Request, res: Response) => {
	const token = req.cookies.refreshToken || req.body?.refreshToken;
	if (!token) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Refresh token is missing");
	}

	const result = await AuthServices.refreshToken(token);
	if (result.siteSuspended) {
		res.status(httpStatus.SERVICE_UNAVAILABLE).json({
			success: false,
			code: "SITE_SUSPENDED",
			errorCode: "SITE_SUSPENDED",
			title: result.siteStatus.title,
			titleEn: result.siteStatus.titleEn,
			message: result.siteStatus.message,
			messageEn: result.siteStatus.messageEn,
		});
		return;
	}
	res.cookie(
		"accessToken",
		result.accessToken,
		getCookieOptions(1000 * 60 * 60 * 24),
	);
	res.cookie(
		"refreshToken",
		result.refreshToken,
		getCookieOptions(1000 * 60 * 60 * 24 * 7),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "New tokens generated successfully",
		data: {
			accessToken: result.accessToken,
			refreshToken: result.refreshToken,
		},
	});
});

const changePassword = catchAsync(async (req: Request, res: Response) => {
	if (!req.user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
	}
	await AuthServices.changePassword(req.user, req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Password changed successfully",
		data: null,
	});
});

const updateProfile = catchAsync(async (req: Request, res: Response) => {
	if (!req.user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
	}
	const result = await AuthServices.updateProfile(req.user, req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Profile updated successfully",
		data: result,
	});
});

const logout = catchAsync(async (_req: Request, res: Response) => {
	const clearOptions: CookieOptions = {
		httpOnly: true,
		secure: config.node_env !== "development",
		sameSite: config.node_env === "development" ? "lax" : "none",
	};

	res.clearCookie("accessToken", clearOptions);
	res.clearCookie("refreshToken", clearOptions);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Logged out successfully",
		data: null,
	});
});

export const AuthController = {
	loginUser,
	getMe,
	refreshToken,
	changePassword,
	updateProfile,
	logout,
};
