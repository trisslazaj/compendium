// Stats' sections (SPEC.md, "Stats"): what the page shows about the whole library that needs no
// dates. Highest Rated is a number and a shelf of covers, Ratings an average and a row of bars, and
// creators, genres, decades and countries are short lists of counts. Every entry is read once
// (loadItems, which stats.ts uses for the rest of the page too), then each section below counts what
// it needs. A section with too little to go on is left out, never sent empty; the thresholds are the
// constants just below.
//
// Rules worth knowing:
// - Only what you've spent time on counts: the backlog is left out of every section (it only has a
//   say in how a creator's name is spelt).
// - Provisional ratings count only when includeProvisional is on; otherwise they're unrated here.
// - Creators are matched by name, case and spacing aside; publishers don't count, whatever the
//   case of the role.
// - Genres are grouped case-insensitively and shown in their most common spelling. Tags aren't
//   used: they mix themes with source bookkeeping ("series:…", "form:novel").
import type { EntryCard, Kind, MediumGroup, Status, StatsCount, StatsSection, StatsSpreadBar, Tier } from "../shared/rpc";
import type { Db } from "./db/database";
import { toCard, type CardContext, type CardRow } from "./library";
import type { OddsItem } from "./statsOdds";
import { avgStars, cap, listWords, starsWords } from "./statsWords";

// --- thresholds --------------------------------------------------------------------

/** Highest Rated: everything at your top rating (to a limit), filled up to this many with four stars or more. */
const TOP_ROW = 8;
const TOP_ROW_MAX = 30;
/** Ratings needs five ratings; the row of bars needs ten. */
const RATE_MIN = 5;
const SPREAD_MIN = 10;
/** The bars in the accent: the narrowest run of one to three neighbouring ratings holding this share. */
const MOST_SHARE = 0.6;
/** Creators: works you've spent time on. Two will do when fewer than two people reach three. */
const CREATOR_MIN = 3;
/** Genres: this many works with any genre. */
const GENRE_WORKS_MIN = 10;
/** Decades: this many works with a release year. */
const DECADE_MIN = 10;
/** Countries: known for at least this many works and at least this share of the library. */
const COUNTRY_MIN = 10;
const COUNTRY_SHARE = 0.5;
/** How many rows a section's list has at most. */
const LIST_ROWS = 6;

// --- reading the library -----------------------------------------------------------

export interface Item extends OddsItem {
	card: EntryCard;
	kind: Kind;
	status: Status;
	country: string | null;
}

type Row = CardRow & { genres: string; country: string | null; work_unit: string | null; details: string | null };

/** Every entry with what Stats needs, by title. */
export function loadItems(db: Db, ctx: CardContext, includeProvisional: boolean): Item[] {
	const rows = db
		.query(
			`SELECT e.*, w.kind, w.title, w.year, w.creators, w.cover_file, w.cover_color, w.updated_at AS work_updated_at,
			        w.total_units AS total_units, w.genres AS genres, w.country AS country, w.unit AS work_unit, w.details AS details
			 FROM entries e JOIN works w ON w.id = e.work_id
			 ORDER BY w.title COLLATE NOCASE, e.id`,
		)
		.all() as Row[];
	return rows.map((r) => {
		// Finished at least once (the rule in stats.ts), and how far through it you are in its own unit.
		const finished = r.status === "completed" || r.times_completed > 0;
		const unit = r.work_unit === "chapter" || r.work_unit === "episode" ? r.work_unit : null;
		const logged = r.progress_season === null && (r.progress_unit ?? unit) === unit ? (r.progress_value ?? 0) : 0;
		const through = unit === null ? 0 : r.status === "completed" ? (r.total_units ?? logged) : logged;
		const runtime = (parse(r.details) as { runtime_minutes?: unknown } | null)?.runtime_minutes;
		return {
			card: toCard(r, ctx),
			title: r.title,
			rating: r.rating !== null && (includeProvisional || r.rating_provisional === 0) ? r.rating : null,
			kind: r.kind,
			status: r.status,
			loved: r.loved === 1,
			year: r.year && r.year > 0 ? r.year : null,
			finishedYear: finished && r.finished_on ? Number(r.finished_on.slice(0, 4)) || null : null,
			minutes: finished && r.work_unit !== "chapter" && r.work_unit !== "episode" && r.total_units === null && typeof runtime === "number" && runtime > 0 ? runtime : null,
			chapters: unit === "chapter" ? through : 0,
			episodes: unit === "episode" ? through : 0,
			genres: stringsOf(r.genres),
			country: r.country?.trim() ? r.country.trim() : null,
			creators: creditsOf(r.creators),
		};
	});
}

