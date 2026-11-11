// Plain English for Stats (src/core/stats.ts, statsPortrait.ts): numbers, plurals, lists, star
// ratings and shares. Everything Stats writes goes through these, so the page reads the same
// everywhere.
//
// House rules:
// - Zero to nine are words ("seven books"), 10 and up are numerals ("16 books", "1,204 things").
//   Counts that sit side by side in one sentence share a style: once any of them is 10 or more,
//   they're all numerals ("96 movies, 50 games and 1 web novel"), never "96 movies and one web novel".
// - Ratings are half-stars × 2 (2–10). Whole stars alone are words ("five stars"); halves and
//   ranges are numerals with ½ ("4½ stars", "between 3½ and 4½ stars"); averages have one decimal.
// - No exclamation marks, no flattery: say what's there.

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

const digits = (n: number) => n.toLocaleString("en-US");

/** 0–9 as words, the rest as numerals: "seven", "16", "1,204". */
export function num(n: number): string {
	return Number.isInteger(n) && n >= 0 && n < 10 ? WORDS[n]! : digits(n);
}

/** "one book", "16 books" */
export function count(n: number, one: string, many: string): string {
	return `${num(n)} ${n === 1 ? one : many}`;
}

/** Numbers that share a sentence: all words, or all numerals once any is 10 or more. */
export function numsAlike(ns: number[]): string[] {
	const asDigits = ns.some((n) => n >= 10);
	return ns.map((n) => (asDigits ? digits(n) : num(n)));
}

/** Counts that share a sentence: ["96 movies", "50 games", "1 web novel"] or ["three books", "one game"]. */
export function countsAlike(items: { n: number; one: string; many: string }[], alongside: number[] = []): string[] {
	const ns = numsAlike([...items.map((i) => i.n), ...alongside]);
	return items.map((i, k) => `${ns[k]} ${i.n === 1 ? i.one : i.many}`);
}

/** "A", "A and B", "A, B and C" (or "or"). */
export function listWords(xs: string[], conj: "and" | "or" = "and"): string {
	if (xs.length < 2) return xs.join("");
	return `${xs.slice(0, -1).join(", ")} ${conj} ${xs[xs.length - 1]}`;
}

/** Up to three titles, then "and N more". */
export function someTitles(titles: string[]): string {
	if (titles.length <= 3) return listWords(titles);
	return `${titles.slice(0, 2).join(", ")} and ${num(titles.length - 2)} more`;
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** 1 → "once", 2 → "twice", 3 → "three times" */
export function times(n: number): string {
	return n === 1 ? "once" : n === 2 ? "twice" : `${num(n)} times`;
}

// --- ratings -----------------------------------------------------------------------

/** 9 → "4½", 8 → "4", 3 → "1½" */
export function starValue(rating: number): string {
	const whole = Math.floor(rating / 2);
	return rating % 2 ? `${whole || ""}½` : String(whole);
}

/** 10 → "five stars", 9 → "4½ stars", 2 → "one star" */
export function starsWords(rating: number): string {
	if (rating % 2) return `${starValue(rating)} stars`;
	return count(rating / 2, "star", "stars");
}

/** 7, 9 → "between 3½ and 4½ stars" */
export const starsBetween = (lo: number, hi: number) => `between ${starValue(lo)} and ${starValue(hi)} stars`;

/** An average in half-stars → stars with one decimal: 7.96 → "4.0" */
export const avgStars = (avgRating: number) => (Math.round((avgRating / 2) * 10) / 10).toFixed(1);

// --- shares ------------------------------------------------------------------------

/**
 * How much of a whole a part is, in words for "…, most of them movies"; null when it's too small to
 * be worth saying. A part that is the whole is "all" ("both" for two).
 */
export function share(part: number, whole: number): string | null {
	if (whole <= 0 || part <= 0) return null;
	if (part >= whole) return whole === 2 ? "both" : "all";
	const f = part / whole;
	if (f >= 0.9) return "almost all";
	if (f >= 0.6) return "most";
	if (f > 0.5) return "more than half";
	if (f === 0.5) return "half";
	if (f >= 0.45) return "nearly half";
	if (f > 0.36) return "over a third";
	if (f >= 0.3) return "about a third";
	return null;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A UTC timestamp's local month: "March 2026". */
export function monthYear(iso: string): string {
	const d = new Date(iso);
	return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export { MONTHS };
