export type BrandAssetKind = "logo" | "favicon" | "ogImage";

export interface IValidatedImageInfo {
	format: "png" | "jpeg" | "webp";
	width: number;
	height: number;
	sizeBytes: number;
}

const ASSET_LIMITS: Record<
	BrandAssetKind,
	{ maxBytes: number; maxWidth: number; maxHeight: number }
> = {
	logo: { maxBytes: 2 * 1024 * 1024, maxWidth: 1600, maxHeight: 1600 },
	favicon: { maxBytes: 512 * 1024, maxWidth: 512, maxHeight: 512 },
	ogImage: { maxBytes: 3 * 1024 * 1024, maxWidth: 2400, maxHeight: 1600 },
};

function parsePngDimensions(
	buf: Buffer,
): { width: number; height: number } | null {
	if (buf.length < 24) return null;
	if (
		buf[0] !== 0x89 ||
		buf[1] !== 0x50 ||
		buf[2] !== 0x4e ||
		buf[3] !== 0x47
	) {
		return null;
	}
	return {
		width: buf.readUInt32BE(16),
		height: buf.readUInt32BE(20),
	};
}

function parseJpegDimensions(
	buf: Buffer,
): { width: number; height: number } | null {
	if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
	let offset = 2;
	while (offset + 4 < buf.length) {
		if (buf[offset] !== 0xff) break;
		const marker = buf[offset + 1];
		if (marker === 0xd9 || marker === 0xda) break;
		if (marker >= 0xc0 && marker <= 0xc3 && offset + 9 < buf.length) {
			const height = buf.readUInt16BE(offset + 5);
			const width = buf.readUInt16BE(offset + 7);
			return { width, height };
		}
		const segLen = buf.readUInt16BE(offset + 2);
		if (segLen < 2) break;
		offset += 2 + segLen;
	}
	return null;
}

function parseWebpDimensions(
	buf: Buffer,
): { width: number; height: number } | null {
	if (
		buf.length < 30 ||
		buf.toString("ascii", 0, 4) !== "RIFF" ||
		buf.toString("ascii", 8, 12) !== "WEBP"
	) {
		return null;
	}
	const chunk = buf.toString("ascii", 12, 16);
	if (chunk === "VP8 " && buf.length >= 30) {
		const width = buf.readUInt16LE(26) & 0x3fff;
		const height = buf.readUInt16LE(28) & 0x3fff;
		return { width, height };
	}
	if (chunk === "VP8L" && buf.length >= 25) {
		const b1 = buf[21];
		const b2 = buf[22];
		const b3 = buf[23];
		const b4 = buf[24];
		const width = 1 + (((b2 & 0x3f) << 8) | b1);
		const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
		return { width, height };
	}
	if (chunk === "VP8X" && buf.length >= 30) {
		const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
		const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
		return { width, height };
	}
	return null;
}

export function validateRasterImageBuffer(
	buf: Buffer,
	kind: BrandAssetKind,
): { ok: true; info: IValidatedImageInfo } | { ok: false; reason: string } {
	if (!buf || buf.length === 0) {
		return { ok: false, reason: "Empty image buffer" };
	}

	const limits = ASSET_LIMITS[kind];
	if (buf.length > limits.maxBytes) {
		return {
			ok: false,
			reason: `File size exceeds ${Math.round(limits.maxBytes / 1024)} KB limit for ${kind}`,
		};
	}

	// Explicitly reject SVG or HTML/XML payloads even if mime header was spoofed
	const headAscii = buf
		.subarray(0, 256)
		.toString("utf8")
		.trimStart()
		.toLowerCase();
	if (
		headAscii.startsWith("<svg") ||
		headAscii.startsWith("<?xml") ||
		headAscii.includes("<svg")
	) {
		return {
			ok: false,
			reason: "SVG images are not allowed; upload PNG, WebP, or JPG only",
		};
	}

	let format: "png" | "jpeg" | "webp" | null = null;
	let dims: { width: number; height: number } | null = null;

	const png = parsePngDimensions(buf);
	if (png) {
		format = "png";
		dims = png;
	} else {
		const jpg = parseJpegDimensions(buf);
		if (jpg) {
			format = "jpeg";
			dims = jpg;
		} else {
			const webp = parseWebpDimensions(buf);
			if (webp) {
				format = "webp";
				dims = webp;
			}
		}
	}

	if (!format || !dims || dims.width <= 0 || dims.height <= 0) {
		return {
			ok: false,
			reason:
				"Invalid image format. Only valid PNG, JPG, or WebP files are accepted",
		};
	}

	if (dims.width > limits.maxWidth || dims.height > limits.maxHeight) {
		return {
			ok: false,
			reason: `Image dimensions (${dims.width}x${dims.height}) exceed max ${limits.maxWidth}x${limits.maxHeight}px for ${kind}`,
		};
	}

	return {
		ok: true,
		info: {
			format,
			width: dims.width,
			height: dims.height,
			sizeBytes: buf.length,
		},
	};
}
