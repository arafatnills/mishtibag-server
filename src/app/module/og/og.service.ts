import config from "../../config";
import { prisma } from "../../lib/prisma";
import { DEFAULT_SITE_BRAND } from "../brand/brand.defaults";
import { BrandServices } from "../brand/brand.service";

export interface IOgDocumentData {
	html: string;
	cacheControl: string;
}

const DEFAULT_CLIENT_HTTPS_URL = "https://mishtibag-client.vercel.app";

const CLOUDINARY_UPLOAD_REGEX =
	/^(https?:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload)\/(.+)$/i;

const CLOUDINARY_TRANSFORM_SEGMENT_REGEX =
	/^(?:[a-z]{1,4}_[^/,]+)(?:,[a-z]{1,4}_[^/,]+)*$/i;

export const escapeHtml = (value: unknown): string => {
	const str = typeof value === "string" ? value : String(value ?? "");
	return str
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
};

export const stripHtmlAndClamp = (raw: unknown, maxLen = 160): string => {
	if (typeof raw !== "string") return "";
	const withoutScripts = raw
		.replace(/<script[\s\S]*?<\/script>/gi, " ")
		.replace(/<style[\s\S]*?<\/style>/gi, " ");
	const plain = withoutScripts
		.replace(/<[^>]*>/g, " ")
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/gi, "'")
		.replace(/\s+/g, " ")
		.trim();

	if (plain.length <= maxLen) return plain;
	const sliced = plain.slice(0, Math.max(1, maxLen - 3));
	const lastSpace = sliced.lastIndexOf(" ");
	const cut =
		lastSpace > Math.floor(maxLen * 0.6) ? sliced.slice(0, lastSpace) : sliced;
	return `${cut.trimEnd()}...`;
};

export const resolveCanonicalClientOrigin = (
	overrideOrigin?: string,
): string => {
	const raw = (overrideOrigin || config.primary_client_url || "").trim();
	if (!raw) return DEFAULT_CLIENT_HTTPS_URL;
	const cleaned = raw.replace(/\/+$/, "");
	if (cleaned.startsWith("https://")) return cleaned;
	if (cleaned.startsWith("http://")) {
		if (
			cleaned.startsWith("http://localhost") ||
			cleaned.startsWith("http://127.0.0.1")
		) {
			return DEFAULT_CLIENT_HTTPS_URL;
		}
		return `https://${cleaned.slice("http://".length)}`;
	}
	return `https://${cleaned.replace(/^\/+/, "")}`;
};

export const toAbsoluteHttpsUrl = (
	rawUrl: string | null | undefined,
	clientOrigin: string,
	fallbackPath = "/logo.png",
): string => {
	const safeOrigin = resolveCanonicalClientOrigin(clientOrigin);
	const candidate = (rawUrl || "").trim() || fallbackPath;

	if (candidate.startsWith("https://")) {
		return candidate;
	}
	if (candidate.startsWith("http://")) {
		return `https://${candidate.slice("http://".length)}`;
	}
	if (candidate.startsWith("//")) {
		return `https:${candidate}`;
	}
	const path = candidate.startsWith("/") ? candidate : `/${candidate}`;
	return `${safeOrigin}${path}`;
};