function parse(json: string | null): unknown {
	try {
		return json ? JSON.parse(json) : null;
	} catch {
		return null;
	}
}

/** A JSON array of strings, trimmed, each once (case aside). */
function stringsOf(json: string): string[] {
	const list = parse(json);
	if (!Array.isArray(list)) return [];
	const seen = new Map<string, string>();
	for (const g of list) if (typeof g === "string" && g.trim() && !seen.has(g.trim().toLowerCase())) seen.set(g.trim().toLowerCase(), g.trim());
	return [...seen.values()];
}

/** works.creators without publishers, once per person (credited as author and artist is still one). */
function creditsOf(json: string): { key: string; name: string }[] {
	const list = parse(json);
	if (!Array.isArray(list)) return [];
	const seen = new Map<string, string>();
	for (const c of list as { name?: unknown; role?: unknown }[]) {
		const name = typeof c?.name === "string" ? c.name.trim().replace(/\s+/g, " ") : "";
		const role = typeof c?.role === "string" ? c.role.trim().toLowerCase() : "";
		if (!name || role === "publisher") continue;
		const key = name.toLowerCase();
		if (!seen.has(key)) seen.set(key, name);
	}
	return [...seen].map(([key, name]) => ({ key, name }));
}

// --- helpers -----------------------------------------------------------------------

/** How many of each kind, biggest first, then in medium-group order. */
export function byKind(list: Kind[], groups: MediumGroup[]): [Kind, number][] {
	const order = groups.flatMap((g) => g.kinds);
	const n = new Map<Kind, number>();
	for (const k of list) n.set(k, (n.get(k) ?? 0) + 1);
	return [...n.entries()].sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]));
}

/** Highest rated first, unrated last; loved before not at the same rating; otherwise as they came (by title). */
function byRating(items: Item[]): Item[] {
	return [...items].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || Number(b.loved) - Number(a.loved));
}

const rated = (items: Item[]) => items.filter((i) => i.rating !== null);
const mean = (items: Item[]) => {
	const r = rated(items);
	return r.length ? r.reduce((s, i) => s + i.rating!, 0) / r.length : null;
};

function groupBy<T>(items: Item[], keys: (i: Item) => T[]): Map<T, Item[]> {
	const m = new Map<T, Item[]>();
	for (const i of items) for (const k of keys(i)) (m.get(k) ?? m.set(k, []).get(k)!).push(i);
	return m;
}

const section = (id: StatsSection["id"], more: Partial<Omit<StatsSection, "id">>): StatsSection => ({ id, figure: null, spread: null, cards: [], list: [], ...more });

/** A list of counts cut to its rows: the first five and one row for everything after them. */
function withRest(list: StatsCount[], rest: string): StatsCount[] {
	if (list.length <= LIST_ROWS) return list;
	return [...list.slice(0, LIST_ROWS - 1), { key: "rest", label: rest, n: list.slice(LIST_ROWS - 1).reduce((sum, x) => sum + x.n, 0) }];
}

// --- the sections ------------------------------------------------------------------

