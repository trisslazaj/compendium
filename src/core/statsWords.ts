// The few words Stats writes (src/core/stats.ts, statsSections.ts, statsOdds.ts): numbers, plurals,
// a list of names and star ratings, so they read the same everywhere.
//
// House rules:
// - Zero to nine are words ("seven books"), 10 and up are numerals ("16 books", "1,204 things").
// - Ratings are half-stars × 2 (2–10). Whole stars are words ("five stars"), halves are numerals
//   with ½ ("4½ stars"); averages are in stars with one decimal ("4.2").

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

/** 0–9 as words, the rest as numerals: "seven", "16", "1,204". */
export function num(n: number): string {
	return Number.isInteger(n) && n >= 0 && n < 10 ? WORDS[n]! : n.toLocaleString("en-US");
}

/** "one book", "16 books" */
export function count(n: number, one: string, many: string): string {
	return `${num(n)} ${n === 1 ? one : many}`;
}

/** "A", "A and B", "A, B and C" */
export function listWords(xs: string[]): string {
	if (xs.length < 2) return xs.join("");
	return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** 10 → "five stars", 9 → "4½ stars", 3 → "1½ stars", 2 → "one star" */
export function starsWords(rating: number): string {
	if (rating % 2) return `${Math.floor(rating / 2) || ""}½ stars`;
	return count(rating / 2, "star", "stars");
}

/** An average in half-stars → stars with one decimal: 7.96 → "4.0" */
export const avgStars = (avgRating: number) => (Math.round((avgRating / 2) * 10) / 10).toFixed(1);

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
