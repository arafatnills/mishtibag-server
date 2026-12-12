import bcrypt from "bcryptjs";
import httpStatus from "http-status";
import type { JwtPayload, SignOptions } from "jsonwebtoken";
import { Role } from "../../../generated/prisma/enums";
import config from "../../config";
import { prisma } from "../../lib/prisma";
import type { RequestUser } from "../../middleware/checkAuth";
import { recordAuditLog } from "../../middleware/superAdmin.middleware";
import { AppError } from "../../utils/AppError";
import { jwtUtils } from "../../utils/jwt";
import {
	buildTotpOtpAuthUri,
	consumeRecoveryCode,
	decryptTotpSecret,
	encryptTotpSecret,
	generateBase32Secret,
	generateRecoveryCodes,
	verifyTotpWithStep,
} from "../../utils/totp";
import { BrandServices } from "./brand.service";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

function signSuperAdminAccessToken(
	user: {
		id: string;
		email: string;
		name: string;
		refreshTokenVersion: number;
	},
	tokenType: "super_admin" | "super_admin_enroll",
) {
	return jwtUtils.createToken(
		{
			userId: user.id,
			email: user.email,
			name: user.name,
			role: Role.SUPER_ADMIN,
			tokenType,
			rtv: user.refreshTokenVersion,
		},
		config.super_admin.jwt_access_secret,
		(tokenType === "super_admin_enroll"
			? "10m"
			: config.super_admin.access_expires_in) as SignOptions["expiresIn"],
	);
}

function signSuperAdminRefreshToken(user: {
	id: string;
	email: string;
	refreshTokenVersion: number;
}) {
	return jwtUtils.createToken(
		{
			userId: user.id,
			email: user.email,
			role: Role.SUPER_ADMIN,
			tokenType: "super_admin_refresh",
			rtv: user.refreshTokenVersion,
		},
		config.super_admin.jwt_refresh_secret,
		config.super_admin.refresh_expires_in as SignOptions["expiresIn"],
	);
}

async function recordFailureAndMaybeLockout(
	user: {
		id: string;
		email: string;
		failedLoginAttempts: number;
	},
	reason: string,
	ipAddress?: string,
) {
	const nextAttempts = user.failedLoginAttempts + 1;
	const lockNow = nextAttempts >= MAX_FAILED_ATTEMPTS;
	await prisma.user.update({
		where: { id: user.id },
		data: {
			failedLoginAttempts: nextAttempts,
			...(lockNow ? { lockedUntil: new Date(Date.now() + LOCKOUT_MS) } : {}),
		},
	});
	await recordAuditLog({
		actorId: user.id,
		actorEmail: user.email,
		actorRole: Role.SUPER_ADMIN,
		action: lockNow
			? "SUPER_ADMIN_LOGIN_LOCKED_OUT"
			: "SUPER_ADMIN_LOGIN_FAILED",
		resource: "super_admin_auth",
		details: { reason, attempts: nextAttempts, lockedOut: lockNow },
		ipAddress,
	});
}

