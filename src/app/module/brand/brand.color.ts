import {
	DEFAULT_THEME_PALETTE,
	type IBrandDerivedPalette,
	type IBrandThemeInput,
} from "./brand.defaults";

export const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
export const MIN_AA_CONTRAST = 4.5;

export interface IContrastCheckItem {
	id: string;
	label: string;
	foreground: string;
	background: string;
	ratio: number;
	passed: boolean;
	suggestedFix?: string;
}

export function normalizeHex(hex: string): string {
	return hex.trim().toUpperCase();
}

export function isValidHexColor(hex: string): boolean {
	return HEX_COLOR_RE.test(hex.trim());
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
	const clean = normalizeHex(hex).slice(1);
	return {
		r: Number.parseInt(clean.slice(0, 2), 16),
		g: Number.parseInt(clean.slice(2, 4), 16),
		b: Number.parseInt(clean.slice(4, 6), 16),
	};
}

export function rgbToHex(r: number, g: number, b: number): string {
	const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
	return `#${[clamp(r), clamp(g), clamp(b)]
		.map((v) => v.toString(16).padStart(2, "0").toUpperCase())
		.join("")}`;
}

export function rgbToHsl(
	r: number,
	g: number,
	b: number,
): { h: number; s: number; l: number } {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const l = (max + min) / 2;
	if (max === min) {
		return { h: 0, s: 0, l: l * 100 };
	}
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = 0;
	if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
	else if (max === gn) h = (bn - rn) / d + 2;
	else h = (rn - gn) / d + 4;
	h /= 6;
	return { h: h * 360, s: s * 100, l: l * 100 };
}

export function hslToHex(h: number, s: number, l: number): string {
	const hn = (((h % 360) + 360) % 360) / 360;
	const sn = Math.max(0, Math.min(100, s)) / 100;
	const ln = Math.max(0, Math.min(100, l)) / 100;

	if (sn === 0) {
		const v = Math.round(ln * 255);
		return rgbToHex(v, v, v);
	}

	const hue2rgb = (p: number, q: number, t: number) => {
		let tt = t;
		if (tt < 0) tt += 1;
		if (tt > 1) tt -= 1;
		if (tt < 1 / 6) return p + (q - p) * 6 * tt;
		if (tt < 1 / 2) return q;
		if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
		return p;
	};

	const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
	const p = 2 * ln - q;
	const r = hue2rgb(p, q, hn + 1 / 3) * 255;
	const g = hue2rgb(p, q, hn) * 255;
	const b = hue2rgb(p, q, hn - 1 / 3) * 255;
	return rgbToHex(r, g, b);
}

