// Dates on an entry (started_on, finished_on): a whole day, or just a month, or just a year, because
// nobody remembers the day they finished a manga in 2019, but they remember "2019". They're stored
// as text in exactly three shapes:
//
//   "2019"        a year
//   "2019-03"     a month
//   "2019-03-04"  a day (a local calendar date, never shifted by time zones)
//
// Everything that reads, checks, orders or shows one of these goes through this file, in the main
// process and in the window alike. Plain functions with no clock of their own: "today" is passed in
// as "YYYY-MM-DD", so tests can pin it.

export type DatePrecision = "year" | "month" | "day";

export interface DateParts {
	year: number;
	month: number | null; // 1–12
	day: number | null;
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The stored shape. Shape only: dateParts also checks that the day exists. */
const STORED = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

const pad = (n: number) => String(n).padStart(2, "0");

/** 1–31: how many days the month has that year (February knows about leap years). */
export function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The stored form for a year, a month or a day, or null when there's no such date (month 13, 30 Feb). */
export function makeDate(year: number, month: number | null = null, day: number | null = null): string | null {
	if (!Number.isInteger(year) || year < 1000 || year > 9999) return null;
	if (month === null) return day === null ? String(year) : null;
	if (!Number.isInteger(month) || month < 1 || month > 12) return null;
	if (day === null) return `${year}-${pad(month)}`;
	if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) return null;
	return `${year}-${pad(month)}-${pad(day)}`;
}

/** A stored date's parts, or null if it isn't one: the wrong shape, or a day that doesn't exist. */
export function dateParts(s: string | null | undefined): DateParts | null {
	const m = s ? STORED.exec(s) : null;
	if (!m) return null;
	const parts = { year: Number(m[1]), month: m[2] ? Number(m[2]) : null, day: m[3] ? Number(m[3]) : null };
	return makeDate(parts.year, parts.month, parts.day) === s ? parts : null;
}

/** A well-formed stored date of a day, month or year that exists (no check against today). */
export const isDate = (s: unknown): s is string => typeof s === "string" && dateParts(s) !== null;

/** How precise a stored date is, from its length: 4, 7 or 10 characters. */
export function datePrecision(s: string): DatePrecision {
	return s.length <= 4 ? "year" : s.length <= 7 ? "month" : "day";
}

/** 2019 from "2019", "2019-03" or "2019-03-04". */
export const yearOf = (s: string): number => Number(s.slice(0, 4));

/** 3 from "2019-03" or "2019-03-04"; null for a year on its own. */
export const monthOf = (s: string): number | null => (s.length >= 7 ? Number(s.slice(5, 7)) : null);

/**
 * After today? A year or a month only counts as the future before it has begun: on 10 Nov 2026,
 * "2026" and "2026-11" are fine, "2026-12" isn't.
 */
export function isFuture(s: string, today: string): boolean {
	return s > today.slice(0, s.length);
}

/** Why a stored date can't be saved, in a few words; null when it's fine. */
export function dateProblem(s: string, today: string): string | null {
	if (!isDate(s)) return STORED.test(s) ? "That date doesn't exist." : "Dates look like 2019, 2019-03 or 2019-03-04.";
	if (isFuture(s, today)) return "That's in the future.";
	return null;
}

/**
 * Orders dates oldest first. A year sorts before its months and a month before its days, as if each
 * were the first day of its period: "2019" < "2019-01" < "2019-01-01" < "2019-02". For stored dates
 * that's plain string order, so SQL's ORDER BY finished_on agrees with this.
 */