/** The sections with enough to go on. The page finds each by its id. */
export function sections(items: Item[], tiers: Tier[]): StatsSection[] {
	// Creators sort out the backlog themselves: it still has a say in how a name is spelt.
	const spent = items.filter((i) => i.status !== "backlog");
	return [top(spent), ratings(spent, tiers), creators(items), genres(spent), decades(spent), countries(spent)].filter((s) => s !== null);
}

/** Highest Rated: how many share your top rating, and a shelf of all of them filled up with four stars and more. */
function top(items: Item[]): StatsSection | null {
	const all = rated(items);
	if (!all.length) return null;
	const best = Math.max(...all.map((i) => i.rating!));
	const atBest = all.filter((i) => i.rating === best).length;
	const good = all.filter((i) => i.rating! >= 8).length;
	const take = Math.min(TOP_ROW_MAX, Math.max(atBest, Math.min(TOP_ROW, good)));
	return section("top", {
		figure: { value: String(atBest), label: `with ${starsWords(best)}` },
		cards: byRating(all).slice(0, take).map((i) => i.card),
	});
}

/** Ratings: the average, and from ten ratings one bar per rating, the run most of them fall in marked. */
function ratings(items: Item[], tiers: Tier[]): StatsSection | null {
	const all = rated(items);
	const n = all.length;
	if (n < RATE_MIN) return null;
	const per = new Map<number, number>();
	for (const i of all) per.set(i.rating!, (per.get(i.rating!) ?? 0) + 1);
	const at = (r: number) => per.get(r) ?? 0;

	let spread: StatsSpreadBar[] | null = null;
	if (n >= SPREAD_MIN) {
		// The narrowest run of neighbouring ratings (one to three values) holding most of them.
		let range: [number, number] | null = null;
		for (let w = 1; w <= 3 && !range; w++) {
			let bestSum = 0;
			for (let lo = 2; lo + w - 1 <= 10; lo++) {
				let sum = 0;
				for (let r = lo; r < lo + w; r++) sum += at(r);
				if (sum > bestSum && sum / n >= MOST_SHARE) {
					bestSum = sum;
					range = [lo, lo + w - 1];
				}
			}
		}
		spread = Array.from({ length: 9 }, (_, j) => {
			const r = j + 2;
			return { rating: r, n: at(r), label: tiers.find((t) => t.rating === r)?.label ?? "", common: range !== null && r >= range[0] && r <= range[1] };
		});
	}
	return section("ratings", { figure: { value: avgStars(mean(all)!), label: `average of ${n.toLocaleString("en-US")} ratings` }, spread });
}

interface Creator {
	key: string;
	/** Everyone with exactly these works: one person, or a pair who always work together. */
	names: string[];
	name: string;
	items: Item[]; // the works you've spent time on
	avg: number | null;
}

/**
 * Creators by the works of theirs you've spent time on, publishers aside, most first. Two people
 * with exactly the same works (directing pairs) are one row: "Anthony Russo and Joe Russo". A name
 * is spelt the way most of your entries spell it, the backlog's included.
 */
function creatorList(items: Item[]): Creator[] {
	const names = new Map<string, Map<string, number>>();
	for (const i of items)
		for (const p of i.creators) {
			const m = names.get(p.key) ?? names.set(p.key, new Map()).get(p.key)!;
			m.set(p.name, (m.get(p.name) ?? 0) + 1);
		}
	const nameOf = (key: string) => [...names.get(key)!].sort((a, b) => b[1] - a[1])[0]![0];

	const bySet = new Map<string, Creator>();
	const engaged = groupBy(
		items.filter((i) => i.status !== "backlog"),
		(i) => i.creators.map((p) => p.key),
	);
	for (const [key, works] of engaged) {
		const set = works.map((i) => i.card.entryId).join(",");
		const same = bySet.get(set);
		if (same) {
			same.names.push(nameOf(key));
			same.name = listWords(same.names);
			continue;
		}
		bySet.set(set, { key, names: [nameOf(key)], name: nameOf(key), items: works, avg: mean(works) });
	}
	return [...bySet.values()].sort((a, b) => b.items.length - a.items.length || (b.avg ?? 0) - (a.avg ?? 0) || a.name.localeCompare(b.name));
}