const login = async (
	payload: {
		email: string;
		password: string;
		totpCode?: string;
		recoveryCode?: string;
	},
	ipAddress?: string,
) => {
	const cleanEmail = payload.email.trim().toLowerCase();
	const user = await prisma.user.findUnique({
		where: { email: cleanEmail },
	});

	if (!user || user.role !== Role.SUPER_ADMIN || user.status === "BLOCKED") {
		await recordAuditLog({
			actorId: user?.id ?? null,
			actorEmail: cleanEmail,
			actorRole: user?.role || "UNKNOWN",
			action: "SUPER_ADMIN_LOGIN_FAILED",
			resource: "super_admin_auth",
			details: { reason: "unknown_or_non_super_admin" },
			ipAddress,
		});
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid credentials");
	}

	const now = new Date();
	if (user.lockedUntil && user.lockedUntil > now) {
		await recordAuditLog({
			actorId: user.id,
			actorEmail: user.email,
			actorRole: Role.SUPER_ADMIN,
			action: "SUPER_ADMIN_LOGIN_LOCKED_ATTEMPT",
			resource: "super_admin_auth",
			details: { lockedUntil: user.lockedUntil.toISOString() },
			ipAddress,
		});
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid credentials");
	}

	// Reset stale failure counter if lockout window expired cleanly
	let effectiveUser = user;
	if (user.lockedUntil && user.lockedUntil <= now) {
		effectiveUser = await prisma.user.update({
			where: { id: user.id },
			data: { failedLoginAttempts: 0, lockedUntil: null },
		});
	}

	const passwordOk = await bcrypt.compare(
		payload.password,
		effectiveUser.password,
	);
	if (!passwordOk) {
		await recordFailureAndMaybeLockout(
			effectiveUser,
			"wrong_password",
			ipAddress,
		);
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid credentials");
	}

	// Mandatory first-login 2FA enrollment if not yet enabled
	if (!effectiveUser.twoFactorEnabled) {
		const enrollmentToken = signSuperAdminAccessToken(
			effectiveUser,
			"super_admin_enroll",
		);
		await prisma.user.update({
			where: { id: effectiveUser.id },
			data: { failedLoginAttempts: 0, lockedUntil: null },
		});
		await recordAuditLog({
			actorId: effectiveUser.id,
			actorEmail: effectiveUser.email,
			actorRole: Role.SUPER_ADMIN,
			action: "SUPER_ADMIN_2FA_ENROLLMENT_REQUIRED",
			resource: "super_admin_auth",
			ipAddress,
		});
		return {
			requires2faEnrollment: true as const,
			enrollmentToken,
			user: {
				id: effectiveUser.id,
				name: effectiveUser.name,
				email: effectiveUser.email,
				role: effectiveUser.role,
			},
		};
	}

	const hasTotp = Boolean(payload.totpCode?.trim());
	const hasRecovery = Boolean(payload.recoveryCode?.trim());

	if (!hasTotp && !hasRecovery) {
		return {
			requires2fa: true as const,
		};
	}

	let nextTotpStep = effectiveUser.lastUsedTotpStep;
	let nextRecoveryHashes = effectiveUser.recoveryCodeHashes;
	let usedMethod: "totp" | "recovery" = "totp";

	if (hasTotp && effectiveUser.twoFactorSecret) {
		const plainSecret = decryptTotpSecret(
			effectiveUser.twoFactorSecret,
			config.super_admin.encryption_key,
		);
		const totpRes = verifyTotpWithStep(
			plainSecret,
			payload.totpCode!.trim(),
			Date.now(),
			1,
			effectiveUser.lastUsedTotpStep,
		);
		if (!totpRes.valid || totpRes.step === null) {
			await recordFailureAndMaybeLockout(
				effectiveUser,
				"invalid_or_replayed_totp",
				ipAddress,
			);
			throw new AppError(httpStatus.UNAUTHORIZED, "Invalid credentials");
		}
		nextTotpStep = totpRes.step;
	} else if (hasRecovery) {
		const recRes = consumeRecoveryCode(
			effectiveUser.recoveryCodeHashes,
			payload.recoveryCode!.trim(),
		);
		if (!recRes.matched) {
			await recordFailureAndMaybeLockout(
				effectiveUser,
				"invalid_or_used_recovery_code",
				ipAddress,
			);
			throw new AppError(httpStatus.UNAUTHORIZED, "Invalid credentials");
		}
		nextRecoveryHashes =
			recRes.updatedEntries as unknown as typeof effectiveUser.recoveryCodeHashes;
		usedMethod = "recovery";
	} else {
		await recordFailureAndMaybeLockout(
			effectiveUser,
			"missing_2fa_secret",
			ipAddress,
		);
		throw new AppError(httpStatus.UNAUTHORIZED, "Invalid credentials");
	}

	const updatedUser = await prisma.user.update({
		where: { id: effectiveUser.id },
		data: {
			failedLoginAttempts: 0,
			lockedUntil: null,
			lastLoginAt: new Date(),
			lastUsedTotpStep: nextTotpStep,
			...(usedMethod === "recovery" && nextRecoveryHashes !== null
				? { recoveryCodeHashes: nextRecoveryHashes as object }
				: {}),
		},
	});

	const accessToken = signSuperAdminAccessToken(updatedUser, "super_admin");
	const refreshToken = signSuperAdminRefreshToken(updatedUser);

	await recordAuditLog({
		actorId: updatedUser.id,
		actorEmail: updatedUser.email,
		actorRole: Role.SUPER_ADMIN,
		action: "SUPER_ADMIN_LOGIN_SUCCESS",
		resource: "super_admin_auth",
		details: { method: usedMethod },
		ipAddress,
	});

	return {
		accessToken,
		refreshToken,
		user: {
			id: updatedUser.id,
			name: updatedUser.name,
			email: updatedUser.email,
			role: updatedUser.role,
			twoFactorEnabled: updatedUser.twoFactorEnabled,
		},
	};
};

