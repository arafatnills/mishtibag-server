import config from "../../config";
import type {
	ISteadfastBookingPayload,
	ISteadfastClientResult,
	ISteadfastConsignment,
	ISteadfastRuntimeConfig,
	ISteadfastStatusResult,
} from "./courier.interface";
import { scrubSteadfastCredentials } from "./courier.sanitizers";

const DEFAULT_AUTH_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes on 401 to avoid 60-minute Steadfast lockout
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60 * 1000;
const MAX_RETRY_ATTEMPTS = 2; // Up to 2 retries on network/timeout/5xx = 3 total attempts max

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function asObj(val: unknown): Record<string, unknown> | null {
	if (val && typeof val === "object" && !Array.isArray(val)) {
		return val as Record<string, unknown>;
	}
	return null;
}

function extractBodyError(
	payload: unknown,
	secrets: { apiKey: string; secretKey: string },
): string | null {
	const obj = asObj(payload);
	if (!obj) return null;

	if (obj.ok === false) {
		return scrubSteadfastCredentials(
			obj.message || obj.error || "Courier API returned ok:false",
			secrets,
		);
	}

	const bodyStatus = typeof obj.status === "number" ? obj.status : null;
	if (bodyStatus !== null && bodyStatus >= 400) {
		if (asObj(obj.errors)) {
			const parts = Object.entries(obj.errors as Record<string, unknown>)
				.flatMap(([k, v]) =>
					Array.isArray(v)
						? v.map((msg) => `${k}: ${String(msg)}`)
						: [`${k}: ${String(v)}`],
				)
				.slice(0, 4);
			if (parts.length > 0) {
				return scrubSteadfastCredentials(parts.join("; "), secrets);
			}
		}
		return scrubSteadfastCredentials(
			obj.message || obj.error || `Courier returned body status ${bodyStatus}`,
			secrets,
		);
	}

	if (typeof obj.status === "string" && obj.status.toLowerCase() === "error") {
		return scrubSteadfastCredentials(
			obj.message || obj.error || "Courier returned error status",
			secrets,
		);
	}

	if (Array.isArray(obj.errors) && obj.errors.length > 0) {
		return scrubSteadfastCredentials(obj.errors.join("; "), secrets);
	}
	if (asObj(obj.errors) && Object.keys(obj.errors as object).length > 0) {
		const parts = Object.entries(obj.errors as Record<string, unknown>)
			.flatMap(([k, v]) =>
				Array.isArray(v)
					? v.map((msg) => `${k}: ${String(msg)}`)
					: [`${k}: ${String(v)}`],
			)
			.slice(0, 4);
		return scrubSteadfastCredentials(parts.join("; "), secrets);
	}

	return null;
}

export class SteadfastClient {
	private fetchFn: typeof fetch;
	private runtimeOverride?: Partial<ISteadfastRuntimeConfig>;
	private authRejectedUntil = 0;
	private rateLimitedUntil = 0;
	private consecutiveLookup401 = 0;

	constructor(
		options: {
			fetchFn?: typeof fetch;
			configOverride?: Partial<ISteadfastRuntimeConfig>;
		} = {},
	) {
		this.fetchFn = options.fetchFn ?? globalThis.fetch;
		this.runtimeOverride = options.configOverride;
	}

	public getRuntimeConfig(): ISteadfastRuntimeConfig {
		return {
			baseUrl: (
				this.runtimeOverride?.baseUrl ?? config.steadfast.baseUrl
			).replace(/\/+$/, ""),
			apiKey: (this.runtimeOverride?.apiKey ?? config.steadfast.apiKey).trim(),
			secretKey: (
				this.runtimeOverride?.secretKey ?? config.steadfast.secretKey
			).trim(),
			webhookToken: (
				this.runtimeOverride?.webhookToken ?? config.steadfast.webhookToken
			).trim(),
			timeoutMs:
				this.runtimeOverride?.timeoutMs ?? config.steadfast.timeoutMs ?? 15000,
			retryDelayMs: this.runtimeOverride?.retryDelayMs,
		};
	}

