import config from "../../config";
import { formatDeliveryWindowBn } from "../product/product.availability";
import type {
	INotificationOrderInput,
	ITelegramAlertResult,
	ITelegramRuntimeConfig,
	ITelegramSendOptions,
	ITelegramSingleResult,
} from "./notification.interface";

const DEFAULT_TIMEOUT_MS = 6000;
const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;
const TELEGRAM_MAX_RETRY_AFTER_SEC = 3;

export function maskChatId(raw: string): string {
	const clean = raw.trim();
	if (!clean) return "***";
	if (clean.length <= 4) return "****";
	if (clean.startsWith("-100") && clean.length > 7) {
		return `-100***${clean.slice(-3)}`;
	}
	if (clean.startsWith("-") && clean.length > 5) {
		return `-${clean.slice(1, 3)}***${clean.slice(-3)}`;
	}
	return `${clean.slice(0, 2)}***${clean.slice(-3)}`;
}

export function sanitizeTelegramText(value: unknown, maxLen?: number): string {
	const normalized = String(value ?? "")
		.replace(/[\r\n\t]+/g, " ")
		// biome-ignore lint/suspicious/noControlCharactersInRegex: Deliberately stripping control bytes before Telegram HTML formatting
		.replace(/[\u0000-\u001F\u007F]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	if (maxLen && normalized.length > maxLen) {
		return `${normalized.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
	}
	return normalized;
}

export function escapeTelegramHtml(value: unknown, maxLen?: number): string {
	const sanitized = sanitizeTelegramText(value, maxLen);
	return sanitized
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/**
 * Strips Telegram bot tokens from any text (including caught Error messages)
 * so credentials can never leak into logs, DB error columns, or HTTP responses.
 */
export function scrubSecretToken(raw: string, botToken?: string): string {
	let output = String(raw || "");
	if (botToken && botToken.length >= 6) {
		output = output.split(`bot${botToken}`).join("bot[REDACTED]");
		output = output.split(botToken).join("[REDACTED]");
	}
	output = output.replace(/bot\d{5,}:[A-Za-z0-9_-]{15,}/gi, "bot[REDACTED]");
	output = output.replace(/\b\d{5,}:[A-Za-z0-9_-]{15,}\b/g, "[REDACTED]");
	return output;
}

function getPaymentSummaryHtml(order: INotificationOrderInput): string {
	if (order.paymentMethod === "BKASH") {
		const rawTrx = sanitizeTelegramText(order.payment?.trxId ?? "", 64);
		const trxSuffix = rawTrx ? rawTrx.slice(-4) : "";
		const trxLabel = trxSuffix
			? ` (TrxID শেষ ৪: <code>${escapeTelegramHtml(trxSuffix)}</code>)`
			: "";
		return `💳 পেমেন্ট: <b>bKash</b>${trxLabel} — ⚠️ পেমেন্ট ভেরিফিকেশন বাকি`;
	}
	return "💵 পেমেন্ট: <b>ক্যাশ অন ডেলিভারি (COD)</b>";
}

const ORDER_SOURCE_LABELS_BN: Record<string, string> = {
	FACEBOOK: "Facebook",
	WHATSAPP: "WhatsApp",
	PHONE: "ফোন কল",
	OTHER: "অন্যান্য",
};

function buildMessageWithItemLimit(
	order: INotificationOrderInput,
	clientUrl: string,
	isTest: boolean,
	itemLimit: number,
	maxFieldLen: { customer: number; location: number; product: number },
	shopName = "মিষ্টিবাগ",
): string {
	const safeShop = escapeTelegramHtml(shopName.trim() || "মিষ্টিবাগ", 60);
	const manualLabel =
		order.orderSource && order.orderSource !== "WEBSITE"
			? ORDER_SOURCE_LABELS_BN[order.orderSource] || order.orderSource
			: null;
	const header = isTest
		? `🧪 <b>${safeShop} — টেস্ট অর্ডার অ্যালার্ট (Telegram)</b>`
		: manualLabel
			? `📝 <b>${safeShop} — ম্যানুয়াল অর্ডার এসেছে (${escapeTelegramHtml(manualLabel, 30)})!</b>`
			: `🛒 <b>${safeShop} — নতুন অর্ডার এসেছে!</b>`;

	const orderNum = escapeTelegramHtml(order.orderNumber, 48);
	const customer = escapeTelegramHtml(order.customerName, maxFieldLen.customer);
	const phone = escapeTelegramHtml(order.phone, 32);
	const area = `${escapeTelegramHtml(order.thanaName, maxFieldLen.location)}, ${escapeTelegramHtml(order.districtName, maxFieldLen.location)}`;

	const items = Array.isArray(order.items) ? order.items : [];
	const visibleItems = items.slice(0, Math.max(0, itemLimit));
	const omittedCount = Math.max(0, items.length - visibleItems.length);

	const itemLines = visibleItems.map((item) => {
		const name = escapeTelegramHtml(item.productNameBn, maxFieldLen.product);
		const variant = item.variantName
			? ` (${escapeTelegramHtml(item.variantName, 40)})`
			: "";
		const freeTag =
			item.freeQuantity && item.freeQuantity > 0
				? ` (+${item.freeQuantity} ফ্রি)`
				: "";
		return `• ${name}${variant} x${item.quantity}${freeTag}`;
	});

	if (omittedCount > 0) {
		itemLines.push(`…আরও ${omittedCount} টি`);
	}

	const summaryLines = [
		`সাবটোটাল: ${Math.round(order.subtotal)} টাকা`,
		...(order.discount > 0
			? [`ডিসকাউন্ট: -${Math.round(order.discount)} টাকা`]
			: []),
		...((order.loyaltyDiscount ?? 0) > 0
			? [
					`লয়্যালটি পয়েন্ট ছাড় (${order.loyaltyPointsRedeemed ?? 0} প.): -${Math.round(order.loyaltyDiscount ?? 0)} টাকা`,
				]
			: []),
		...((order.referralDiscount ?? 0) > 0
			? [`রেফারেল ছাড়: -${Math.round(order.referralDiscount ?? 0)} টাকা`]
			: []),
		...(order.giftWrapSelected && (order.giftWrapFee ?? 0) > 0
			? [`গিফট র‍্যাপ: ${Math.round(order.giftWrapFee ?? 0)} টাকা`]
			: []),
		`ডেলিভারি চার্জ: ${Math.round(order.deliveryCharge)} টাকা`,
		`<b>সর্বমোট: ${Math.round(order.grandTotal)} টাকা</b>`,
	];

	const giftLines = order.isGift
		? [
				`🎁 <b>গিফট অর্ডার</b>${order.giftWrapSelected ? " (গিফট র‍্যাপিংসহ)" : ""}`,
				...(order.giftRecipientName
					? [
							`প্রাপক: <b>${escapeTelegramHtml(order.giftRecipientName, 80)}</b> (${escapeTelegramHtml(order.giftRecipientPhone ?? "", 20)})`,
						]
					: []),
				...(order.giftRecipientDistrictName
					? [
							`প্রাপকের এলাকা: ${escapeTelegramHtml(`${order.giftRecipientThanaName ?? ""}, ${order.giftRecipientDistrictName}`, 80)}`,
						]
					: []),
				...(order.giftMessage
					? [
							`গিফট বার্তা: <i>${escapeTelegramHtml(order.giftMessage, 140)}</i>`,
						]
					: []),
			]
		: [];

	const slotLines = order.preferredDeliveryDate
		? [
				`🕐 পছন্দের ডেলিভারি: <b>${escapeTelegramHtml(order.preferredDeliveryDate, 20)}</b>${order.deliverySlotLabel ? ` (${escapeTelegramHtml(order.deliverySlotLabel, 60)})` : ""}`,
			]
		: [];

	const cleanClientUrl = clientUrl.replace(/\/+$/, "");
	const adminOrdersUrl = escapeTelegramHtml(`${cleanClientUrl}/admin/orders`);

	const preOrderWindow = order.isPreOrder
		? formatDeliveryWindowBn(
				order.expectedDeliveryFrom,
				order.expectedDeliveryTo,
			)
		: null;
	const preOrderLines = order.isPreOrder
		? [
				"📦 ধরন: <b>প্রি-অর্ডার</b>",
				...(preOrderWindow
					? [
							`🗓 আনুমানিক ডেলিভারি: <b>${escapeTelegramHtml(preOrderWindow, 80)}</b>`,
						]
					: []),
			]
		: [];

	return [
		header,
		"",
		`অর্ডার নম্বর: <code>#${orderNum}</code>`,
		...preOrderLines,
		...giftLines,
		...slotLines,
		`গ্রাহক: <b>${customer}</b>`,
		`ফোন: ${phone}`,
		`এলাকা: ${area}`,
		getPaymentSummaryHtml(order),
		"",
		"<b>পণ্যসমূহ:</b>",
		...(itemLines.length > 0 ? itemLines : ["• পণ্যের তথ্য নেই"]),
		"",
		...summaryLines,
		"",
		`<a href="${adminOrdersUrl}">অ্যাডমিন অর্ডার পেজ দেখুন →</a>`,
	].join("\n");
}

export function buildTelegramOrderMessage(
	order: INotificationOrderInput,
	options: { clientUrl?: string; isTest?: boolean; shopName?: string } = {},
): string {
	const clientUrl = options.clientUrl || config.primary_client_url;
	const isTest = Boolean(options.isTest);
	const totalItems = Array.isArray(order.items) ? order.items.length : 0;

	const defaultLimits = { customer: 120, location: 80, product: 160 };
	let itemLimit = totalItems;

	// First pass with full item list, then progressively reduce visible items to keep < 4096 chars
	while (itemLimit >= 1) {
		const candidate = buildMessageWithItemLimit(
			order,
			clientUrl,
			isTest,
			itemLimit,
			defaultLimits,
			options.shopName,
		);
		if (candidate.length <= TELEGRAM_MAX_MESSAGE_LENGTH) {
			return candidate;
		}
		if (itemLimit > 10) {
			itemLimit = Math.max(1, Math.floor(itemLimit * 0.7));
		} else {
			itemLimit -= 1;
		}
	}

	// Fallback if a single item or customer field was extremely long after HTML entity escaping
	const tight = buildMessageWithItemLimit(
		order,
		clientUrl,
		isTest,
		0,
		{
			customer: 60,
			location: 40,
			product: 60,
		},
		options.shopName,
	);
	if (tight.length <= TELEGRAM_MAX_MESSAGE_LENGTH) {
		return tight;
	}

	return tight.slice(0, TELEGRAM_MAX_MESSAGE_LENGTH - 1);
}

function resolveRuntimeConfig(
	override?: Partial<ITelegramRuntimeConfig>,
): ITelegramRuntimeConfig {
	return {
		botToken: (override?.botToken ?? config.telegram.botToken).trim(),
		chatIds: override?.chatIds ?? config.telegram.chatIds,
		apiBase: (override?.apiBase ?? config.telegram.apiBase).replace(/\/+$/, ""),
		clientUrl: override?.clientUrl ?? config.primary_client_url,
	};
}

interface TelegramApiPayload {
	ok?: boolean;
	error_code?: number;
	description?: string;
	parameters?: {
		retry_after?: number;
	};
	result?: {
		message_id?: number;
	};
}

function mapTelegramError(
	httpStatus: number,
	payload: TelegramApiPayload | null,
	botToken: string,
): { errorCode: string; errorMessage: string } {
	const rawDesc = scrubSecretToken(
		sanitizeTelegramText(payload?.description ?? "", 160),
		botToken,
	);

	if (httpStatus === 401) {
		return {
			errorCode: "UNAUTHORIZED",
			errorMessage: "Telegram bot token is invalid or revoked",
		};
	}

	if (httpStatus === 403) {
		return {
			errorCode: "FORBIDDEN",
			errorMessage:
				rawDesc ||
				"Bot cannot message this chat (start the bot in Telegram or unblock it)",
		};
	}

	if (httpStatus === 400) {
		return {
			errorCode: "BAD_REQUEST",
			errorMessage: rawDesc || "Invalid Telegram chat ID or message payload",
		};
	}

	if (httpStatus === 429) {
		return {
			errorCode: "RATE_LIMITED",
			errorMessage: rawDesc || "Telegram API rate limit exceeded",
		};
	}

	return {
		errorCode: `HTTP_${httpStatus}`,
		errorMessage: rawDesc || `Telegram API error (HTTP ${httpStatus})`,
	};
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendTelegramMessage(
	runtime: ITelegramRuntimeConfig,
	chatId: string,
	htmlText: string,
	fetchFn: typeof fetch,
	timeoutMs: number,
	attempt = 0,
): Promise<ITelegramSingleResult> {
	const masked = maskChatId(chatId);
	const url = `${runtime.apiBase}/bot${runtime.botToken}/sendMessage`;

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);

	try {
		const res = await fetchFn(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				chat_id: chatId,
				text: htmlText,
				parse_mode: "HTML",
				disable_web_page_preview: true,
			}),
			signal: controller.signal,
		});

		let payload: TelegramApiPayload | null = null;
		try {
			payload = (await res.json()) as TelegramApiPayload;
		} catch {
			payload = null;
		}

		if (
			res.status === 429 &&
			attempt === 0 &&
			typeof payload?.parameters?.retry_after === "number" &&
			payload.parameters.retry_after > 0 &&
			payload.parameters.retry_after <= TELEGRAM_MAX_RETRY_AFTER_SEC
		) {
			clearTimeout(timer);
			await delay(payload.parameters.retry_after * 1000);
			return sendTelegramMessage(
				runtime,
				chatId,
				htmlText,
				fetchFn,
				timeoutMs,
				1,
			);
		}

		if (!res.ok || payload?.ok === false) {
			const mapped = mapTelegramError(res.status, payload, runtime.botToken);
			return {
				chatId: masked,
				success: false,
				httpStatus: res.status,
				errorCode: mapped.errorCode,
				errorMessage: mapped.errorMessage,
			};
		}

		const msgId =
			typeof payload?.result?.message_id === "number"
				? String(payload.result.message_id)
				: undefined;

		return {
			chatId: masked,
			success: true,
			httpStatus: res.status,
			messageId: msgId,
		};
	} catch (err) {
		const isAbort =
			err instanceof Error &&
			(err.name === "AbortError" ||
				err.message.toLowerCase().includes("abort"));
		const rawErrMsg =
			err instanceof Error
				? scrubSecretToken(err.message, runtime.botToken).slice(0, 140)
				: "Network error";
		return {
			chatId: masked,
			success: false,
			errorCode: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
			errorMessage: isAbort
				? "Telegram API request timed out"
				: `Network error contacting Telegram API: ${rawErrMsg}`,
		};
	} finally {
		clearTimeout(timer);
	}
}

