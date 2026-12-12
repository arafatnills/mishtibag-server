import bcrypt from "bcryptjs";
import httpStatus from "http-status";
import type { JwtPayload, SignOptions } from "jsonwebtoken";
import { Role } from "../../../generated/prisma/enums";
import config from "../../config";
import { prisma } from "../../lib/prisma";
import type { RequestUser } from "../../middleware/checkAuth";
import { AppError } from "../../utils/AppError";
import { jwtUtils } from "../../utils/jwt";
import { BrandServices } from "../brand/brand.service";
import type {
	IChangePasswordPayload,
	ILoginPayload,
	IUpdateProfilePayload,
} from "./auth.interface";

const generateTokens = (user: {
	id: string;
	email: string;
	name: string;
	role: string;
}) => {
	const payload = {
		userId: user.id,
		email: user.email,
		name: user.name,
		role: user.role,
	};

	const accessToken = jwtUtils.createToken(
		payload,
		config.jwt_access_secret,
		config.jwt_access_expires_in as SignOptions["expiresIn"],
	);
	const refreshToken = jwtUtils.createToken(
		payload,
		config.jwt_refresh_secret,
		config.jwt_refresh_expires_in as SignOptions["expiresIn"],
	);

	return { accessToken, refreshToken };
};

const loginUser = async (payload: ILoginPayload) => {
	const user = await prisma.user.findUnique({
		where: { email: payload.email },
	});

	if (!user || user.role === Role.SUPER_ADMIN) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password");
	}

	if (user.status === "BLOCKED") {
		throw new AppError(httpStatus.FORBIDDEN, "Your account has been blocked");
	}

	const isPasswordValid = await bcrypt.compare(payload.password, user.password);
	if (!isPasswordValid) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password");
	}

	if (user.role === Role.CUSTOMER) {
		const siteStatus = await BrandServices.getSiteStatusFailOpen();
		if (siteStatus.suspended) {
			return {
				siteSuspended: true as const,
				siteStatus,
			};
		}
	}

	await prisma.user.update({
		where: { id: user.id },
		data: { lastLoginAt: new Date() },
	});

	const { accessToken, refreshToken } = generateTokens(user);

	return {
		accessToken,
		refreshToken,
		user: {
			id: user.id,
			name: user.name,
			email: user.email,
			phone: user.phone,
			role: user.role,
			imageUrl: user.imageUrl,
			needPasswordChange: user.needPasswordChange,
		},
	};
};

const getMe = async (requestUser: RequestUser) => {
	const user = await prisma.user.findUnique({
		where: { id: requestUser.userId },
		select: {
			id: true,
			name: true,
			email: true,
			phone: true,
			role: true,
			status: true,
			imageUrl: true,
			needPasswordChange: true,
			lastLoginAt: true,
			createdAt: true,
		},
	});

	if (!user) {
		throw new AppError(httpStatus.NOT_FOUND, "User not found");
	}

	return user;
};

const refreshToken = async (token: string) => {
	const verified = jwtUtils.verifyToken(token, config.jwt_refresh_secret);
	if (!verified.success) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid refresh token");
	}

	const { userId } = verified.data as JwtPayload;
	const user = await prisma.user.findUnique({
		where: { id: userId },
	});

	if (!user || user.status === "BLOCKED" || user.role === Role.SUPER_ADMIN) {
		throw new AppError(httpStatus.UNAUTHORIZED, "User not authorized");
	}

	if (user.role === Role.CUSTOMER) {
		const siteStatus = await BrandServices.getSiteStatusFailOpen();
		if (siteStatus.suspended) {
			return {
				siteSuspended: true as const,
				siteStatus,
			};
		}
	}

	return {
		siteSuspended: false as const,
		...generateTokens(user),
	};
};

const changePassword = async (
	requestUser: RequestUser,
	payload: IChangePasswordPayload,
) => {
	const user = await prisma.user.findUnique({
		where: { id: requestUser.userId },
	});

	if (!user) {
		throw new AppError(httpStatus.NOT_FOUND, "User not found");
	}

	const isMatch = await bcrypt.compare(payload.currentPassword, user.password);
	if (!isMatch) {
		throw new AppError(httpStatus.BAD_REQUEST, "Current password is incorrect");
	}

	const hashedPassword = await bcrypt.hash(
		payload.newPassword,
		Number(config.bcrypt_salt_rounds),
	);

	await prisma.user.update({
		where: { id: user.id },
		data: {
			password: hashedPassword,
			needPasswordChange: false,
		},
	});

	return null;
};

const updateProfile = async (
	requestUser: RequestUser,
	payload: IUpdateProfilePayload,
) => {
	const updated = await prisma.user.update({
		where: { id: requestUser.userId },
		data: {
			...(payload.name !== undefined && { name: payload.name }),
			...(payload.phone !== undefined && { phone: payload.phone }),
		},
		select: {
			id: true,
			name: true,
			email: true,
			phone: true,
			role: true,
			imageUrl: true,
		},
	});

	return updated;
};

export const AuthServices = {
	loginUser,
	getMe,
	refreshToken,
	changePassword,
	updateProfile,
};