	public isConfigured(): boolean {
		const rt = this.getRuntimeConfig();
		return Boolean(rt.apiKey && rt.secretKey && rt.baseUrl);
	}

	public isCredentialsRejected(): boolean {
		return Date.now() < this.authRejectedUntil;
	}

	public getCredentialsRejectedUntil(): number | null {
		return this.isCredentialsRejected() ? this.authRejectedUntil : null;
	}

	public resetCircuitsForTest(): void {
		this.authRejectedUntil = 0;
		this.rateLimitedUntil = 0;
		this.consecutiveLookup401 = 0;
	}

	private async request<T>(
		method: "GET" | "POST",
		path: string,
		options: {
			authenticated?: boolean;
			body?: unknown;
		} = {},
	): Promise<ISteadfastClientResult<T>> {
		const rt = this.getRuntimeConfig();
		const authenticated = options.authenticated !== false;
		const secrets = { apiKey: rt.apiKey, secretKey: rt.secretKey };

		if (authenticated && !this.isConfigured()) {
			return {
				ok: false,
				httpStatus: 0,
				data: null,
				errorCode: "NOT_CONFIGURED",
				errorMessage: "Steadfast API credentials are not configured.",
			};
		}

		if (authenticated && this.isCredentialsRejected()) {
			return {
				ok: false,
				httpStatus: 401,
				data: null,
				errorCode: "CREDENTIALS_REJECTED_CIRCUIT",
				errorMessage:
					"Steadfast credentials were rejected (401). Paused briefly to prevent account lockout.",
			};
		}

		if (Date.now() < this.rateLimitedUntil) {
			const retryAfterSec = Math.max(
				1,
				Math.ceil((this.rateLimitedUntil - Date.now()) / 1000),
			);
			return {
				ok: false,
				httpStatus: 429,
				data: null,
				errorCode: "RATE_LIMITED",
				errorMessage: `Steadfast rate limit active. Try again in ${retryAfterSec}s.`,
				retryAfterSec,
			};
		}

		const normalizedPath = path.startsWith("/") ? path : `/${path}`;
		const url = `${rt.baseUrl}${normalizedPath}`;

		const headers: Record<string, string> = {};
		if (authenticated) {
			headers["Api-Key"] = rt.apiKey;
			headers["Secret-Key"] = rt.secretKey;
		}
		if (method === "POST") {
			headers["Content-Type"] = "application/json";
		}

		for (let attempt = 0; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), rt.timeoutMs);

