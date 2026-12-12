import type { NextFunction, Request, Response } from "express";
import type { JwtPayload } from "jsonwebtoken";
import { Role } from "../../generated/prisma/enums";
import config from "../config";
import { prisma } from "../lib/prisma";
import { jwtUtils } from "../utils/jwt";
import { notFound } from "./notFound";

export function extractBearerOrCookieToken(
	req: Request,
	cookieName = "accessToken",
): string | null {
	if (req.cookies?.[cookieName]) {
		return String(req.cookies[cookieName]);
	}
	const authHeader = req.headers.authorization;
	if (!authHeader) return null;
	if (authHeader.startsWith("Bearer ")) {
		return authHeader.slice(7).trim() || null;
	}
	return authHeader.trim() || null;
}

export async function recordAuditLog(params: {
	actorId?: string | null;
	actorEmail?: string | null;
	actorRole: string;
	action: string;
	resource: string;
	details?: Record<string, unknown>;
	ipAddress?: string;
}) {
	try {
		await prisma.auditLog.create({
			data: {
				actorId: params.actorId ?? null,
				actorEmail: params.actorEmail ?? null,
				actorRole: params.actorRole,
				action: params.action,
				resource: params.resource,
				details: (params.details ?? {}) as object,
				ipAddress: params.ipAddress ?? null,
			},
		});
	} catch {
		// Never fail primary super-admin action if audit insert hits transient error
	}
}

function logUnauthorizedAttempt(
	req: Request,
	reason: string,
	actor?: { id?: string; email?: string; role?: string },
) {
	void recordAuditLog({
		actorId: actor?.id ?? null,
		actorEmail: actor?.email ?? null,
		actorRole: actor?.role || "ANONYMOUS",
		action: "SUPER_ADMIN_UNAUTHORIZED_ATTEMPT",
		resource: "super_admin_route",
		details: {
			method: req.method,
			path: req.originalUrl.split("?")[0].slice(0, 160),
			reason,
		},
		ipAddress: req.ip,
	});
}

async function verifySuperAdminRequest(
	req: Request,
	allowEnrollmentToken: boolean,
): Promise<
	| {
			ok: true;
			user: {
				id: string;
				email: string;
				name: string;
				role: Role;
				twoFactorEnabled: boolean;
				tokenType: string;
			};
	  }
	| { ok: false; reason: string }
> {
	const token = extractBearerOrCookieToken(req, "saAccessToken");
	if (!token) {
		return { ok: false, reason: "missing_token" };
	}

	const verified = jwtUtils.verifyToken(
		token,
		config.super_admin.jwt_access_secret,
	);
	if (!verified.success) {
		return { ok: false, reason: "invalid_or_wrong_secret_token" };
	}

	const { email, userId, role, tokenType, rtv } =
		verified.data as JwtPayload & {
			tokenType?: string;
			rtv?: number;
		};

	const allowedTokenType =
		tokenType === "super_admin" ||
		(allowEnrollmentToken && tokenType === "super_admin_enroll");

	if (!allowedTokenType || role !== Role.SUPER_ADMIN || !userId || !email) {
		return { ok: false, reason: "invalid_claims_or_role" };
	}

	const user = await prisma.user.findUnique({
		where: { id: userId },
		select: {
			id: true,
			email: true,
			name: true,
			role: true,
			status: true,
			twoFactorEnabled: true,
			refreshTokenVersion: true,
		},
	});

	if (
		!user ||
		user.email !== email ||
		user.role !== Role.SUPER_ADMIN ||
		user.status === "BLOCKED"
	) {
		return { ok: false, reason: "user_invalid_or_blocked" };
	}

	if (typeof rtv === "number" && rtv !== user.refreshTokenVersion) {
		return { ok: false, reason: "token_revoked" };
	}

	// Full Super Admin endpoints require completed 2FA enrollment
	if (!allowEnrollmentToken && !user.twoFactorEnabled) {
		return { ok: false, reason: "2fa_enrollment_required" };
	}

	return {
		ok: true,
		user: {
			id: user.id,
			email: user.email,
			name: user.name,
			role: user.role,
			twoFactorEnabled: user.twoFactorEnabled,
			tokenType: tokenType || "super_admin",
		},
	};
}

/**
 * Masked Super Admin guard:
 * Returns exact 404 (notFound) if the caller lacks a valid active SUPER_ADMIN session
 * signed with the Super Admin JWT secret + completed 2FA.
 */
export const requireSuperAdmin = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const check = await verifySuperAdminRequest(req, false);
		if (!check.ok) {
			logUnauthorizedAttempt(req, check.reason);
			return notFound(req, res);
		}
		req.user = {
			userId: check.user.id,
			email: check.user.email,
			name: check.user.name,
			role: check.user.role,
		};
		return next();
	} catch {
		return notFound(req, res);
	}
};

/**
 * Masked guard for initial 2FA setup/enable (accepts scoped enrollment token OR active token only while 2FA not yet enabled).
 */
export const requireSuperAdminEnrollment = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const check = await verifySuperAdminRequest(req, true);
		if (!check.ok) {
			logUnauthorizedAttempt(req, check.reason);
			return notFound(req, res);
		}
		req.user = {
			userId: check.user.id,
			email: check.user.email,
			name: check.user.name,
			role: check.user.role,
		};
		return next();
	} catch {
		return notFound(req, res);
	}
};
