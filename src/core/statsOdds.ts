// Odds and Ends on Stats (docs/design/README.md, "Stats"): a short list of facts about the
// library that no other part of the page says, one row each. Label on the left, the answer on the
// right, sometimes a few grey words after it: "Usual wait after release" "3 years"; "Longest
// wait" "Home Alone" "31 years". A fact is only there when the library can back it up (each has
// its own minimum below), and the page shows the first eight, so the order here is the order of
// preference.
import type { StatsFact } from "../shared/rpc";
import { avgStars } from "./statsWords";

/** What a fact needs to know about one entry. The Item that statsSections.ts reads has all of it. */
export interface OddsItem {
	title: string;
	/** Half-stars × 2 as Stats counts it: null when unrated (or provisional and not asked for). */
	rating: number | null;
	loved: boolean;
	/** The year the work came out. */
	year: number | null;
	/** The year you finished it, when it's finished and dated. */
	finishedYear: number | null;
	/** A film's running time (a work with no episodes or chapters), when you've finished it. */
	minutes: number | null;
	/** Chapters you've read of it and episodes you've watched: all of them once it's finished, else as far as you've logged. */
	chapters: number;
	episodes: number;
	genres: string[];
	creators: { key: string; name: string }[];
}

/** A "usual wait" needs this many finishes with both years known. */
const WAIT_MIN = 5;
/** "Longest wait" is only worth a row from this many years. */
const LONG_WAIT = 5;
/** A genre is compared with the others from this many ratings, and there must be this many such genres. */
const GENRE_MIN = 6;
const GENRES_MIN = 3;
/** Kindest and hardest are only named when they're at least this far apart (half-stars × 2: half a star). */
const GENRE_GAP = 1;
/** "Never below 4½ stars": someone with this many ratings, none under this. */
const STEADY_MIN = 3;
const STEADY_RATING = 9;
/** A year's average counts from this many ratings, and it's only "best" among two or more such years. */
const YEAR_MIN = 5;

const digits = (n: number) => Math.round(n).toLocaleString("en-US");
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const years = (n: number) => (n === 1 ? "1 year" : `${n} years`);

export function odds(items: OddsItem[]): StatsFact[] {
	const out: StatsFact[] = [];
	const fact = (key: string, label: string, value: string, detail: string | null = null) => out.push({ key, label, value, detail });

	// How long after release you get to things, in whole years.
	const waits = items
		.filter((i) => i.year !== null && i.finishedYear !== null && i.finishedYear >= i.year)
		.map((i) => ({ title: i.title, year: i.year!, wait: i.finishedYear! - i.year! }));
	if (waits.length >= WAIT_MIN) {
		const sorted = waits.map((w) => w.wait).sort((a, b) => a - b);
		const mid = sorted.length >> 1;
		const usual = sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
		fact("wait", "Usual wait after release", usual === 0 ? "None" : years(usual));
		const longest = waits.reduce((a, b) => (b.wait > a.wait ? b : a));
		if (longest.wait >= LONG_WAIT) fact("longest", "Longest wait", longest.title, years(longest.wait));
	}

	const minutes = items.reduce((sum, i) => sum + (i.minutes ?? 0), 0);
	if (minutes >= 60) {
		const hours = minutes / 60;
		fact("film", "Hours of film", digits(hours), hours >= 48 ? `about ${digits(hours / 24)} days` : null);
	}
	const chapters = items.reduce((sum, i) => sum + i.chapters, 0);
	if (chapters > 0) fact("chapters", "Chapters read", digits(chapters));

	// The genres you rate highest and lowest, among those with enough ratings to say.
	const byGenre = new Map<string, number[]>();
	for (const i of items) {
		if (i.rating === null) continue;
		for (const g of i.genres) byGenre.set(g, [...(byGenre.get(g) ?? []), i.rating]);
	}
	const genres = [...byGenre]
		.filter(([, rs]) => rs.length >= GENRE_MIN)
		.map(([name, rs]) => ({ name, avg: mean(rs) }))
		.sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name));
	if (genres.length >= GENRES_MIN && genres[0]!.avg - genres.at(-1)!.avg >= GENRE_GAP) {
		fact("kindest", "Kindest to", genres[0]!.name, `${avgStars(genres[0]!.avg)} average`);
		fact("hardest", "Hardest on", genres.at(-1)!.name, `${avgStars(genres.at(-1)!.avg)} average`);
	}

	// Whoever has never had less than 4½ stars from you: the one with the most ratings.
	const byCreator = new Map<string, { name: string; ratings: number[] }>();
	for (const i of items) {
		if (i.rating === null) continue;
		for (const c of i.creators) {
			const who = byCreator.get(c.key) ?? { name: c.name, ratings: [] };
			who.ratings.push(i.rating);
			byCreator.set(c.key, who);
		}
	}
	const steady = [...byCreator.values()]
		.filter((c) => c.ratings.length >= STEADY_MIN && Math.min(...c.ratings) >= STEADY_RATING)
		.sort((a, b) => b.ratings.length - a.ratings.length || a.name.localeCompare(b.name))[0];
	if (steady) fact("steady", "Never below 4½ stars", steady.name, `${steady.ratings.length} for ${steady.ratings.length}`);

	// The year whose finishes you rated highest.
	const byYear = new Map<number, number[]>();
	for (const i of items) if (i.rating !== null && i.finishedYear !== null) byYear.set(i.finishedYear, [...(byYear.get(i.finishedYear) ?? []), i.rating]);
	const rated = [...byYear]
		.filter(([, rs]) => rs.length >= YEAR_MIN)
		.map(([year, rs]) => ({ year, avg: mean(rs) }))
		.sort((a, b) => b.avg - a.avg || b.year - a.year);
	if (rated.length >= 2) fact("bestYear", "Best year", String(rated[0]!.year), `${avgStars(rated[0]!.avg)} average`);

	const sameYear = waits.filter((w) => w.wait === 0).length;
	if (waits.length >= WAIT_MIN && sameYear > 0) fact("sameYear", "Finished the year it came out", digits(sameYear), `of ${digits(waits.length)}`);
	const episodes = items.reduce((sum, i) => sum + i.episodes, 0);
	if (episodes > 0) fact("episodes", "Episodes watched", digits(episodes));
	const loved = items.filter((i) => i.loved).length;
	if (loved > 0) fact("loved", "Loved", digits(loved));
	return out;
}