export const transformCloudinaryOgImage = (absoluteUrl: string): string => {
	const match = absoluteUrl.match(CLOUDINARY_UPLOAD_REGEX);
	if (!match) return absoluteUrl;

	const prefix = match[1].replace(/^http:\/\//i, "https://");
	const rest = match[2];
	const ogTransform = "f_jpg,q_auto:good,w_1200,h_630,c_pad,b_auto";

	const slashIdx = rest.indexOf("/");
	if (slashIdx > 0) {
		const firstSeg = rest.slice(0, slashIdx);
		if (CLOUDINARY_TRANSFORM_SEGMENT_REGEX.test(firstSeg)) {
			const tail = rest.slice(slashIdx + 1);
			return `${prefix}/${ogTransform}/${tail}`;
		}
	}

	return `${prefix}/${ogTransform}/${rest}`;
};

interface IOgTemplateParams {
	type: "product" | "website";
	siteName: string;
	title: string;
	description: string;
	canonicalUrl: string;
	imageUrl: string;
	imageAlt: string;
	priceAmount?: number;
}

export const buildOgHtmlDocument = (params: IOgTemplateParams): string => {
	const safeSiteName = escapeHtml(params.siteName);
	const safeTitle = escapeHtml(params.title);
	const safeDesc = escapeHtml(params.description);
	const safeUrl = escapeHtml(params.canonicalUrl);
	const safeImage = escapeHtml(params.imageUrl);
	const safeImageAlt = escapeHtml(params.imageAlt);

	const priceMeta =
		params.type === "product" &&
		typeof params.priceAmount === "number" &&
		Number.isFinite(params.priceAmount)
			? `\n\t<meta property="product:price:amount" content="${escapeHtml(String(params.priceAmount))}" />\n\t<meta property="product:price:currency" content="BDT" />`
			: "";

	// Client URL JSON-escaped for safe JS human fallback redirect (crawlers do not execute JS)
	const safeJsUrl = JSON.stringify(params.canonicalUrl).replace(
		/</g,
		"\\u003c",
	);

	return `<!doctype html>
<html lang="bn">
<head>
\t<meta charset="utf-8" />
\t<meta name="viewport" content="width=device-width, initial-scale=1" />
\t<title>${safeTitle}</title>
\t<meta name="description" content="${safeDesc}" />
\t<link rel="canonical" href="${safeUrl}" />
\t<meta property="og:type" content="${params.type}" />
\t<meta property="og:locale" content="bn_BD" />
\t<meta property="og:site_name" content="${safeSiteName}" />
\t<meta property="og:title" content="${safeTitle}" />
\t<meta property="og:description" content="${safeDesc}" />
\t<meta property="og:url" content="${safeUrl}" />
\t<meta property="og:image" content="${safeImage}" />
\t<meta property="og:image:secure_url" content="${safeImage}" />
\t<meta property="og:image:width" content="1200" />
\t<meta property="og:image:height" content="630" />
\t<meta property="og:image:alt" content="${safeImageAlt}" />${priceMeta}
\t<meta name="twitter:card" content="summary_large_image" />
\t<meta name="twitter:title" content="${safeTitle}" />
\t<meta name="twitter:description" content="${safeDesc}" />
\t<meta name="twitter:image" content="${safeImage}" />
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:48px auto;padding:0 16px;color:#1B2B1F;background:#fff;">
\t<h1 style="font-size:20px;margin-bottom:8px;">${safeTitle}</h1>
\t<p style="font-size:15px;line-height:1.6;color:#5F6B62;margin-bottom:20px;">${safeDesc}</p>
\t<a href="${safeUrl}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#0A7D35;color:#fff;text-decoration:none;font-weight:600;">${safeSiteName} — পণ্যটি দেখুন</a>
\t<script>
\t\tif (typeof window !== "undefined" && !/(bot|crawl|spider|facebook|facebot|whatsapp|telegram|discord|twitter|linkedin|slack|pinterest|skype|applebot|embedly|vkshare|redditbot|quora|outbrain)/i.test(navigator.userAgent)) {
\t\t\twindow.location.replace(${safeJsUrl});
\t\t}
\t</script>
</body>
</html>`;
};

const normalizeLookupKey = (raw: string | undefined | null): string => {
	if (!raw) return "";
	let decoded = raw.trim();
	try {
		decoded = decodeURIComponent(decoded);
	} catch {
		// keep raw trimmed value if malformed percent encoding
	}
	return decoded.replace(/\/+$/, "").trim();
};

const getProductOgHtml = async (params: {
	slugOrId?: string;
	querySlug?: string;
	clientOrigin?: string;
}): Promise<IOgDocumentData> => {
	const clientOrigin = resolveCanonicalClientOrigin(params.clientOrigin);

	// 1. Load site mode and brand config safely (fail-open / safe defaults)
	const siteStatus = await BrandServices.getSiteStatusFailOpen();
	let brand = {
		shopName: DEFAULT_SITE_BRAND.shopName,
		shopNameEn: DEFAULT_SITE_BRAND.shopNameEn,
		tagline: DEFAULT_SITE_BRAND.tagline,
		taglineEn: DEFAULT_SITE_BRAND.taglineEn,
		ogImageUrl: DEFAULT_SITE_BRAND.ogImageUrl,
		logoAlt: DEFAULT_SITE_BRAND.logoAlt,
		logoAltEn: DEFAULT_SITE_BRAND.logoAltEn,
	};

	try {
		const pub = await BrandServices.getPublishedSiteConfig();
		brand = {
			shopName: pub.shopName || brand.shopName,
			shopNameEn: pub.shopNameEn || brand.shopNameEn,
			tagline: pub.tagline || brand.tagline,
			taglineEn: pub.taglineEn || brand.taglineEn,
			ogImageUrl: pub.ogImageUrl || brand.ogImageUrl,
			logoAlt: pub.logoAlt || brand.logoAlt,
			logoAltEn: pub.logoAltEn || brand.logoAltEn,
		};
	} catch {
		// Fallback to DEFAULT_SITE_BRAND without crashing OG preview
	}

	const siteName = brand.shopNameEn || brand.shopName || "Mishtibag";
	const defaultOgImage = transformCloudinaryOgImage(
		toAbsoluteHttpsUrl(brand.ogImageUrl, clientOrigin),
	);
	const defaultDescription =
		stripHtmlAndClamp(brand.tagline || brand.taglineEn, 160) ||
		"১০০% খাঁটি ও ভেজালমুক্ত আম, খেজুরের পাটালি গুড় ও প্রাকৃতিক মধু — সারা বাংলাদেশে হোম ডেলিভারি।";

	// 2. When site is suspended, NEVER query or leak product metadata
	if (siteStatus.suspended) {
		const suspendedTitle = `${siteStatus.title || brand.shopName} | ${siteName}`;
		const suspendedDesc =
			stripHtmlAndClamp(
				siteStatus.message || siteStatus.messageEn || defaultDescription,
				160,
			) || defaultDescription;

		return {
			html: buildOgHtmlDocument({
				type: "website",
				siteName,
				title: suspendedTitle,
				description: suspendedDesc,
				canonicalUrl: `${clientOrigin}/`,
				imageUrl: defaultOgImage,
				imageAlt: brand.logoAltEn || brand.logoAlt || siteName,
			}),
			cacheControl: "no-store",
		};
	}

	// 3. Determine lookup key (supports /products/:slug and /products/view?slug=...)
	const rawSlugOrId = normalizeLookupKey(params.slugOrId);
	const lookupKey =
		!rawSlugOrId || rawSlugOrId === "view"
			? normalizeLookupKey(params.querySlug)
			: rawSlugOrId;

	if (lookupKey) {
		try {
			const product = await prisma.product.findFirst({
				where: {
					isActive: true,
					OR: [{ slug: lookupKey }, { id: lookupKey }],
				},
				select: {
					id: true,
					slug: true,
					nameBn: true,
					nameEn: true,
					shortDescription: true,
					description: true,
					metaTitle: true,
					metaDescription: true,
					effectivePrice: true,
					images: {
						orderBy: { sortOrder: "asc" },
						take: 1,
						select: { url: true, alt: true },
					},
				},
			});

			if (product) {
				const primaryName =
					(product.metaTitle || "").trim() ||
					(product.nameEn && product.nameBn && product.nameEn !== product.nameBn
						? `${product.nameBn} (${product.nameEn})`
						: product.nameBn || product.nameEn);

				const title = primaryName.includes(siteName)
					? primaryName
					: `${primaryName} | ${siteName}`;

				const rawSummary =
					product.metaDescription ||
					product.shortDescription ||
					product.description ||
					defaultDescription;
				const plainSummary = stripHtmlAndClamp(rawSummary, 145);
				const description = stripHtmlAndClamp(
					`৳${product.effectivePrice}${plainSummary ? ` — ${plainSummary}` : ""}`,
					160,
				);

				const rawProductImg = product.images[0]?.url || brand.ogImageUrl;
				const imageUrl = transformCloudinaryOgImage(
					toAbsoluteHttpsUrl(rawProductImg, clientOrigin),
				);
				const imageAlt =
					product.images[0]?.alt ||
					product.nameBn ||
					product.nameEn ||
					siteName;

				const canonicalUrl = `${clientOrigin}/products/${encodeURIComponent(product.slug)}/`;

				return {
					html: buildOgHtmlDocument({
						type: "product",
						siteName,
						title,
						description,
						canonicalUrl,
						imageUrl,
						imageAlt,
						priceAmount: product.effectivePrice,
					}),
					cacheControl:
						"public, max-age=60, s-maxage=300, stale-while-revalidate=600",
				};
			}
		} catch {
			// Fall back cleanly to default site OG instead of failing with HTTP 500
		}
	}

	// 4. Fallback for missing, invalid, or unpublished/inactive products
	const defaultTitle = `${siteName} — ${brand.taglineEn || brand.shopName}`;
	return {
		html: buildOgHtmlDocument({
			type: "website",
			siteName,
			title: defaultTitle,
			description: defaultDescription,
			canonicalUrl: `${clientOrigin}/`,
			imageUrl: defaultOgImage,
			imageAlt: brand.logoAltEn || brand.logoAlt || siteName,
		}),
		cacheControl: "public, max-age=60, s-maxage=120",
	};
};

export const OgServices = {
	escapeHtml,
	stripHtmlAndClamp,
	resolveCanonicalClientOrigin,
	toAbsoluteHttpsUrl,
	transformCloudinaryOgImage,
	buildOgHtmlDocument,
	getProductOgHtml,
};
