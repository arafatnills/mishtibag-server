import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import type { JwtPayload } from "jsonwebtoken";
import { Role } from "../../generated/prisma/enums";
import config from "../config";
import { prisma } from "../lib/prisma";
import { AppError } from "../utils/AppError";
import { catchAsync } from "../utils/catchAsync";
import { jwtUtils } from "../utils/jwt";

export interface RequestUser {
	email: string;
	name: string;
	userId: string;
	role: Role;
}

declare global {
	namespace Express {
		interface Request {
			user?: RequestUser;
		}
	}
}

export const auth = (...requiredRoles: Role[]) => {
	return catchAsync(
		async (req: Request, _res: Response, next: NextFunction) => {
			const token = req.cookies.accessToken
				? req.cookies.accessToken
				: req.headers.authorization?.startsWith("Bearer ")
					? req.headers.authorization?.split(" ")[1]
					: req.headers.authorization;

			if (!token) {
				throw new AppError(
					httpStatus.UNAUTHORIZED,
					"You are not logged in. Please log in to access this resource.",
				);
			}

			// Try normal secret first; if SUPER_ADMIN is allowed on this endpoint, also accept Super Admin secret with active tokenType claim
			const allowsSuperAdmin = requiredRoles.includes(Role.SUPER_ADMIN);
			let verified = jwtUtils.verifyToken(token, config.jwt_access_secret);
			let usedSuperSecret = false;

			if (!verified.success && allowsSuperAdmin) {
				const superAttempt = jwtUtils.verifyToken(
					token,
					config.super_admin.jwt_access_secret,
				);
				if (superAttempt.success) {
					verified = superAttempt;
					usedSuperSecret = true;
				}
			}

			if (!verified.success) {
				throw new AppError(
					httpStatus.UNAUTHORIZED,
					verified.error || "Invalid token",
				);
			}

			const { email, userId, role, tokenType, rtv } =
				verified.data as JwtPayload & {
					tokenType?: string;
					rtv?: number;
				};

			if (usedSuperSecret) {
				if (role !== Role.SUPER_ADMIN || tokenType !== "super_admin") {
					throw new AppError(
						httpStatus.UNAUTHORIZED,
						"Invalid super admin session token.",
					);
				}
			} else if (role === Role.SUPER_ADMIN) {
				throw new AppError(
					httpStatus.UNAUTHORIZED,
					"Super admin tokens must use the isolated super admin session.",
				);
			}

			if (requiredRoles.length && !requiredRoles.includes(role as Role)) {
				throw new AppError(
					httpStatus.FORBIDDEN,
					"Forbidden. You don't have permission to access this resource.",
				);
			}

			const user = await prisma.user.findUnique({
				where: {
					id: userId,
				},
			});

			if (!user || user.email !== email) {
				throw new AppError(
					httpStatus.UNAUTHORIZED,
					"User not found. Please log in again.",
				);
			}

			if (user.status === "BLOCKED") {
				throw new AppError(
					httpStatus.FORBIDDEN,
					"Your account has been blocked. Please contact support.",
				);
			}

			if (usedSuperSecret) {
				if (
					user.role !== Role.SUPER_ADMIN ||
					!user.twoFactorEnabled ||
					(typeof rtv === "number" && rtv !== user.refreshTokenVersion)
				) {
					throw new AppError(
						httpStatus.UNAUTHORIZED,
						"Super admin session revoked or incomplete.",
					);
				}
			}

			req.user = {
				email: user.email,
				name: user.name,
				userId: user.id,
				role: user.role,
			};

			next();
		},
	);
};