const refresh = async (token: string, ipAddress?: string) => {
	const verified = jwtUtils.verifyToken(
		token,
		config.super_admin.jwt_refresh_secret,
	);
	if (!verified.success) {
		return null;
	}
	const { userId, email, role, tokenType, rtv } =
		verified.data as JwtPayload & {
			tokenType?: string;
			rtv?: number;
		};

	if (
		tokenType !== "super_admin_refresh" ||
		role !== Role.SUPER_ADMIN ||
		!userId
	) {
		return null;
	}

	const user = await prisma.user.findUnique({ where: { id: userId } });
	if (
		!user ||
		user.email !== email ||
		user.role !== Role.SUPER_ADMIN ||
		user.status === "BLOCKED" ||
		!user.twoFactorEnabled
	) {
		return null;
	}

	if (typeof rtv !== "number" || rtv !== user.refreshTokenVersion) {
		await recordAuditLog({
			actorId: user.id,
			actorEmail: user.email,
			actorRole: Role.SUPER_ADMIN,
			action: "SUPER_ADMIN_REFRESH_REUSE_BLOCKED",
			resource: "super_admin_auth",
			ipAddress,
		});
		return null;
	}

	// Rotate refresh token version atomically (optimistic CAS on rtv)
	const rotated = await prisma.user.updateMany({
		where: { id: user.id, refreshTokenVersion: rtv },
		data: { refreshTokenVersion: { increment: 1 } },
	});
	if (rotated.count !== 1) {
		return null;
	}

	const freshUser = await prisma.user.findUnique({ where: { id: user.id } });
	if (!freshUser) return null;

	return {
		accessToken: signSuperAdminAccessToken(freshUser, "super_admin"),
		refreshToken: signSuperAdminRefreshToken(freshUser),
		user: {
			id: freshUser.id,
			name: freshUser.name,
			email: freshUser.email,
			role: freshUser.role,
			twoFactorEnabled: freshUser.twoFactorEnabled,
		},
	};
};

const setup2FA = async (actor: RequestUser, ipAddress?: string) => {
	const user = await prisma.user.findUnique({
		where: { id: actor.userId },
		select: { id: true, email: true, twoFactorEnabled: true },
	});
	if (!user) {
		throw new AppError(httpStatus.NOT_FOUND, "User not found");
	}
	if (user.twoFactorEnabled) {
		throw new AppError(
			httpStatus.CONFLICT,
			"2FA is already enabled and cannot be overwritten",
		);
	}

	const plainSecret = generateBase32Secret();
	const encryptedSecret = encryptTotpSecret(
		plainSecret,
		config.super_admin.encryption_key,
	);
	await prisma.user.update({
		where: { id: actor.userId },
		data: { twoFactorSecret: encryptedSecret },
	});

	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: Role.SUPER_ADMIN,
		action: "SUPER_ADMIN_2FA_SETUP_INITIATED",
		resource: "super_admin_auth",
		ipAddress,
	});

	const pub = await BrandServices.getSiteStatusFailOpen();
	return {
		secret: plainSecret,
		otpAuthUri: buildTotpOtpAuthUri(
			pub.shopNameEn || "Mishtibag",
			actor.email,
			plainSecret,
		),
	};
};

