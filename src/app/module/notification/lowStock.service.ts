import { AvailabilityStatus } from "../../../generated/prisma/enums";
import config, { parseTelegramChatIds } from "../../config";
import { prisma } from "../../lib/prisma";
import { BrandServices } from "../brand/brand.service";
import {
	escapeTelegramHtml,
	sendTelegramCustomHtmlNotice,
} from "./telegram.service";

export function isProductCurrentlyAvailable(
	product: {
		availabilityStatus: AvailabilityStatus;
		seasonEndsAt?: Date | null;
	},
	now = new Date(),
): boolean {
	if (product.availabilityStatus !== AvailabilityStatus.AVAILABLE) {
		return false;
	}
	if (product.seasonEndsAt && product.seasonEndsAt <= now) {
		return false;
	}
	return true;
}

export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export interface ILowStockCheckTarget {
	key: string;
	productId: string;
	variantId: string | null;
	nameBn: string;
	variantName: string | null;
	stock: number;
	threshold: number;
}

export interface ILowStockTransitionResult {
	shouldAlert: boolean;
	nextIsArmed: boolean;
}

/**
 * Pure state machine for low-stock transitions:
 * - Fires ONCE when stock <= threshold while armed, then disarms.
 * - Re-arms only when stock rises strictly above threshold.
 */
export function evaluateLowStockTransition(
	stock: number,
	threshold: number,
	currentState: { isArmed: boolean } | null,
): ILowStockTransitionResult {
	if (stock <= threshold) {
		const isArmed = currentState ? currentState.isArmed : true;
		return {
			shouldAlert: isArmed,
			nextIsArmed: false,
		};
	}
	return {
		shouldAlert: false,
		nextIsArmed: true,
	};
}

export function buildLowStockAlertHtml(
	items: ILowStockCheckTarget[],
	clientUrl?: string,
): string {
	const header = "⚠️ <b>স্টক কমে গেছে (Low Stock Alert)</b>";
	const lines = items.slice(0, 15).map((item) => {
		const safeName = escapeTelegramHtml(item.nameBn, 90);
		const variantPart = item.variantName
			? ` (${escapeTelegramHtml(item.variantName, 40)})`
			: "";
		return `• <b>${safeName}</b>${variantPart} — বাকি: <b>${item.stock}</b> (সীমা: ${item.threshold})`;
	});
	if (items.length > 15) {
		lines.push(`…আরও ${items.length - 15}টি পণ্য`);
	}
	const adminBase = clientUrl?.trim().replace(/\/+$/, "");
	const footer = adminBase
		? `\n\n<a href="${escapeTelegramHtml(`${adminBase}/admin/products`, 200)}">পণ্য তালিকা দেখুন</a>`
		: "";
	return [header, "", ...lines].join("\n") + footer;
}

