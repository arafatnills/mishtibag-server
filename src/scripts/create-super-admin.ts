import { stdin as input, stdout as output } from "node:process";
import readline from "node:readline/promises";
import bcrypt from "bcryptjs";
import config from "../app/config";
import { prisma } from "../app/lib/prisma";
import { Role } from "../generated/prisma/enums";

function getArg(flag: string): string | undefined {
	const idx = process.argv.indexOf(flag);
	if (idx === -1) return undefined;
	return process.argv[idx + 1];
}

function hasFlag(flag: string): boolean {
	return process.argv.includes(flag);
}

function validateStrongPassword(pw: string): string | null {
	if (pw.length < 12) {
		return "Password must be at least 12 characters long.";
	}
	if (!/[a-z]/.test(pw)) {
		return "Password must contain at least one lowercase letter.";
	}
	if (!/[A-Z]/.test(pw)) {
		return "Password must contain at least one uppercase letter.";
	}
	if (!/\d/.test(pw)) {
		return "Password must contain at least one digit.";
	}
	if (!/[^A-Za-z0-9]/.test(pw)) {
		return "Password must contain at least one special character.";
	}
	if (/password|mishtibag|123456|qwerty|admin/i.test(pw)) {
		return "Password contains a forbidden common word or pattern.";
	}
	return null;
}

async function main() {
	const fromEnv = hasFlag("--from-env");
	const rotatePassword = hasFlag("--rotate-password");
	const reset2fa = hasFlag("--reset-2fa");

	let email =
		getArg("--email")?.trim().toLowerCase() ||
		process.env.SA_EMAIL?.trim().toLowerCase() ||
		(fromEnv ? process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase() : undefined);

	let name =
		getArg("--name")?.trim() ||
		process.env.SA_NAME?.trim() ||
		(fromEnv ? process.env.SUPER_ADMIN_NAME?.trim() : undefined);

	let password =
		getArg("--password") ||
		process.env.SA_PASSWORD ||
		(fromEnv ? process.env.SUPER_ADMIN_PASSWORD : undefined);

	if ((!email || !password) && process.stdin.isTTY) {
		const rl = readline.createInterface({ input, output });
		try {
			if (!email) {
				email = (await rl.question("Super Admin Email: ")).trim().toLowerCase();
			}
			if (!name) {
				name = (await rl.question("Super Admin Name [Project Owner]: ")).trim();
			}
			if (!password) {
				password = await rl.question(
					"Super Admin Password (min 12 chars, strong): ",
				);
			}
		} finally {
			rl.close();
		}
	}

	if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
		console.error("Error: A valid --email or SA_EMAIL is required.");
		process.exitCode = 1;
		return;
	}

	if (!password) {
		console.error("Error: A password (--password or SA_PASSWORD) is required.");
		process.exitCode = 1;
		return;
	}

	const pwError = validateStrongPassword(password);
	if (pwError) {
		console.error(`Weak password rejected: ${pwError}`);
		process.exitCode = 1;
		return;
	}

	const existing = await prisma.user.findUnique({ where: { email } });
	const anySuperAdmin = await prisma.user.findFirst({
		where: { role: Role.SUPER_ADMIN },
		select: { id: true, email: true },
	});

	if (existing && existing.role !== Role.SUPER_ADMIN) {
		console.error(
			"Refused: That email belongs to a non-SUPER_ADMIN account. Use a dedicated owner email.",
		);
		process.exitCode = 1;
		return;
	}

	if ((existing || anySuperAdmin) && !rotatePassword) {
		console.error(
			"Refused: A SUPER_ADMIN account already exists. Pass --rotate-password to update credentials.",
		);
		process.exitCode = 1;
		return;
	}

	const rounds = Number(config.bcrypt_salt_rounds || 10);
	const hashedPassword = await bcrypt.hash(password, rounds);
	const displayName = name || "Project Owner";

	const user = await prisma.user.upsert({
		where: { email },
		update: {
			name: displayName,
			password: hashedPassword,
			role: Role.SUPER_ADMIN,
			status: "ACTIVE",
			needPasswordChange: false,
			failedLoginAttempts: 0,
			lockedUntil: null,
			refreshTokenVersion: { increment: 1 },
			...(reset2fa
				? {
						twoFactorEnabled: false,
						twoFactorSecret: null,
						lastUsedTotpStep: null,
						recoveryCodeHashes: [],
					}
				: {}),
		},
		create: {
			name: displayName,
			email,
			password: hashedPassword,
			role: Role.SUPER_ADMIN,
			status: "ACTIVE",
			needPasswordChange: false,
			twoFactorEnabled: false,
		},
	});

	await prisma.auditLog.create({
		data: {
			actorId: user.id,
			actorEmail: user.email,
			actorRole: Role.SUPER_ADMIN,
			action: existing ? "SUPER_ADMIN_CLI_ROTATED" : "SUPER_ADMIN_CLI_CREATED",
			resource: "super_admin_cli",
			details: { reset2fa },
		},
	});

	console.log(
		`Super Admin ${existing ? "password rotated" : "created"} successfully for ${user.email} (2FA enabled: ${user.twoFactorEnabled}).`,
	);
}

main()
	.catch((err) => {
		console.error(
			"Failed to create super admin:",
			err instanceof Error ? err.message : "unknown_error",
		);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