export function relativeLuminance(hex: string): number {
	const { r, g, b } = hexToRgb(hex);
	const lin = [r, g, b].map((c) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

export function contrastRatio(fgHex: string, bgHex: string): number {
	const l1 = relativeLuminance(fgHex);
	const l2 = relativeLuminance(bgHex);
	const lighter = Math.max(l1, l2);
	const darker = Math.min(l1, l2);
	const raw = (lighter + 0.05) / (darker + 0.05);
	return Math.round(raw * 100) / 100;
}

export function mixHex(hexA: string, hexB: string, ratioB: number): string {
	const a = hexToRgb(hexA);
	const b = hexToRgb(hexB);
	const t = Math.max(0, Math.min(1, ratioB));
	return rgbToHex(
		a.r + (b.r - a.r) * t,
		a.g + (b.g - a.g) * t,
		a.b + (b.b - a.b) * t,
	);
}

export function suggestAccessibleForeground(
	fgHex: string,
	bgHex: string,
	minRatio = MIN_AA_CONTRAST,
): string {
	const { r, g, b } = hexToRgb(fgHex);
	const { h, s, l } = rgbToHsl(r, g, b);
	const bgLum = relativeLuminance(bgHex);
	const step = bgLum > 0.5 ? -2 : 2;
	let currentL = l;
	for (let i = 0; i < 50; i++) {
		currentL = Math.max(0, Math.min(100, currentL + step));
		const candidate = hslToHex(h, s, currentL);
		if (contrastRatio(candidate, bgHex) >= minRatio) {
			return candidate;
		}
		if (currentL === 0 || currentL === 100) break;
	}
	return bgLum > 0.5 ? "#111827" : "#FFFFFF";
}

/**
 * Deterministically computes hover, soft tint, mint, and border variants.
 * Reproduces Mishtibag's exact default tokens when default base colors are selected.
 */
export function deriveThemePalette(
	theme: IBrandThemeInput,
): IBrandDerivedPalette {
	const primary = normalizeHex(theme.primary);
	const accent = normalizeHex(theme.accent);
	const danger = normalizeHex(theme.danger);
	const background = normalizeHex(theme.background);
	const mutedText = normalizeHex(theme.mutedText);

	const { r, g, b } = hexToRgb(primary);
	const hsl = rgbToHsl(r, g, b);

	const isDefaultPrimary = primary === DEFAULT_THEME_PALETTE.primary;
	const isDefaultAccent = accent === DEFAULT_THEME_PALETTE.accent;
	const isDefaultDanger = danger === DEFAULT_THEME_PALETTE.danger;

	const computedHover =
		theme.primaryHover && isValidHexColor(theme.primaryHover)
			? normalizeHex(theme.primaryHover)
			: isDefaultPrimary
				? "#076A2C"
				: hslToHex(hsl.h, Math.min(95, hsl.s + 3), Math.max(10, hsl.l - 5.5));

	const primaryMid = isDefaultPrimary
		? "#2B9044"
		: hslToHex(hsl.h, Math.max(30, hsl.s - 10), Math.min(55, hsl.l + 11));

	const secondary = isDefaultPrimary
		? "#E9F7E6"
		: mixHex(background, primary, 0.09);
	const mintAccent = isDefaultPrimary
		? "#CBF9CC"
		: mixHex(background, primary, 0.22);
	const headerTint = isDefaultPrimary
		? "#D8EFD1"
		: mixHex(background, primary, 0.14);
	const accentTint = isDefaultAccent
		? "#FEF7E6"
		: mixHex(background, accent, 0.11);
	const dangerTint = isDefaultDanger
		? "#FDECEE"
		: mixHex(background, danger, 0.08);
	const dangerBorder = isDefaultDanger
		? "#F6C9CD"
		: mixHex(background, danger, 0.25);
	const textDisabled =
		mutedText === DEFAULT_THEME_PALETTE.mutedText
			? "#98A39A"
			: mixHex(mutedText, background, 0.45);

	return {
		primaryHover: computedHover,
		primaryMid,
		secondary,
		mintAccent,
		headerTint,
		accentTint,
		dangerTint,
		dangerBorder,
		textDisabled,
		ring: primary,
	};
}

export function evaluateThemeContrast(theme: IBrandThemeInput): {
	valid: boolean;
	checks: IContrastCheckItem[];
	failures: IContrastCheckItem[];
} {
	const derived = deriveThemePalette(theme);
	const pairs: Array<{
		id: string;
		label: string;
		foreground: string;
		background: string;
		adjustTarget: "fg" | "bg";
	}> = [
		{
			id: "primary-button",
			label: "White text on Primary color",
			foreground: "#FFFFFF",
			background: normalizeHex(theme.primary),
			adjustTarget: "bg",
		},
		{
			id: "primary-hover-button",
			label: "White text on Primary Hover color",
			foreground: "#FFFFFF",
			background: derived.primaryHover,
			adjustTarget: "bg",
		},
		{
			id: "text-on-background",
			label: "Primary Text on Page Background",
			foreground: normalizeHex(theme.textColor),
			background: normalizeHex(theme.background),
			adjustTarget: "fg",
		},
		{
			id: "text-on-surface",
			label: "Primary Text on Card Surface",
			foreground: normalizeHex(theme.textColor),
			background: normalizeHex(theme.surface),
			adjustTarget: "fg",
		},
		{
			id: "muted-on-background",
			label: "Muted Text on Page Background",
			foreground: normalizeHex(theme.mutedText),
			background: normalizeHex(theme.background),
			adjustTarget: "fg",
		},
		{
			id: "muted-on-surface",
			label: "Muted Text on Card Surface",
			foreground: normalizeHex(theme.mutedText),
			background: normalizeHex(theme.surface),
			adjustTarget: "fg",
		},
		{
			id: "danger-contrast",
			label: "Danger Text on White / Button",
			foreground: normalizeHex(theme.danger),
			background: "#FFFFFF",
			adjustTarget: "fg",
		},
	];

	const checks: IContrastCheckItem[] = pairs.map((p) => {
		const ratio = contrastRatio(p.foreground, p.background);
		const passed = ratio >= MIN_AA_CONTRAST;
		const suggestedFix = passed
			? undefined
			: p.adjustTarget === "fg"
				? suggestAccessibleForeground(p.foreground, p.background)
				: suggestAccessibleForeground(p.background, p.foreground);
		return {
			id: p.id,
			label: p.label,
			foreground: p.foreground,
			background: p.background,
			ratio,
			passed,
			suggestedFix,
		};
	});

	const failures = checks.filter((c) => !c.passed);
	return {
		valid: failures.length === 0,
		checks,
		failures,
	};
}