/** Creators: who you come back to, with three works or more (two when that's all there is). */
function creators(items: Item[]): StatsSection | null {
	const list = creatorList(items);
	let shown = list.filter((p) => p.items.length >= CREATOR_MIN);
	if (shown.length < 2) shown = list.filter((p) => p.items.length >= 2);
	if (!shown.length) return null;
	return section("creators", { list: shown.slice(0, LIST_ROWS).map((p) => ({ key: p.key, label: p.name, n: p.items.length })) });
}

/** Genres: what you have most of, a tie going to the one you rate higher. */
function genres(items: Item[]): StatsSection | null {
	if (items.filter((i) => i.genres.length).length < GENRE_WORKS_MIN) return null;
	const spellings = new Map<string, Map<string, number>>();
	for (const i of items)
		for (const g of i.genres) {
			const m = spellings.get(g.toLowerCase()) ?? spellings.set(g.toLowerCase(), new Map()).get(g.toLowerCase())!;
			m.set(g, (m.get(g) ?? 0) + 1);
		}
	const list = [...groupBy(items, (i) => i.genres.map((g) => g.toLowerCase()))].map(([key, xs]) => ({
		key,
		name: [...spellings.get(key)!].sort((a, b) => b[1] - a[1])[0]![0],
		n: xs.length,
		avg: mean(xs),
	}));
	if (list.length < 2) return null;
	list.sort((a, b) => b.n - a.n || (b.avg ?? 0) - (a.avg ?? 0) || a.name.localeCompare(b.name));
	return section("genres", { list: list.slice(0, LIST_ROWS).map((g) => ({ key: g.key, label: cap(g.name), n: g.n })) });
}

/** Decades: when the things were made, newest first. */
function decades(items: Item[]): StatsSection | null {
	const dated = items.filter((i) => i.year !== null);
	if (dated.length < DECADE_MIN) return null;
	const per = [...groupBy(dated, (i) => [Math.floor(i.year! / 10) * 10])];
	if (per.length < 2) return null;
	// The list runs back in time, not by size: a decade's place is part of what it says.
	per.sort((a, b) => b[0] - a[0]);
	return section("decades", { list: withRest(per.map(([decade, xs]) => ({ key: String(decade), label: `${decade}s`, n: xs.length })), "Earlier") });
}

// Country names come from ISO codes, and a few old codes get their old names.
const REGION = (() => {
	try {
		return new Intl.DisplayNames(["en"], { type: "region" });
	} catch {
		return null;
	}
})();
const OLD_NAMES: Record<string, string> = { SU: "Soviet Union", YU: "Yugoslavia", CS: "Czechoslovakia", DD: "East Germany", CN: "China" };

/** "US" → "United States", "JP" → "Japan"; anything that isn't a code is kept as it is. */
export function countryName(code: string): string {
	const c = code.trim().toUpperCase();
	if (OLD_NAMES[c]) return OLD_NAMES[c];
	if (!/^[A-Z]{2}$/.test(c)) return code.trim();
	try {
		return REGION?.of(c) ?? c;
	} catch {
		return c; // an unknown code stays a code
	}
}

/** Countries: where the things are from, when enough of them know. */
function countries(items: Item[]): StatsSection | null {
	const known = items.filter((i) => i.country);
	if (known.length < COUNTRY_MIN || known.length < items.length * COUNTRY_SHARE) return null;
	const per = [...groupBy(known, (i) => [i.country!.toUpperCase()])].map(([code, xs]) => ({ key: code, label: countryName(code), n: xs.length }));
	if (per.length < 2) return null;
	per.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
	return section("countries", { list: withRest(per, "Elsewhere") });
}