export async function checkAndNotifyLowStockForProducts(
	productIds: string[],
	options: { fetchFn?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ alertedCount: number; rearmedCount: number }> {
	const uniqueIds = [...new Set(productIds.filter(Boolean))];
	if (uniqueIds.length === 0) {
		return { alertedCount: 0, rearmedCount: 0 };
	}

	try {
		const [setting, products, brandConfig] = await Promise.all([
			prisma.siteSetting.upsert({
				where: { id: 1 },
				update: {},
				create: { id: 1 },
				select: {
					telegramAlertsEnabled: true,
					telegramExtraChatIds: true,
					lowStockAlertsEnabled: true,
					defaultLowStockThreshold: true,
				},
			}),
			prisma.product.findMany({
				where: { id: { in: uniqueIds } },
				select: {
					id: true,
					nameBn: true,
					stock: true,
					lowStockThreshold: true,
					isActive: true,
					availabilityStatus: true,
					seasonEndsAt: true,
					variants: {
						where: { isActive: true },
						select: {
							id: true,
							nameBn: true,
							stock: true,
							lowStockThreshold: true,
						},
					},
				},
			}),
			BrandServices.getPublishedSiteConfig(),
		]);

		const defaultThreshold =
			setting.defaultLowStockThreshold > 0
				? setting.defaultLowStockThreshold
				: DEFAULT_LOW_STOCK_THRESHOLD;
		const now = new Date();
		const targets: ILowStockCheckTarget[] = [];

		for (const product of products) {
			if (!product.isActive) continue;
			if (!isProductCurrentlyAvailable(product, now)) continue;

			if (product.variants.length > 0) {
				for (const variant of product.variants) {
					targets.push({
						key: `${product.id}:${variant.id}`,
						productId: product.id,
						variantId: variant.id,
						nameBn: product.nameBn,
						variantName: variant.nameBn,
						stock: variant.stock,
						threshold:
							variant.lowStockThreshold ??
							product.lowStockThreshold ??
							defaultThreshold,
					});
				}
			} else {
				targets.push({
					key: product.id,
					productId: product.id,
					variantId: null,
					nameBn: product.nameBn,
					variantName: null,
					stock: product.stock,
					threshold: product.lowStockThreshold ?? defaultThreshold,
				});
			}
		}

		if (targets.length === 0) {
			return { alertedCount: 0, rearmedCount: 0 };
		}

		const existingStates = await prisma.lowStockAlertState.findMany({
			where: { key: { in: targets.map((t) => t.key) } },
		});
		const stateMap = new Map(existingStates.map((s) => [s.key, s]));

		const itemsToAlert: ILowStockCheckTarget[] = [];
		let rearmedCount = 0;

		for (const target of targets) {
			const prev = stateMap.get(target.key) ?? null;
			const transition = evaluateLowStockTransition(
				target.stock,
				target.threshold,
				prev,
			);

			if (transition.shouldAlert) {
				itemsToAlert.push(target);
				await prisma.lowStockAlertState.upsert({
					where: { key: target.key },
					update: {
						threshold: target.threshold,
						lastAlertedStock: target.stock,
						isArmed: false,
						lastAlertedAt: now,
					},
					create: {
						key: target.key,
						productId: target.productId,
						variantId: target.variantId,
						threshold: target.threshold,
						lastAlertedStock: target.stock,
						isArmed: false,
						lastAlertedAt: now,
					},
				});
			} else if (prev && prev.isArmed !== transition.nextIsArmed) {
				await prisma.lowStockAlertState.update({
					where: { key: target.key },
					data: {
						threshold: target.threshold,
						isArmed: transition.nextIsArmed,
					},
				});
				if (transition.nextIsArmed) {
					rearmedCount += 1;
				}
			} else if (!prev && transition.nextIsArmed) {
				// Record baseline armed state lazily only when needed on crossing
			}
		}

		if (
			itemsToAlert.length === 0 ||
			!setting.lowStockAlertsEnabled ||
			!setting.telegramAlertsEnabled ||
			!brandConfig.features.telegramAlerts
		) {
			return { alertedCount: 0, rearmedCount };
		}

		const extraChatIds = parseTelegramChatIds(setting.telegramExtraChatIds);
		const chatIds = [...new Set([...config.telegram.chatIds, ...extraChatIds])];
		if (!config.telegram.botToken || chatIds.length === 0) {
			await prisma.notificationLog.create({
				data: {
					type: "LOW_STOCK",
					channel: "TELEGRAM",
					status: "SKIPPED",
					errorCode: "NOT_CONFIGURED",
					errorMessage: "Telegram configuration is incomplete",
				},
			});
			return { alertedCount: 0, rearmedCount };
		}

		const html = buildLowStockAlertHtml(
			itemsToAlert,
			config.primary_client_url,
		);
		const result = await sendTelegramCustomHtmlNotice(html, {
			fetchFn: options.fetchFn,
			timeoutMs: options.timeoutMs,
			configOverride: { chatIds },
		});

		await prisma.notificationLog.create({
			data: {
				type: "LOW_STOCK",
				channel: "TELEGRAM",
				status: result.success ? "SENT" : "FAILED",
				errorCode: result.errorCode ?? null,
				errorMessage: result.errorMessage ?? null,
				providerMessageId: result.messageId ?? null,
			},
		});

		return {
			alertedCount: result.success ? itemsToAlert.length : 0,
			rearmedCount,
		};
	} catch {
		return { alertedCount: 0, rearmedCount: 0 };
	}
}
