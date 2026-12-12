import crypto from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateBase32Secret(byteLength = 20): string {
	const bytes = crypto.randomBytes(byteLength);
	let bits = 0;
	let value = 0;
	let output = "";
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) {
		output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
	}
	return output;
}

export function decodeBase32(secret: string): Buffer {
	const clean = secret
		.toUpperCase()
		.replace(/=+$/g, "")
		.replace(/[^A-Z2-7]/g, "");
	let bits = 0;
	let value = 0;
	const out: number[] = [];
	for (const char of clean) {
		const idx = BASE32_ALPHABET.indexOf(char);
		if (idx < 0) continue;
		value = (value << 5) | idx;
		bits += 5;
		if (bits >= 8) {
			out.push((value >>> (bits - 8)) & 255);
			bits -= 8;
		}
	}
	return Buffer.from(out);
}

export function generateTotpCode(
	secret: string,
	timeMs = Date.now(),
	stepSeconds = 30,
	offsetSteps = 0,
): string {
	const key = decodeBase32(secret);
	const counter = Math.floor(timeMs / 1000 / stepSeconds) + offsetSteps;
	const msg = Buffer.alloc(8);
	msg.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
	msg.writeUInt32BE(counter >>> 0, 4);

	const hmac = crypto.createHmac("sha1", key).update(msg).digest();
	const offset = hmac[hmac.length - 1] & 0x0f;
	const binary =
		((hmac[offset] & 0x7f) << 24) |
		((hmac[offset + 1] & 0xff) << 16) |
		((hmac[offset + 2] & 0xff) << 8) |
		(hmac[offset + 3] & 0xff);
	return String(binary % 1_000_000).padStart(6, "0");
}

export function verifyTotpWithStep(
	secret: string,
	code: string,
	timeMs = Date.now(),
	windowSteps = 1,
	lastUsedStep?: number | null,
): { valid: boolean; step: number | null } {
	const cleanCode = code.trim();
	if (!/^\d{6}$/.test(cleanCode)) {
		return { valid: false, step: null };
	}
	const currentStep = Math.floor(timeMs / 1000 / 30);
	const codeBuf = Buffer.from(cleanCode);
	for (let offset = -windowSteps; offset <= windowSteps; offset++) {
		const candidateStep = currentStep + offset;
		const expected = generateTotpCode(secret, timeMs, 30, offset);
		const expBuf = Buffer.from(expected);
		if (
			codeBuf.length === expBuf.length &&
			crypto.timingSafeEqual(codeBuf, expBuf)
		) {
			if (typeof lastUsedStep === "number" && candidateStep <= lastUsedStep) {
				return { valid: false, step: null };
			}
			return { valid: true, step: candidateStep };
		}
	}
	return { valid: false, step: null };
}

export function verifyTotpCode(
	secret: string,
	code: string,
	timeMs = Date.now(),
	windowSteps = 1,
): boolean {
	return verifyTotpWithStep(secret, code, timeMs, windowSteps).valid;
}

export function buildTotpOtpAuthUri(
	issuer: string,
	accountEmail: string,
	secret: string,
): string {
	const cleanIssuer = encodeURIComponent(issuer || "Mishtibag");
	const cleanAccount = encodeURIComponent(accountEmail);
	return `otpauth://totp/${cleanIssuer}:${cleanAccount}?secret=${secret}&issuer=${cleanIssuer}&algorithm=SHA1&digits=6&period=30`;
}

export function encryptTotpSecret(plainSecret: string, key32: Buffer): string {
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv("aes-256-gcm", key32, iv);
	const ciphertext = Buffer.concat([
		cipher.update(plainSecret, "utf8"),
		cipher.final(),
	]);
	const tag = cipher.getAuthTag();
	return `enc:v1:${iv.toString("hex")}:${tag.toString("hex")}:${ciphertext.toString("hex")}`;
}

export function decryptTotpSecret(stored: string, key32: Buffer): string {
	if (!stored.startsWith("enc:v1:")) {
		// Legacy plaintext base32 compatibility
		return stored;
	}
	const parts = stored.split(":");
	if (parts.length !== 5) {
		throw new Error("Invalid encrypted TOTP secret format");
	}
	const [, , ivHex, tagHex, dataHex] = parts;
	const iv = Buffer.from(ivHex, "hex");
	const tag = Buffer.from(tagHex, "hex");
	const data = Buffer.from(dataHex, "hex");
	if (iv.length !== 12 || tag.length !== 16) {
		throw new Error("Invalid encrypted TOTP parameters");
	}
	const decipher = crypto.createDecipheriv("aes-256-gcm", key32, iv);
	decipher.setAuthTag(tag);
	const plain = Buffer.concat([decipher.update(data), decipher.final()]);
	return plain.toString("utf8");
}

export interface IRecoveryCodeEntry {
	salt: string;
	hash: string;
	usedAt: string | null;
}

export function normalizeRecoveryCode(raw: string): string {
	return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function generateRecoveryCodes(count = 8): {
	plainCodes: string[];
	entries: IRecoveryCodeEntry[];
} {
	const plainCodes: string[] = [];
	const entries: IRecoveryCodeEntry[] = [];
	for (let i = 0; i < count; i++) {
		let raw = "";
		const bytes = crypto.randomBytes(10);
		for (let j = 0; j < 10; j++) {
			raw += RECOVERY_ALPHABET[bytes[j] % RECOVERY_ALPHABET.length];
		}
		const formatted = `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
		const salt = crypto.randomBytes(16).toString("hex");
		const hash = crypto.scryptSync(raw, salt, 32).toString("hex");
		plainCodes.push(formatted);
		entries.push({ salt, hash, usedAt: null });
	}
	return { plainCodes, entries };
}

export function consumeRecoveryCode(
	entriesRaw: unknown,
	inputCode: string,
): { matched: boolean; updatedEntries: IRecoveryCodeEntry[] } {
	if (!Array.isArray(entriesRaw)) {
		return { matched: false, updatedEntries: [] };
	}
	const normalized = normalizeRecoveryCode(inputCode);
	if (normalized.length !== 10) {
		return {
			matched: false,
			updatedEntries: entriesRaw as IRecoveryCodeEntry[],
		};
	}
	let matched = false;
	const updatedEntries: IRecoveryCodeEntry[] = entriesRaw.map((item) => {
		if (!item || typeof item !== "object") return item as IRecoveryCodeEntry;
		const entry = item as IRecoveryCodeEntry;
		if (matched || entry.usedAt || !entry.salt || !entry.hash) {
			return entry;
		}
		const derived = crypto.scryptSync(normalized, entry.salt, 32);
		const expected = Buffer.from(entry.hash, "hex");
		if (
			derived.length === expected.length &&
			crypto.timingSafeEqual(derived, expected)
		) {
			matched = true;
			return { ...entry, usedAt: new Date().toISOString() };
		}
		return entry;
	});
	return { matched, updatedEntries };
}
