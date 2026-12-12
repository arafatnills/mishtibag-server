import { prisma } from "../app/lib/prisma";
import {
	DEFAULT_BRAND_FEATURES,
	DEFAULT_SITE_BRAND,
	DEFAULT_SITE_SUSPENDED,
	DEFAULT_THEME_PALETTE,
} from "../app/module/brand/brand.defaults";
import { invalidateBrandCache } from "../app/module/brand/brand.service";

function getArg(flag: string): string | undefined {
	const idx = process.argv.indexOf(flag);
	if (idx === -1) return undefined;
	return process.argv[idx + 1];
}

function cleanText(
	raw: string | undefined,
	maxLen: number,
): string | undefined {
	if (raw === undefined) return undefined;
	return (
		raw
			.replace(/<[^>]*>/g, "")
			// biome-ignore lint/suspicious/noControlCharactersInRegex: Strip control bytes cleanly
			.replace(/[\u0000-\u001F\u007F]/g, "")
			.trim()
			.slice(0, maxLen)
	);
}

async function main() {
	const positional = process.argv
		.slice(2)
		.find((a) => !a.startsWith("-"))
		?.toLowerCase();

	if (positional !== "live" && positional !== "suspended") {
		console.error(
			'Usage: npm run site:mode -- live | suspended [--message "..."] [--title "..."] [--reason "..."]',
		);
		process.exitCode = 1;
		return;
	}

	const siteEnabled = positional === "live";
	const title = cleanText(getArg("--title"), 120);
	const titleEn = cleanText(getArg("--title-en"), 120);
	const message = cleanText(getArg("--message"), 600);
	const messageEn = cleanText(getArg("--message-en"), 600);
	const reason = cleanText(getArg("--reason"), 300);

	await prisma.siteBrand.upsert({
		where: { id: 1 },
		update: {},
		create: {
			id: 1,
			version: 1,
			siteEnabled: true,
			shopName: DEFAULT_SITE_BRAND.shopName,
			shopNameEn: DEFAULT_SITE_BRAND.shopNameEn,
			tagline: DEFAULT_SITE_BRAND.tagline,
			taglineEn: DEFAULT_SITE_BRAND.taglineEn,
			logoUrl: DEFAULT_SITE_BRAND.logoUrl,
			logoAlt: DEFAULT_SITE_BRAND.logoAlt,
			logoAltEn: DEFAULT_SITE_BRAND.logoAltEn,
			faviconUrl: DEFAULT_SITE_BRAND.faviconUrl,
			ogImageUrl: DEFAULT_SITE_BRAND.ogImageUrl,
			phone: DEFAULT_SITE_BRAND.phone,
			whatsappNumber: DEFAULT_SITE_BRAND.whatsappNumber,
			email: DEFAULT_SITE_BRAND.email,
			address: DEFAULT_SITE_BRAND.address,
			addressEn: DEFAULT_SITE_BRAND.addressEn,
			facebookUrl: DEFAULT_SITE_BRAND.facebookUrl,
			instagramUrl: DEFAULT_SITE_BRAND.instagramUrl,
			youtubeUrl: DEFAULT_SITE_BRAND.youtubeUrl,
			tiktokUrl: DEFAULT_SITE_BRAND.tiktokUrl,
			theme: DEFAULT_THEME_PALETTE as object,
			radius: DEFAULT_SITE_BRAND.radius,
			buttonStyle: DEFAULT_SITE_BRAND.buttonStyle,
			headerStyle: DEFAULT_SITE_BRAND.headerStyle,
			features: DEFAULT_BRAND_FEATURES as object,
		},
	});

	const updated = await prisma.siteBrand.update({
		where: { id: 1 },
		data: {
			siteEnabled,
			...(title ? { suspendedTitle: title } : {}),
			...(titleEn ? { suspendedTitleEn: titleEn } : {}),
			...(message ? { suspendedMessage: message } : {}),
			...(messageEn ? { suspendedMessageEn: messageEn } : {}),
			...(reason !== undefined ? { suspendedReason: reason } : {}),
			suspendedUpdatedAt: new Date(),
		},
	});

	invalidateBrandCache();

	await prisma.auditLog.create({
		data: {
			actorRole: "CLI_OPERATOR",
			action: siteEnabled ? "SITE_MODE_CLI_LIVE" : "SITE_MODE_CLI_SUSPENDED",
			resource: "site_mode",
			details: {
				mode: positional.toUpperCase(),
				reason: reason ?? null,
			},
		},
	});

	console.log(
		`Site mode updated to ${updated.siteEnabled ? "LIVE" : "SUSPENDED"} (${updated.suspendedTitleEn || DEFAULT_SITE_SUSPENDED.titleEn}).`,
	);
}

main()
	.catch((err) => {
		console.error(
			"Failed to update site mode:",
			err instanceof Error ? err.message : "unknown_error",
		);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