export function compareDates(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** "2019", "Mar 2019", "4 Mar 2019". Anything that isn't a stored date comes back unchanged. */
export function formatDate(s: string | null | undefined): string {
	if (!s) return "";
	const p = dateParts(s);
	if (!p) return s;
	if (p.month === null) return String(p.year);
	const month = MONTHS[p.month - 1]!;
	return p.day === null ? `${month} ${p.year}` : `${p.day} ${month} ${p.year}`;
}

/** A local calendar day as "YYYY-MM-DD": what "today" means for the checks above. */
export function localDate(d: Date = new Date()): string {
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// --- reading what someone typed ----------------------------------------------------------

export type DateInputResult = { ok: true; value: string } | { ok: false; error: string };

const HINT = "Try 2019, Mar 2019 or 2019-03-04.";

/** "mar", "march", "sept" → 3, 3, 9: the start of a month's name, at least three letters. Else null. */
function monthFromWord(w: string): number | null {
	if (w === "sept") return 9;
	if (w.length < 3) return null;
	const i = MONTH_NAMES.findIndex((name) => name.toLowerCase().startsWith(w));
	return i < 0 ? null : i + 1;
}

/**
 * Reads a date the way people write one, forgivingly, and returns its stored form. All of these work:
 *
 *   2019 · 19 · 2019-03 · 2019-3 · 3/2019 · Mar 2019 · March 2019 · 2019 Mar
 *   2019-03-04 · 2019/3/4 · 4 Mar 2019 · Mar 4, 2019 · 4/3/2019 when only one reading makes sense
 *
 * "4/3/2019" could be 4 March or 3 April, so that one asks for the month as a word (13/3/2019 is
 * fine: there's no month 13). A lone two-digit number is a year: "19" is 2019, "98" is 1998.
 * Dates that don't exist (30 Feb, month 13) and dates after `today` are refused with a reason.
 */
export function parseDateInput(text: string, today: string): DateInputResult {
	const tokens = text.trim().toLowerCase().split(/[\s,./\-]+/).filter(Boolean);
	if (!tokens.length || tokens.length > 3) return { ok: false, error: HINT };

	// Sort the pieces into a four-digit year (Y), small numbers (N: a month or a day) and a month
	// written as a word (M). The order they came in, like "NMY", decides what they mean.
	let year = 0;
	let named = 0;
	const nums: number[] = [];
	let shape = "";
	for (const t of tokens) {
		const word = /^[a-z]+$/.test(t) ? monthFromWord(t) : null;
		if (/^\d{4}$/.test(t) && !shape.includes("Y")) {
			year = Number(t);
			shape += "Y";
		} else if (/^\d{1,2}$/.test(t)) {
			nums.push(Number(t));
			shape += "N";
		} else if (word !== null && !shape.includes("M")) {
			named = word;
			shape += "M";
		} else return { ok: false, error: HINT };
	}

	let parts: [number, number | null, number | null] | null = null;
	const [a = 0, b = 0] = nums;
	switch (shape) {
		case "Y":
			parts = [year, null, null];
			break;
		case "N": {
			// Two digits on their own: this century up to this year, else the last one.
			const yy = yearOf(today) % 100;
			parts = [a <= yy ? 2000 + a : 1900 + a, null, null];
			break;
		}
		case "YN":
		case "NY":
			parts = [year, a, null];
			break;
		case "MY":
		case "YM":
			parts = [year, named, null];
			break;
		case "YNN":
			parts = [year, a, b];
			break;
		case "NMY":
		case "MNY":
		case "YMN":
			parts = [year, named, a];
			break;
		case "NNY":
			// Day and month in either order: only when the numbers leave no doubt.
			if (a > 12 && b <= 12) parts = [year, b, a];
			else if (b > 12 && a <= 12) parts = [year, a, b];
			else if (a === b) parts = [year, a, a];
			else if (a <= 12 && b <= 12) return { ok: false, error: "Day or month first? Write the month as a word, like 4 Mar 2019." };
			break;
	}
	if (!parts) return { ok: false, error: HINT };
	const value = makeDate(...parts);
	if (!value) return { ok: false, error: "That date doesn't exist." };
	if (isFuture(value, today)) return { ok: false, error: "That's in the future." };
	return { ok: true, value };
}