export async function sendTelegramAlert(
	order: INotificationOrderInput,
	options: ITelegramSendOptions = {},
): Promise<ITelegramAlertResult> {
	const runtime = resolveRuntimeConfig(options.configOverride);
	const fetchFn = options.fetchFn ?? fetch;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	if (!runtime.botToken || runtime.chatIds.length === 0) {
		return {
			success: false,
			errorCode: "NOT_CONFIGURED",
			errorMessage: "Telegram configuration is incomplete",
			results: [],
		};
	}

	const htmlText = buildTelegramOrderMessage(order, {
		clientUrl: runtime.clientUrl,
		isTest: options.isTest,
		shopName: options.shopName,
	});

	const settled = await Promise.allSettled(
		runtime.chatIds.map((chatId) =>
			sendTelegramMessage(runtime, chatId, htmlText, fetchFn, timeoutMs),
		),
	);

	const results: ITelegramSingleResult[] = settled.map((entry, idx) =>
		entry.status === "fulfilled"
			? entry.value
			: {
					chatId: maskChatId(runtime.chatIds[idx] ?? ""),
					success: false,
					errorCode: "UNEXPECTED_ERROR",
					errorMessage: "Unexpected failure sending Telegram alert",
				},
	);

	const firstSuccess = results.find((r) => r.success);
	const firstError = results.find((r) => !r.success);

	return {
		success: Boolean(firstSuccess),
		messageId: firstSuccess?.messageId,
		errorCode: firstSuccess ? undefined : firstError?.errorCode,
		errorMessage: firstSuccess ? undefined : firstError?.errorMessage,
		results,
	};
}