const enable2FA = async (
	actor: RequestUser,
	code: string,
	ipAddress?: string,
) => {
	const user = await prisma.user.findUnique({
		where: { id: actor.userId },
		select: {
			id: true,
			name: true,
			email: true,
			role: true,
			twoFactorEnabled: true,
			twoFactorSecret: true,
			lastUsedTotpStep: true,
			refreshTokenVersion: true,
		},
	});
	if (!user) {
		throw new AppError(httpStatus.NOT_FOUND, "User not found");
	}
	if (user.twoFactorEnabled) {
		throw new AppError(httpStatus.CONFLICT, "2FA is already enabled");
	}
	if (!user.twoFactorSecret) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"2FA setup must be initiated first",
		);
	}

	const plainSecret = decryptTotpSecret(
		user.twoFactorSecret,
		config.super_admin.encryption_key,
	);
	const totpRes = verifyTotpWithStep(
		plainSecret,
		code,
		Date.now(),
		1,
		user.lastUsedTotpStep,
	);
	if (!totpRes.valid || totpRes.step === null) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid 6-digit TOTP code");
	}

	const { plainCodes, entries } = generateRecoveryCodes(8);
	const updated = await prisma.user.update({
		where: { id: user.id },
		data: {
			twoFactorEnabled: true,
			lastUsedTotpStep: totpRes.step,
			recoveryCodeHashes: entries as object,
			refreshTokenVersion: { increment: 1 },
			failedLoginAttempts: 0,
			lockedUntil: null,
			lastLoginAt: new Date(),
		},
	});

	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: Role.SUPER_ADMIN,
		action: "SUPER_ADMIN_2FA_ENABLED",
		resource: "super_admin_auth",
		ipAddress,
	});

	return {
		twoFactorEnabled: true,
		recoveryCodes: plainCodes,
		accessToken: signSuperAdminAccessToken(updated, "super_admin"),
		refreshToken: signSuperAdminRefreshToken(updated),
		user: {
			id: updated.id,
			name: updated.name,
			email: updated.email,
			role: updated.role,
			twoFactorEnabled: true,
		},
	};
};

const regenerateRecoveryCodes = async (
	actor: RequestUser,
	totpCode: string,
	ipAddress?: string,
) => {
	const user = await prisma.user.findUnique({
		where: { id: actor.userId },
		select: {
			id: true,
			twoFactorEnabled: true,
			twoFactorSecret: true,
			lastUsedTotpStep: true,
		},
	});
	if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Enable 2FA before regenerating recovery codes",
		);
	}

	const plainSecret = decryptTotpSecret(
		user.twoFactorSecret,
		config.super_admin.encryption_key,
	);
	const totpRes = verifyTotpWithStep(
		plainSecret,
		totpCode,
		Date.now(),
		1,
		user.lastUsedTotpStep,
	);
	if (!totpRes.valid || totpRes.step === null) {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid 6-digit TOTP code");
	}

	const { plainCodes, entries } = generateRecoveryCodes(8);
	await prisma.user.update({
		where: { id: user.id },
		data: {
			recoveryCodeHashes: entries as object,
			lastUsedTotpStep: totpRes.step,
		},
	});

	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: Role.SUPER_ADMIN,
		action: "SUPER_ADMIN_RECOVERY_CODES_REGENERATED",
		resource: "super_admin_auth",
		ipAddress,
	});

	return { recoveryCodes: plainCodes };
};

const changePassword = async (
	actor: RequestUser,
	payload: { currentPassword: string; newPassword: string },
	ipAddress?: string,
) => {
	const user = await prisma.user.findUnique({ where: { id: actor.userId } });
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
	const updated = await prisma.user.update({
		where: { id: user.id },
		data: {
			password: hashedPassword,
			needPasswordChange: false,
			refreshTokenVersion: { increment: 1 },
		},
	});

	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: Role.SUPER_ADMIN,
		action: "SUPER_ADMIN_PASSWORD_CHANGED",
		resource: "super_admin_auth",
		ipAddress,
	});

	return {
		accessToken: signSuperAdminAccessToken(updated, "super_admin"),
		refreshToken: signSuperAdminRefreshToken(updated),
	};
};

const logout = async (actor: RequestUser, ipAddress?: string) => {
	await prisma.user.update({
		where: { id: actor.userId },
		data: { refreshTokenVersion: { increment: 1 } },
	});
	await recordAuditLog({
		actorId: actor.userId,
		actorEmail: actor.email,
		actorRole: Role.SUPER_ADMIN,
		action: "SUPER_ADMIN_LOGOUT",
		resource: "super_admin_auth",
		ipAddress,
	});
	return null;
};

export const SuperAdminAuthServices = {
	login,
	refresh,
	setup2FA,
	enable2FA,
	regenerateRecoveryCodes,
	changePassword,
	logout,
};
