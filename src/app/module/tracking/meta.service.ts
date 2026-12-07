import { createHash } from "node:crypto";
import config from "../../config";
import type {
	IMetaEventInput,
	IMetaRuntimeConfig,
	IMetaSendOptions,
	IMetaSendResult,
	IMetaUserDataInput,
} from "./tracking.interface";

const DEFAULT_TIMEOUT_MS = 6000;

export function sha256Hash(value: string): string {
	return createHash("sha256").update(value).digest("hex");
}

export function normalizeAndHashEmail(
	email?: string | null,
): string | undefined {
	if (!email) return undefined;
	const clean = email.trim().toLowerCase();
	if (!clean || !clean.includes("@")) return undefined;
	return sha256Hash(clean);
}

/**
 * Normalizes phone number to digits-only international format `8801XXXXXXXXX`
 * for Meta CAPI `ph` hashing.
 */
export function normalizePhoneForMeta(
	phone?: string | null,
): string | undefined {
	if (!phone) return undefined;
	const digits = phone.replace(/\D/g, "");
	if (!digits) return undefined;

	if (/^01[3-9]\d{8}$/.test(digits)) {
		return `88${digits}`;
	}
	if (/^8801[3-9]\d{8}$/.test(digits)) {
		return digits;
	}
	if (digits.length >= 10 && digits.length <= 15 && !digits.startsWith("0")) {
		return digits;
	}
	return undefined;
}

export function normalizeAndHashPhone(
	phone?: string | null,
): string | undefined {
	const normalized = normalizePhoneForMeta(phone);
	return normalized ? sha256Hash(normalized) : undefined;
}

export function normalizeAndHashText(
	value?: string | null,
): string | undefined {
	if (!value) return undefined;
	const clean = value.trim().toLowerCase();
	if (!clean) return undefined;
	return sha256Hash(clean);
}

export function splitName(fullName?: string | null): {
	fn?: string;
	ln?: string;
} {
	if (!fullName) return {};
	const parts = fullName.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return {};
	if (parts.length === 1) return { fn: parts[0] };
	return {
		fn: parts[0],
		ln: parts.slice(1).join(" "),
	};
}

export function buildHashedUserData(
	input?: IMetaUserDataInput,
): Record<string, unknown> {
	const userData: Record<string, unknown> = {};
	if (!input) {
		userData.country = [sha256Hash("bd")];
		return userData;
	}

	const em = normalizeAndHashEmail(input.email);
	if (em) userData.em = [em];

	const ph = normalizeAndHashPhone(input.phone);
	if (ph) userData.ph = [ph];

	const fn = normalizeAndHashText(input.firstName);
	if (fn) userData.fn = [fn];

	const ln = normalizeAndHashText(input.lastName);
	if (ln) userData.ln = [ln];

	const ct = normalizeAndHashText(input.city);
	if (ct) userData.ct = [ct];

	const countryCode = (input.country || "bd").trim().toLowerCase() || "bd";
	userData.country = [sha256Hash(countryCode)];

	const ext = normalizeAndHashText(input.externalId);
	if (ext) userData.external_id = [ext];

	if (input.clientIpAddress) {
		userData.client_ip_address = input.clientIpAddress;
	}
	if (input.clientUserAgent) {
		userData.client_user_agent = input.clientUserAgent;
	}
	if (input.fbp) {
		userData.fbp = input.fbp;
	}
	if (input.fbc) {
		userData.fbc = input.fbc;
	}

	return userData;
}

/**
 * Extracts the first valid client IP from Vercel / reverse-proxy headers.
 */
export function extractClientIp(
	headers: Record<string, string | string[] | undefined>,
	fallbackIp?: string,
): string | undefined {
	const xff = headers["x-forwarded-for"];
	const firstXff = Array.isArray(xff)
		? xff[0]
		: typeof xff === "string"
			? xff.split(",")[0]
			: undefined;

	const xRealIp = headers["x-real-ip"];
	const realIp = Array.isArray(xRealIp) ? xRealIp[0] : xRealIp;

	const candidate = (firstXff || realIp || fallbackIp || "").trim();
	if (!candidate || candidate.length > 45) return undefined;
	return candidate;
}

interface IMetaCapiErrorPayload {
	error?: {
		message?: string;
		type?: string;
		code?: number;
		error_subcode?: number;
	};
}