export async function sendTelegramCustomHtmlNotice(
	htmlText: string,
	options: Pick<
		ITelegramSendOptions,
		"fetchFn" | "timeoutMs" | "configOverride"
	> = {},
): Promise<ITelegramAlertResult> {
	const runtime = resolveRuntimeConfig(options.configOverride);
	const fetchFn = options.fetchFn ?? fetch;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	if (!runtime.botToken || runtime.chatIds.length === 0) {
		return {
			success: false,
			errorCode: "NOT_CONFIGURED",
			errorMessage: "Telegram configuration is incomplete",
			results: [],
		};
	}

	const safeHtml =
		htmlText.length > TELEGRAM_MAX_MESSAGE_LENGTH
			? htmlText.slice(0, TELEGRAM_MAX_MESSAGE_LENGTH - 1)
			: htmlText;

	const settled = await Promise.allSettled(
		runtime.chatIds.map((chatId) =>
			sendTelegramMessage(runtime, chatId, safeHtml, fetchFn, timeoutMs),
		),
	);

	const results: ITelegramSingleResult[] = settled.map((entry, idx) =>
		entry.status === "fulfilled"
			? entry.value
			: {
					chatId: maskChatId(runtime.chatIds[idx] ?? ""),
					success: false,
					errorCode: "UNEXPECTED_ERROR",
					errorMessage: "Unexpected failure sending Telegram notice",
				},
	);

	const firstSuccess = results.find((r) => r.success);
	const firstError = results.find((r) => !r.success);

	return {
		success: Boolean(firstSuccess),
		messageId: firstSuccess?.messageId,
		errorCode: firstSuccess ? undefined : firstError?.errorCode,
		errorMessage: firstSuccess ? undefined : firstError?.errorMessage,
		results,
	};
}