			try {
				const res = await this.fetchFn(url, {
					method,
					headers,
					body:
						options.body !== undefined
							? JSON.stringify(options.body)
							: undefined,
					signal: controller.signal,
				});
				clearTimeout(timer);

				let parsed: unknown = null;
				const rawText = await res.text().catch(() => "");
				if (rawText) {
					try {
						parsed = JSON.parse(rawText);
					} catch {
						parsed = { rawText: rawText.slice(0, 500) };
					}
				}

				if (res.status === 401) {
					const isParcelLookup =
						normalizedPath.startsWith("/status_") ||
						normalizedPath.startsWith("/trackings_") ||
						normalizedPath.startsWith("/fraud_check");

					if (isParcelLookup) {
						this.consecutiveLookup401 += 1;
						if (this.consecutiveLookup401 >= 3) {
							this.authRejectedUntil = Date.now() + DEFAULT_AUTH_COOLDOWN_MS;
						}
						return {
							ok: false,
							httpStatus: 401,
							data: null,
							errorCode: "NOT_FOUND_OR_UNAUTHORIZED",
							errorMessage:
								"Steadfast returned 401 (parcel belongs to another profile / not found, or API key mismatch).",
						};
					}

					// NEVER retry 401 on booking/account endpoints: lock circuit immediately to prevent 60-min Steadfast lockout
					this.authRejectedUntil = Date.now() + DEFAULT_AUTH_COOLDOWN_MS;
					return {
						ok: false,
						httpStatus: 401,
						data: null,
						errorCode: "UNAUTHORIZED",
						errorMessage:
							"Steadfast rejected Api-Key or Secret-Key (401). Verify your keys.",
					};
				}

				if (res.status === 403) {
					return {
						ok: false,
						httpStatus: 403,
						data: null,
						errorCode: "FORBIDDEN",
						errorMessage:
							extractBodyError(parsed, secrets) ||
							"Steadfast account inactive or KYC incomplete (403).",
					};
				}

				if (res.status === 429) {
					const headerRetry = Number(res.headers.get("retry-after") || "0");
					const waitMs =
						Number.isFinite(headerRetry) && headerRetry > 0
							? Math.min(300_000, headerRetry * 1000)
							: DEFAULT_RATE_LIMIT_COOLDOWN_MS;
					this.rateLimitedUntil = Date.now() + waitMs;
					return {
						ok: false,
						httpStatus: 429,
						data: null,
						errorCode: "RATE_LIMITED",
						errorMessage:
							"Steadfast rate limit or lockout reached (429). Please wait before retrying.",
						retryAfterSec: Math.ceil(waitMs / 1000),
					};
				}

				if (res.status === 422) {
					return {
						ok: false,
						httpStatus: 422,
						data: (parsed as T) ?? null,
						errorCode: "VALIDATION_ERROR",
						errorMessage:
							extractBodyError(parsed, secrets) ||
							"Steadfast rejected parcel fields (422).",
					};
				}

				if (res.status >= 400 && res.status < 500) {
					return {
						ok: false,
						httpStatus: res.status,
						data: (parsed as T) ?? null,
						errorCode: `HTTP_${res.status}`,
						errorMessage:
							extractBodyError(parsed, secrets) ||
							`Steadfast rejected request (HTTP ${res.status}).`,
					};
				}

				if (res.status >= 500) {
					if (attempt < MAX_RETRY_ATTEMPTS) {
						const wait = (rt.retryDelayMs ?? 300) * (attempt + 1);
						if (wait > 0) await delay(wait);
						continue;
					}
					return {
						ok: false,
						httpStatus: res.status,
						data: null,
						errorCode: `HTTP_${res.status}`,
						errorMessage:
							extractBodyError(parsed, secrets) ||
							`Steadfast server error (HTTP ${res.status}).`,
					};
				}

				// HTTP 2xx: check body-level failure inside HTTP 200
				const bodyError = extractBodyError(parsed, secrets);
				if (bodyError) {
					return {
						ok: false,
						httpStatus: res.status,
						data: (parsed as T) ?? null,
						errorCode: "IN_BODY_ERROR",
						errorMessage: bodyError,
					};
				}

				this.consecutiveLookup401 = 0;
				return {
					ok: true,
					httpStatus: res.status,
					data: parsed as T,
				};
			} catch (err) {
				clearTimeout(timer);
				const isTimeout =
					err instanceof Error &&
					(err.name === "AbortError" ||
						err.message.toLowerCase().includes("abort"));

				if (attempt < MAX_RETRY_ATTEMPTS) {
					const wait = (rt.retryDelayMs ?? 300) * (attempt + 1);
					if (wait > 0) await delay(wait);
					continue;
				}

				return {
					ok: false,
					httpStatus: 0,
					data: null,
					errorCode: isTimeout ? "TIMEOUT" : "NETWORK_ERROR",
					errorMessage: isTimeout
						? `Steadfast request timed out after ${rt.timeoutMs}ms.`
						: scrubSteadfastCredentials(err, secrets) ||
							"Steadfast network error.",
				};
			}
		}

		return {
			ok: false,
			httpStatus: 0,
			data: null,
			errorCode: "UNEXPECTED_ERROR",
			errorMessage: "Steadfast request failed unexpectedly.",
		};
	}

	public ping() {
		return this.request<Record<string, unknown>>("GET", "/ping", {
			authenticated: false,
		});
	}

	public createOrder(payload: ISteadfastBookingPayload) {
		return this.request<{
			status?: number;
			message?: string;
			consignment?: ISteadfastConsignment;
			[key: string]: unknown;
		}>("POST", "/create_order", {
			body: payload,
		});
	}

	public createBulkOrders(orders: ISteadfastBookingPayload[]) {
		return this.request<unknown>("POST", "/create_order/bulk-order/extended", {
			body: { data: JSON.stringify(orders) },
		});
	}

	public createBulkOrdersStandard(orders: ISteadfastBookingPayload[]) {
		return this.request<unknown>("POST", "/create_order/bulk-order", {
			body: { data: JSON.stringify(orders) },
		});
	}

	public getStatusByCid(consignmentId: string | number) {
		return this.request<ISteadfastStatusResult>(
			"GET",
			`/status_by_cid/${encodeURIComponent(String(consignmentId))}`,
		);
	}

	public getStatusWithReturnByCid(consignmentId: string | number) {
		return this.request<ISteadfastStatusResult>(
			"GET",
			`/status_with_return_status_by_cid/${encodeURIComponent(String(consignmentId))}`,
		);
	}

	public getStatusByInvoice(invoice: string) {
		return this.request<ISteadfastStatusResult>(
			"GET",
			`/status_by_invoice/${encodeURIComponent(invoice)}`,
		);
	}

	public getStatusByTrackingCode(trackingCode: string) {
		return this.request<ISteadfastStatusResult>(
			"GET",
			`/status_by_trackingcode/${encodeURIComponent(trackingCode)}`,
		);
	}

	public getTrackingsByInvoice(invoice: string) {
		return this.request<unknown>(
			"GET",
			`/trackings_by_invoice/${encodeURIComponent(invoice)}`,
		);
	}

	public getParcelStates() {
		return this.request<unknown>("GET", "/parcel_states");
	}

	public getParcelState(state: string) {
		return this.request<unknown>(
			"GET",
			`/parcel_states/${encodeURIComponent(state)}`,
		);
	}

	public getStats() {
		return this.request<unknown>("GET", "/stats");
	}

	public createPickupRequest(payload: Record<string, unknown>) {
		return this.request<unknown>("POST", "/create_pickup_request", {
			body: payload,
		});
	}

	public createReturnRequest(payload: Record<string, unknown>) {
		return this.request<unknown>("POST", "/create_return_request", {
			body: payload,
		});
	}

	public getReturnRequests() {
		return this.request<unknown>("GET", "/get_return_requests");
	}

	public getReturnRequest(id: string | number) {
		return this.request<unknown>(
			"GET",
			`/get_return_request/${encodeURIComponent(String(id))}`,
		);
	}

	public getBalance() {
		return this.request<{
			status?: number;
			current_balance?: number;
			balance?: number;
			[key: string]: unknown;
		}>("GET", "/get_balance");
	}

	public getPayments(page?: number) {
		const qs = page && page > 1 ? `?page=${page}` : "";
		return this.request<unknown>("GET", `/payments${qs}`);
	}

	public getPaymentById(paymentId: string | number) {
		return this.request<unknown>(
			"GET",
			`/payments/${encodeURIComponent(String(paymentId))}`,
		);
	}

	public getPoliceStations() {
		return this.request<unknown>("GET", "/police_stations");
	}

	public getFraudCheckScore(phone: string) {
		return this.request<unknown>(
			"GET",
			`/fraud_check/score/${encodeURIComponent(phone)}`,
		);
	}
}

export const defaultSteadfastClient = new SteadfastClient();