export function mapMetaCapiError(
	httpStatus: number,
	rawBody: unknown,
): { errorCode: string; errorMessage: string } {
	const payload = (rawBody ?? {}) as IMetaCapiErrorPayload;
	const code = payload.error?.code;
	const subcode = payload.error?.error_subcode;
	const rawMsg = (payload.error?.message ?? "").toLowerCase();
	const errorCode = code ? String(code) : `HTTP_${httpStatus}`;

	if (httpStatus === 401 || code === 190) {
		return {
			errorCode,
			errorMessage: "Meta CAPI access token is invalid or expired",
		};
	}

	if (
		code === 10 ||
		code === 200 ||
		code === 298 ||
		rawMsg.includes("permission") ||
		rawMsg.includes("dataset")
	) {
		return {
			errorCode,
			errorMessage:
				"Meta CAPI permission or dataset assignment error (check System User / Pixel permissions)",
		};
	}

	if (
		code === 803 ||
		(code === 100 &&
			(rawMsg.includes("pixel") || rawMsg.includes("does not exist")))
	) {
		return {
			errorCode,
			errorMessage: "Meta Pixel ID is invalid or does not exist",
		};
	}

	if (code === 100) {
		return {
			errorCode,
			errorMessage: "Invalid Meta CAPI event parameters",
		};
	}

	if (httpStatus === 429 || code === 4 || code === 17 || code === 613) {
		return {
			errorCode,
			errorMessage: "Meta CAPI rate limit reached",
		};
	}

	const safeDetail = payload.error?.message
		? payload.error.message.slice(0, 160)
		: `Meta CAPI error (HTTP ${httpStatus})`;

	return {
		errorCode: subcode ? `${errorCode}:${subcode}` : errorCode,
		errorMessage: safeDetail,
	};
}

function resolveRuntimeConfig(
	override?: Partial<IMetaRuntimeConfig>,
): IMetaRuntimeConfig {
	return {
		pixelId: override?.pixelId ?? config.meta.pixelId,
		accessToken: override?.accessToken ?? config.meta.accessToken,
		testEventCode: override?.testEventCode ?? config.meta.testEventCode,
		apiVersion: override?.apiVersion ?? config.meta.apiVersion,
	};
}

export function buildMetaEventPayload(
	event: IMetaEventInput,
	testEventCode?: string,
): Record<string, unknown> {
	const dataItem: Record<string, unknown> = {
		event_name: event.eventName,
		event_time: event.eventTime ?? Math.floor(Date.now() / 1000),
		event_id: event.eventId,
		action_source: "website",
		user_data: buildHashedUserData(event.userData),
	};

	if (event.eventSourceUrl) {
		dataItem.event_source_url = event.eventSourceUrl;
	}

	if (event.customData && Object.keys(event.customData).length > 0) {
		const cleanCustom: Record<string, unknown> = {
			...event.customData,
		};
		if (cleanCustom.value !== undefined && !cleanCustom.currency) {
			cleanCustom.currency = "BDT";
		}
		dataItem.custom_data = cleanCustom;
	}

	const body: Record<string, unknown> = {
		data: [dataItem],
	};

	if (testEventCode) {
		body.test_event_code = testEventCode;
	}

	return body;
}

export async function sendMetaEvent(
	event: IMetaEventInput,
	options: IMetaSendOptions = {},
): Promise<IMetaSendResult> {
	const runtime = resolveRuntimeConfig(options.configOverride);
	const fetchFn = options.fetchFn ?? fetch;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	if (!runtime.pixelId || !runtime.accessToken) {
		return {
			success: false,
			errorCode: "NOT_CONFIGURED",
			errorMessage: "Meta CAPI configuration is incomplete",
		};
	}

	const version = runtime.apiVersion || "v25.0";
	const url = `https://graph.facebook.com/${version}/${runtime.pixelId}/events`;
	const body = buildMetaEventPayload(event, runtime.testEventCode);

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);

	try {
		const res = await fetchFn(url, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${runtime.accessToken}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(body),
			signal: controller.signal,
		});

		let json: Record<string, unknown> | null = null;
		try {
			json = (await res.json()) as Record<string, unknown>;
		} catch {
			json = null;
		}

		if (!res.ok) {
			const mapped = mapMetaCapiError(res.status, json);
			return {
				success: false,
				httpStatus: res.status,
				errorCode: mapped.errorCode,
				errorMessage: mapped.errorMessage,
			};
		}

		const eventsReceived =
			typeof json?.events_received === "number" ? json.events_received : 1;

		return {
			success: true,
			httpStatus: res.status,
			eventsReceived,
		};
	} catch (err) {
		const isAbort =
			err instanceof Error &&
			(err.name === "AbortError" || err.message.includes("abort"));
		return {
			success: false,
			errorCode: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
			errorMessage: isAbort
				? "Meta CAPI request timed out"
				: "Network error contacting Meta CAPI",
		};
	} finally {
		clearTimeout(timer);
	}
}
