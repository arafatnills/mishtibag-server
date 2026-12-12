import { formatDhakaDateKey } from "../../utils/helpers";

export interface IDhakaNowInfo {
	dateKey: string; // YYYY-MM-DD
	timeHHMM: string; // HH:MM (24h)
	weekday: number; // 0 (Sun) .. 6 (Sat)
}

export function getDhakaNowInfo(now = new Date()): IDhakaNowInfo {
	const dateKey = formatDhakaDateKey(now);
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone: "Asia/Dhaka",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
	}).formatToParts(now);
	const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
	const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
	return {
		dateKey,
		timeHHMM: `${hour === "24" ? "00" : hour}:${minute}`,
		weekday: getDhakaWeekday(dateKey),
	};
}

export function getDhakaWeekday(dateKey: string): number {
	const d = new Date(`${dateKey}T12:00:00Z`);
	return Number.isNaN(d.getTime()) ? 0 : d.getUTCDay();
}

export function addDhakaDays(dateKey: string, days: number): string {
	const base = Date.parse(`${dateKey}T12:00:00Z`);
	if (Number.isNaN(base)) return dateKey;
	return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

export function parseAllowedWeekdays(raw: string | null | undefined): Set<number> {
	const set = new Set<number>();
	for (const part of String(raw ?? "0,1,2,3,4,5,6").split(",")) {
		const n = Number.parseInt(part.trim(), 10);
		if (Number.isInteger(n) && n >= 0 && n <= 6) {
			set.add(n);
		}
	}
	return set.size > 0 ? set : new Set([0, 1, 2, 3, 4, 5, 6]);
}

export function computeAllowedDeliveryDateWindow(params: {
	now?: Date;
	minLeadDays: number;
	maxAdvanceDays: number;
	cutoffTime: string;
	isPreOrder?: boolean;
	preOrderFrom?: Date | null;
	preOrderTo?: Date | null;
}) {
	const now = params.now ?? new Date();
	const nowInfo = getDhakaNowInfo(now);
	const baseLead = Math.max(0, params.minLeadDays);
	const cutoffPassed =
		/^\d{2}:\d{2}$/.test(params.cutoffTime) &&
		nowInfo.timeHHMM >= params.cutoffTime;
	const effectiveLead = cutoffPassed ? baseLead + 1 : baseLead;

	let minDate = addDhakaDays(nowInfo.dateKey, effectiveLead);
	let maxDate = addDhakaDays(
		nowInfo.dateKey,
		Math.max(effectiveLead, params.maxAdvanceDays),
	);

	if (params.isPreOrder) {
		if (params.preOrderFrom) {
			const poFrom = formatDhakaDateKey(params.preOrderFrom);
			if (poFrom > minDate) minDate = poFrom;
		}
		if (params.preOrderTo) {
			maxDate = formatDhakaDateKey(params.preOrderTo);
		}
	}

	return {
		todayKey: nowInfo.dateKey,
		currentTimeDhaka: nowInfo.timeHHMM,
		cutoffPassed,
		minDate,
		maxDate,
	};
}

export function enumerateDateKeys(
	minDate: string,
	maxDate: string,
	maxCount = 45,
): string[] {
	if (minDate > maxDate) return [];
	const list: string[] = [];
	let cur = minDate;
	while (cur <= maxDate && list.length < maxCount) {
		list.push(cur);
		cur = addDhakaDays(cur, 1);
	}
	return list;
}

export function validateDeliveryDateSelection(params: {
	dateKey: string;
	minDate: string;
	maxDate: string;
	allowedWeekdays: Set<number>;
	blackoutDates: Set<string>;
}): { ok: true } | { ok: false; message: string } {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(params.dateKey)) {
		return { ok: false, message: "সঠিক ডেলিভারি তারিখ দিন (YYYY-MM-DD)" };
	}
	if (params.dateKey < params.minDate || params.dateKey > params.maxDate) {
		return {
			ok: false,
			message: `নির্বাচিত তারিখে (${params.dateKey}) ডেলিভারি বুকিং খোলা নেই`,
		};
	}
	if (!params.allowedWeekdays.has(getDhakaWeekday(params.dateKey))) {
		return {
			ok: false,
			message: "নির্বাচিত দিনটি ডেলিভারি সপ্তাহের দিনের মধ্যে নয়",
		};
	}
	if (params.blackoutDates.has(params.dateKey)) {
		return {
			ok: false,
			message: "নির্বাচিত তারিখে ডেলিভারি বন্ধ রয়েছে (ব্ল্যাকআউট দিন)",
		};
	}
	return { ok: true };
}
