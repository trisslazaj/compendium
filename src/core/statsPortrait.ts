// Stats, part 1: a written portrait of the whole library that needs no dates (SPEC.md, "Stats").
// Every entry is read once, then each section below turns it into one sentence that's set large
// (the statement), a few plain sentences under it (the detail) and rows of covers as the evidence.
// A section with too little to go on is left out, never shown as an empty heading; the thresholds
// are the constants just below.
//
// Rules worth knowing:
// - Provisional ratings count only when includeProvisional is on; otherwise they're unrated here.
// - Nouns come from the kind registry ("3 podcasts"), and groups follow the medium_groups setting.
// - Creators are matched by name, case and spacing aside; publishers don't count, whatever the
//   case of the role. A creator counts the works you've spent time on, not the backlog.
// - Genres are grouped case-insensitively and shown in their most common spelling. Tags aren't
//   used: they mix themes with source bookkeeping ("series:…", "form:novel").
import type { KindRegistry } from "../shared/kinds";
import type { EntryCard, Kind, MediumGroup, Status, StatsCount, StatsRow, StatsSection, StatsSpreadBar, Tier } from "../shared/rpc";
import type { Db } from "./db/database";
import { toCard, type CardContext, type CardRow } from "./library";
import type { OddsItem } from "./statsOdds";
import {
	avgStars,
	cap,
	count,
	countsAlike,
	listWords,
	monthYear,
	num,
	numsAlike,
	share,
	starsBetween,
	starsWords,
	times,
} from "./statsWords";

// --- thresholds --------------------------------------------------------------------

/** Kind averages are compared only for kinds with this many ratings (and at least two such kinds). */
const KIND_AVG_MIN = 5;
/** The row of favourites: everything at your top rating (to a limit), filled up to this many with four stars or more. */
const TOP_ROW = 8;
const TOP_ROW_MAX = 30;
/** "How you rate" needs five ratings; "generous" or "harsh" and the spread of bars need ten. */
const RATE_MIN = 5;
const SPREAD_MIN = 10;
/** Most ratings "land" in the narrowest run of one to three neighbouring values holding this share. */
const MOST_SHARE = 0.6;
/** Averages from this many stars up are "generous"; this many and under, "harsh". */
const GENEROUS = 3.75;
const HARSH = 2.5;
/** A loved entry at this rating or lower is named as the lowest-rated of the loved (★★★½). */
const LOVED_LOW = 7;
/** Creators: works you've spent time on (not the backlog). Two will do when fewer than two reach three. */
const CREATOR_MIN = 3;
const CREATOR_ROWS = 8;
const CREATOR_COVERS = 8;
/** "Nothing by … is rated under 4½ stars": at least this many ratings, every one at 4½ or more. */
const STEADY_MIN = 3;
const STEADY_RATING = 9;
/** Genres: this many works with any genre; "rates highest" needs max(5, 5% of all ratings) in a genre. */
const GENRE_WORKS_MIN = 10;
const GENRE_RATED_MIN = 5;
const GENRE_RATED_SHARE = 0.05;
/** "… is lowest" only when it's at least this far under your overall average (half-stars: 0.25 stars). */
const GENRE_LOW_GAP = 0.5;
/** Decades: works with a release year; a decade's average counts with this many ratings. */
const DECADE_MIN = 10;
const DECADE_RATED_MIN = 5;
/** "Things from the 1990s rate highest" only this far over your average (half-stars: 0.2 stars). */
const DECADE_GAP = 0.4;
/** Countries: known for at least this many works and at least this share of the library. */
const COUNTRY_MIN = 10;
const COUNTRY_SHARE = 0.5;
/** Covers from beyond the leading countries: this many in all, this many from any one country. */
const AFIELD_COVERS = 12;
const AFIELD_EACH = 5;
/** "Creators you already rate highly": an average of four stars or more over two or more ratings. */
const LIKED_AVG = 8;
const LIKED_RATED = 2;
/** The backlog's "waited longest" is said only when that's at least this many days. */
const WAIT_DAYS = 30;
const BACKLOG_COVERS = 12;
/** "Finished N and dropped none" needs this many finished. */
const ENDINGS_MIN = 20;
const HERO_COVERS = 10;
const ROW_COVERS = 8;

// --- reading the library -----------------------------------------------------------

export interface Item extends OddsItem {
	card: EntryCard;
	kind: Kind;
	status: Status;
	country: string | null;
	createdAt: string;
	timesCompleted: number;
}

type Row = CardRow & { genres: string; country: string | null; work_unit: string | null; details: string | null };

/** Every entry with what the portrait needs, by title. */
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
			createdAt: r.created_at,
			timesCompleted: r.times_completed,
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

export interface Ctx {
	items: Item[];
	kinds: KindRegistry;
	groups: MediumGroup[];
	tiers: Tier[];
	now: Date;
	/** Entries already shown in a row higher up the page; a row that only needs examples prefers others. */
	seen?: Set<string>;
}

/** How many of each kind, biggest first, then in medium-group order. */
export function byKind(list: Kind[], groups: MediumGroup[]): [Kind, number][] {
	const order = groups.flatMap((g) => g.kinds);
	const n = new Map<Kind, number>();
	for (const k of list) n.set(k, (n.get(k) ?? 0) + 1);
	return [...n.entries()].sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]));
}

/**
 * [["movie", 96], ["web_novel", 1]] → ["96 movies", "1 web novel"] (see countsAlike). `alongside`:
 * other numbers in the same sentence, so "16 things: 6 movies…" never reads "16 things: six movies…".
 */
export function kindCounts(list: [Kind, number][], kinds: KindRegistry, alongside: number[] = []): string[] {
	return countsAlike(list.map(([k, n]) => ({ n, one: kinds.info(k).noun, many: kinds.info(k).nounPlural })), alongside);
}

const plural = (k: Kind, kinds: KindRegistry) => kinds.info(k).nounPlural;

/** Highest rated first, unrated last; loved before not at the same rating; otherwise as they came (by title). */
function byRating(items: Item[]): Item[] {
	return [...items].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || Number(b.loved) - Number(a.loved));
}

const rated = (items: Item[]) => items.filter((i) => i.rating !== null);
const mean = (items: Item[]) => {
	const r = rated(items);
	return r.length ? r.reduce((s, i) => s + i.rating!, 0) / r.length : null;
};
const cards = (items: Item[], n = Infinity) => items.slice(0, n).map((i) => i.card);

function groupBy<T>(items: Item[], keys: (i: Item) => T[]): Map<T, Item[]> {
	const m = new Map<T, Item[]>();
	for (const i of items) for (const k of keys(i)) (m.get(k) ?? m.set(k, []).get(k)!).push(i);
	return m;
}

/** ", most of them movies": the kind that leads a list, when it leads by enough to say. */
function ledBy(items: Item[], c: Ctx): string {
	if (items.length < 3) return "";
	const [lead, ...others] = byKind(items.map((i) => i.kind), c.groups);
	const s = others.length ? share(lead![1], items.length) : share(items.length, items.length);
	return s ? `, ${s} of them ${plural(lead![0], c.kinds)}` : "";
}

/** "eight games" when they're all one kind, else "eight things". */
function nounCount(items: Item[], c: Ctx, digits = false): string {
	const ks = new Set(items.map((i) => i.kind));
	const [one, many] = ks.size === 1 ? [c.kinds.info(items[0]!.kind).noun, c.kinds.info(items[0]!.kind).nounPlural] : ["thing", "things"];
	return digits ? `${items.length.toLocaleString("en-US")} ${items.length === 1 ? one : many}` : count(items.length, one, many);
}

/** The tier label you gave a rating ("excellent at what it's trying to be"). */
const tierLabel = (c: Ctx, rating: number) => c.tiers.find((t) => t.rating === rating)?.label ?? "";

// --- the portrait ------------------------------------------------------------------

export function portrait(c: Ctx): StatsSection[] {
	const builders = [library, top, loved, ratings, creators, genres, decades, countries, backlog, endings];
	const seen = new Set<string>();
	const out: StatsSection[] = [];
	// The portrait is about what you've spent time on. What's only waiting in the backlog is counted
	// in its own section, and by the creators (how many more of theirs wait), nowhere else.
	const spent = c.items.filter((i) => i.status !== "backlog");
	const whole: unknown[] = [creators, backlog];
	for (const build of builders) {
		const s = build({ ...c, items: whole.includes(build) ? c.items : spent, seen });
		if (!s) continue;
		out.push(s);
		for (const r of s.rows) for (const card of r.cards) seen.add(card.entryId);
	}
	return out;
}

/** Highest rated first, and at the same rating the ones not shown higher up the page first. */
function byRatingFresh(items: Item[], c: Ctx): Item[] {
	const fresh = (i: Item) => (c.seen?.has(i.card.entryId) ? 0 : 1);
	return [...items].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || fresh(b) - fresh(a) || Number(b.loved) - Number(a.loved));
}

/** Examples: the ones not shown higher up the page first, each lot highest rated first. */
function freshFirst(items: Item[], c: Ctx): Item[] {
	const sorted = byRating(items);
	return [...sorted.filter((i) => !c.seen?.has(i.card.entryId)), ...sorted.filter((i) => c.seen?.has(i.card.entryId))];
}

const section = (
	id: StatsSection["id"],
	statement: string,
	detail: string[],
	rows: StatsRow[] = [],
	spread: StatsSpreadBar[] | null = null,
	more: { figure?: StatsSection["figure"]; list?: StatsCount[] } = {},
): StatsSection => ({
	id,
	statement,
	detail: detail.filter(Boolean).join(" "),
	rows: rows.filter((r) => r.cards.length > 0),
	spread,
	figure: more.figure ?? null,
	list: more.list ?? [],
});

/** How many rows a section's list has at most. */
const LIST_ROWS = 6;
/** A list of counts cut to its rows: the first five and one row for everything after them. */
function withRest(list: StatsCount[], rest: string): StatsCount[] {
	if (list.length <= LIST_ROWS) return list;
	return [...list.slice(0, LIST_ROWS - 1), { key: "rest", label: rest, n: list.slice(LIST_ROWS - 1).reduce((sum, x) => sum + x.n, 0) }];
}

/** The opening: how many things, the mix of kinds, and where they stand. */
function library(c: Ctx): StatsSection | null {
	const { items } = c;
	const total = items.length;
	if (!total) return null;
	const kinds = byKind(items.map((i) => i.kind), c.groups);
	const things = cap(count(total, "thing", "things"));
	let statement: string;
	let kindsSaid = true;
	if (total === 1) statement = `One thing so far: ${items[0]!.card.title}.`;
	else if (kinds.length === 1) statement = `${things}, ${total === 2 ? "both" : "all"} ${plural(kinds[0]![0], c.kinds)}.`;
	else {
		// The kinds that make up two thirds of it, three at most.
		const lead: [Kind, number][] = [];
		let sum = 0;
		for (const k of kinds) {
			if (lead.length === 3 || sum >= (total * 2) / 3) break;
			lead.push(k);
			sum += k[1];
		}
		// Three kinds or fewer read best counted out in full: "Three things: two books and one game."
		if (kinds.length <= 3) statement = `${things}: ${listWords(kindCounts(kinds, c.kinds, [total]))}.`;
		else if (sum >= (total * 2) / 3) {
			statement = `${things}, mostly ${listWords(lead.map(([k]) => plural(k, c.kinds)))}.`;
			kindsSaid = false;
		} else {
			statement = `${things} across ${num(kinds.length)} kinds.`;
			kindsSaid = false;
		}
	}

	const detail: string[] = [];
	if (!kindsSaid) detail.push(`${cap(listWords(kindCounts(kinds, c.kinds)))}.`);
	// Where things stand. Caught up and on hiatus are still under way; revisit is on hold.
	const where: [number, string][] = [
		[items.filter((i) => i.status === "completed").length, "finished"],
		[items.filter((i) => i.status === "in_progress" || i.status === "caught_up" || i.status === "hiatus").length, "in progress"],
		[items.filter((i) => i.status === "on_hold" || i.status === "revisit").length, "on hold"],
		[items.filter((i) => i.status === "dropped").length, "dropped"],
		[items.filter((i) => i.status === "backlog").length, "waiting in the backlog"],
	];
	const st = where.filter(([n]) => n > 0);
	if (total === 1) detail.push(`It's ${st[0]![1]}.`);
	else if (st.length === 1) detail.push(`${total === 2 ? "Both are" : "All of them are"} ${st[0]![1]}.`);
	else {
		const ns = numsAlike(st.map(([n]) => n));
		const said = st.map(([n, w], k) => (k === 0 ? `${ns[k]} ${n === 1 ? "is" : "are"} ${w}` : `${ns[k]} ${w}`));
		detail.push(`Of those, ${listWords(said)}.`);
	}
	return section("library", statement, detail, [], null, {
		figure: { value: total.toLocaleString("en-US"), label: total === 1 ? "thing" : "things" },
		list: withRest(kinds.map(([k, n]) => ({ key: k, label: c.kinds.info(k).pluralLabel, n })), "Other"),
	});
}

/** What you rate highest: the five-star count, kinds compared, and a row of favourites per kind. */
function top(c: Ctx): StatsSection | null {
	const all = rated(c.items);
	if (!all.length) return null;
	const best = Math.max(...all.map((i) => i.rating!));
	const atBest = byRating(all.filter((i) => i.rating === best));

	let statement: string;
	if (best === 10) {
		statement =
			atBest.length === 1
				? `${atBest[0]!.card.title} is the only thing with five stars.`
				: atBest.length <= 3
					? `You've given five stars to ${count(atBest.length, "thing", "things")}: ${listWords(atBest.map((i) => i.card.title))}.`
					: `You've given five stars to ${count(atBest.length, "thing", "things")}${ledBy(atBest, c)}.`;
	} else {
		statement =
			atBest.length === 1
				? `Nothing has five stars yet; the highest rating is ${starsWords(best)}, for ${atBest[0]!.card.title}.`
				: `Nothing has five stars yet; the highest rating is ${starsWords(best)}, given ${times(atBest.length)}.`;
	}

	// Kinds compared, when two or more have enough ratings to average.
	const detail: string[] = [];
	const perKind = [...groupBy(all, (i) => [i.kind])].map(([kind, xs]) => ({ kind, xs, avg: mean(xs)! }));
	const averaged = perKind.filter((k) => k.xs.length >= KIND_AVG_MIN).sort((a, b) => b.avg - a.avg);
	if (averaged.length >= 2) {
		const r = (k: { avg: number }) => avgStars(k.avg);
		const hi = averaged.filter((k) => r(k) === r(averaged[0]!));
		const lo = averaged.filter((k) => r(k) === r(averaged.at(-1)!));
		const names = (ks: typeof averaged) => listWords(ks.map((k) => plural(k.kind, c.kinds)));
		if (hi.length === averaged.length) detail.push(`${cap(names(hi))} all average ${r(hi[0]!)} stars.`);
		else if (averaged.length === 2) detail.push(`${cap(names(hi))} average ${r(hi[0]!)} stars, ${names(lo)} ${r(lo[0]!)}.`);
		else detail.push(`${cap(names(hi))} average ${r(hi[0]!)} stars, the highest of any kind; ${names(lo)} average ${r(lo[0]!)}, the lowest.`);
	}

	// One row: everything at the highest rating, filled to a short shelf with four stars and up.
	const good = all.filter((i) => i.rating! >= 8).length;
	const take = Math.min(TOP_ROW_MAX, Math.max(atBest.length, Math.min(TOP_ROW, good)));
	const rows: StatsRow[] = [{ key: "best", label: null, sub: null, caption: "rating", cards: cards(byRating(all), take) }];
	return section("top", statement, detail, rows, null, { figure: { value: String(atBest.length), label: `with ${starsWords(best)}` } });
}

/** The loved ones (♥), and how they line up with the stars. */
function loved(c: Ctx): StatsSection | null {
	const list = byRating(c.items.filter((i) => i.loved));
	const n = list.length;
	if (!n) return null;
	const titles = list.map((i) => i.card.title);
	const statement =
		n === 1
			? `You've loved one thing: ${titles[0]}.`
			: n <= 3
				? `You've loved ${count(n, "thing", "things")}: ${listWords(titles)}.`
				: `You've loved ${count(n, "thing", "things")}${ledBy(list, c)}.`;

	const detail: string[] = [];
	const fives = list.filter((i) => i.rating === 10);
	if (n >= 2 && c.items.some((i) => i.rating === 10)) {
		if (!fives.length) detail.push(`None of them has five stars.`);
		else if (fives.length === n) detail.push(n === 2 ? "Both also have five stars." : "Every one also has five stars.");
		else if (fives.length === 1) detail.push(`Only one, ${fives[0]!.card.title}, also has five stars.`);
		else detail.push(`${cap(num(fives.length))} of them also have five stars.`);
	}
	// Where the rest sit, when most of them share a rating.
	const rest = list.filter((i) => i.rating !== null && i.rating !== 10);
	if (rest.length >= 3) {
		const [mode, k] = modeOf(rest.map((i) => i.rating!));
		if (k / rest.length >= 0.5) detail.push(`${fives.length ? "Most of the rest" : "Most of them"} are at ${starsWords(mode)}.`);
	}
	// Loved, but not rated highly (SPEC "★ vs ♥").
	const ratedLoved = list.filter((i) => i.rating !== null);
	if (n >= 3 && ratedLoved.length) {
		const low = Math.min(...ratedLoved.map((i) => i.rating!));
		const lows = ratedLoved.filter((i) => i.rating === low);
		if (low <= LOVED_LOW && lows.length <= 3) {
			detail.push(`The lowest rated ${lows.length === 1 ? "is" : "are"} ${listWords(lows.map((i) => i.card.title))}, at ${starsWords(low)}.`);
		}
	}
	return section("loved", statement, detail, [{ key: "loved", label: null, sub: null, caption: "rating", cards: cards(list) }], null, { figure: { value: String(n), label: "loved" } });
}

/** The most common value and how often it comes up (the higher value wins a tie). */
function modeOf(xs: number[]): [number, number] {
	const n = new Map<number, number>();
	for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
	return [...n.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]!;
}

/** How you rate: generous or harsh, where most ratings land, the most common and the lowest. */
function ratings(c: Ctx): StatsSection | null {
	const all = rated(c.items);
	const n = all.length;
	if (n < RATE_MIN) return null;
	const per = new Map<number, number>();
	for (const i of all) per.set(i.rating!, (per.get(i.rating!) ?? 0) + 1);
	const at = (r: number) => per.get(r) ?? 0;
	const average = mean(all)!;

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
	const stars = average / 2;
	const manner = n >= SPREAD_MIN ? (stars >= GENEROUS ? "generously" : stars <= HARSH ? "harshly" : null) : null;
	const where = range
		? range[0] === range[1]
			? `most of your ratings are ${starsWords(range[0])}`
			: `most of your ratings land ${starsBetween(range[0], range[1])}`
		: null;
	const statement =
		manner && where
			? `You rate ${manner}: ${where}.`
			: manner
				? `You rate ${manner}, across the whole scale.`
				: where
					? `${cap(where)}.`
					: "Your ratings spread across the whole scale.";

	const detail: string[] = [`You've rated ${count(n, "thing", "things")}, and the average is ${avgStars(average)} stars.`];
	const [mode, k] = modeOf(all.map((i) => i.rating!));
	const ties = [...per].filter(([, m]) => m === k).map(([r]) => r).sort((a, b) => b - a);
	const label = tierLabel(c, mode);
	if (ties.length === 1 && k > 1) {
		detail.push(`The most common rating is ${starsWords(mode)} (${times(k)})${label ? `, the tier you call “${label}”` : ""}.`);
	}
	const lowest = Math.min(...per.keys());
	if (!range || lowest < range[0]) detail.push(`The lowest is ${starsWords(lowest)}, given ${times(at(lowest))}.`);

	const spread =
		n >= SPREAD_MIN
			? Array.from({ length: 9 }, (_, j) => {
					const r = j + 2;
					return { rating: r, n: at(r), label: tierLabel(c, r), common: range !== null && r >= range[0] && r <= range[1] };
				})
			: null;
	return section("ratings", statement, detail, [], spread, {
		figure: { value: avgStars(average), label: `average of ${n.toLocaleString("en-US")} ${n === 1 ? "rating" : "ratings"}` },
	});
}

interface Creator {
	key: string;
	/** Everyone with exactly these works: one person, or a pair who always work together. */
	keys: string[];
	names: string[];
	name: string;
	items: Item[]; // the works you've spent time on
	waiting: number; // more in the backlog
	avg: number | null;
	rated: Item[];
}

/** Creators by the works of theirs you've spent time on, publishers aside; same work list → one row. */
function creatorList(c: Ctx): Creator[] {
	const names = new Map<string, Map<string, number>>();
	const engaged = groupBy(
		c.items.filter((i) => i.status !== "backlog"),
		(i) => i.creators.map((p) => p.key),
	);
	const waiting = groupBy(
		c.items.filter((i) => i.status === "backlog"),
		(i) => i.creators.map((p) => p.key),
	);
	for (const i of c.items)
		for (const p of i.creators) {
			const m = names.get(p.key) ?? names.set(p.key, new Map()).get(p.key)!;
			m.set(p.name, (m.get(p.name) ?? 0) + 1);
		}
	const nameOf = (key: string) => [...names.get(key)!].sort((a, b) => b[1] - a[1])[0]![0];

	// Two people with exactly the same works (directing pairs) read as one: "Anthony Russo and Joe Russo".
	const bySet = new Map<string, Creator>();
	for (const [key, items] of engaged) {
		const set = items.map((i) => i.card.entryId).join(",");
		const same = bySet.get(set);
		if (same) {
			same.keys.push(key);
			same.names.push(nameOf(key));
			same.name = listWords(same.names);
			same.waiting = Math.max(same.waiting, waiting.get(key)?.length ?? 0);
			continue;
		}
		const r = rated(items);
		bySet.set(set, { key, keys: [key], names: [nameOf(key)], name: nameOf(key), items, waiting: waiting.get(key)?.length ?? 0, rated: r, avg: mean(items) });
	}
	return [...bySet.values()].sort((a, b) => b.items.length - a.items.length || (b.avg ?? 0) - (a.avg ?? 0) || a.name.localeCompare(b.name));
}

/** Who you return to: creators with several works, your average for them, the ones you rate high every time. */
function creators(c: Ctx): StatsSection | null {
	const list = creatorList(c);
	let shown = list.filter((p) => p.items.length >= CREATOR_MIN);
	if (shown.length < 2) shown = list.filter((p) => p.items.length >= 2);
	if (!shown.length) return null;

	const most = shown[0]!.items.length;
	const leaders = shown.filter((p) => p.items.length === most);
	const sameKind = new Set(leaders.flatMap((p) => p.items.map((i) => i.kind))).size === 1;
	let statement: string;
	if (leaders.length === 1) statement = `You come back to ${leaders[0]!.name} most often: ${nounCount(leaders[0]!.items, c)}.`;
	else {
		const each = sameKind ? nounCount(leaders[0]!.items, c) : num(most);
		const names = leaders.length <= 3 ? leaders.map((p) => p.name) : [...leaders.slice(0, 3).map((p) => p.name), count(leaders.length - 3, "other", "others")];
		statement = `You come back most often to ${listWords(names)}, ${each} each.`;
	}

	const detail: string[] = [];
	const next = leaders.length < 3 ? shown.slice(leaders.length, leaders.length + 2) : [];
	if (next.length) detail.push(`${listWords(next.map((p) => `${p.name} (${nounCount(p.items, c)})`))} come${next.length === 1 ? "s" : ""} next.`);
	// The ones you rate high every time.
	const steady = list
		.filter((p) => p.rated.length >= STEADY_MIN && Math.min(...p.rated.map((i) => i.rating!)) >= STEADY_RATING)
		.sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0) || b.rated.length - a.rated.length)
		.slice(0, 3);
	if (steady.length) {
		const floor = Math.min(...steady.flatMap((p) => p.rated.map((i) => i.rating!)));
		const names = steady.map((p) => p.name);
		detail.push(
			floor === 10
				? `Everything you've rated by ${listWords(names)} has five stars.`
				: `Nothing by ${listWords(names, "or")} is rated under ${starsWords(floor)}.`,
		);
	}

	const rows: StatsRow[] = shown.slice(0, CREATOR_ROWS).map((p) => {
		const bits = [nounCount(p.items, c, true), p.avg !== null ? `${avgStars(p.avg)} average` : "none rated"];
		if (p.waiting) bits.push(`${p.waiting} waiting`);
		return { key: p.key, label: p.name, sub: bits.join(" · "), caption: "rating", cards: cards(byRating(p.items), CREATOR_COVERS) };
	});
	return section("creators", statement, detail, rows, null, { list: shown.slice(0, LIST_ROWS).map((p) => ({ key: p.key, label: p.name, n: p.items.length })) });
}

/** Genres: what you have most of against what you rate highest. */
function genres(c: Ctx): StatsSection | null {
	if (c.items.filter((i) => i.genres.length).length < GENRE_WORKS_MIN) return null;
	const spellings = new Map<string, Map<string, number>>();
	for (const i of c.items)
		for (const g of i.genres) {
			const m = spellings.get(g.toLowerCase()) ?? spellings.set(g.toLowerCase(), new Map()).get(g.toLowerCase())!;
			m.set(g, (m.get(g) ?? 0) + 1);
		}
	const list = [...groupBy(c.items, (i) => i.genres.map((g) => g.toLowerCase()))].map(([key, items]) => ({
		name: [...spellings.get(key)!].sort((a, b) => b[1] - a[1])[0]![0],
		items,
		rated: rated(items),
		avg: mean(items),
	}));
	if (list.length < 2) return null;
	const byCount = [...list].sort((a, b) => b.items.length - a.items.length || (b.avg ?? 0) - (a.avg ?? 0) || a.name.localeCompare(b.name));
	const most = byCount[0]!;
	const allRated = rated(c.items).length;
	const minRated = Math.max(GENRE_RATED_MIN, Math.ceil(allRated * GENRE_RATED_SHARE));
	const ranked = list.filter((g) => g.rated.length >= minRated).sort((a, b) => b.avg! - a.avg! || b.rated.length - a.rated.length || a.name.localeCompare(b.name));
	const best = ranked.length >= 2 ? ranked[0]! : null;
	const overall = mean(c.items);
	const worst = ranked.length >= 3 && overall !== null && ranked.at(-1)!.avg! <= overall - GENRE_LOW_GAP ? ranked.at(-1)! : null;

	const statement = !best
		? `${cap(most.name)} is what you have most of.`
		: best === most
			? `${cap(most.name)} is what you have most of, and what you rate highest.`
			: `${cap(most.name)} is what you have most of; ${best.name} is what you rate highest.`;

	const detail: string[] = [];
	const after = byCount.slice(1, 3);
	const ns = numsAlike([most.items.length, ...after.map((g) => g.items.length)]);
	detail.push(`${cap(most.name)} covers ${ns[0]} ${most.items.length === 1 ? "thing" : "things"}${after.length ? `, ${listWords(after.map((g, k) => `${g.name} ${ns[k + 1]}`))}` : ""}.`);
	if (best) {
		const low = worst && worst !== best ? `; ${worst.name} is lowest, at ${avgStars(worst.avg!)} across ${num(worst.rated.length)}` : "";
		detail.push(`${cap(best.name)} averages ${avgStars(best.avg!)} stars across ${count(best.rated.length, "rating", "ratings")}${low}.`);
	}

	const rows: StatsRow[] = [];
	if (best) rows.push({ key: "best", label: best.name, sub: `${avgStars(best.avg!)} average · ${best.rated.length} rated`, caption: "rating", cards: cards(byRatingFresh(best.rated, c), ROW_COVERS) });
	if (best !== most) {
		const sub = [`${most.items.length} in the library`, most.avg !== null ? `${avgStars(most.avg)} average` : "none rated"].join(" · ");
		// Examples of the genre you have most of, not the ones just shown for the other.
		const seen = new Set([...(c.seen ?? []), ...(rows[0]?.cards.map((x) => x.entryId) ?? [])]);
		rows.push({ key: "most", label: most.name, sub, caption: "rating", cards: cards(freshFirst(most.items, { ...c, seen }), ROW_COVERS) });
	}
	return section("genres", statement, detail, rows, null, { list: byCount.slice(0, LIST_ROWS).map((g) => ({ key: g.name.toLowerCase(), label: cap(g.name), n: g.items.length })) });
}

/** When the things were made: decades of release, the oldest, and a decade you rate higher. */
function decades(c: Ctx): StatsSection | null {
	const dated = c.items.filter((i) => i.year !== null);
	if (dated.length < DECADE_MIN) return null;
	const per = [...groupBy(dated, (i) => [Math.floor(i.year! / 10) * 10])].map(([decade, items]) => ({ decade, items }));
	if (per.length < 2) return null;
	per.sort((a, b) => b.items.length - a.items.length || b.decade - a.decade);
	const name = (d: number) => `the ${d}s`;
	const [first, second] = per;
	const statement =
		second!.items.length === first!.items.length
			? `${cap(name(first!.decade))} and ${name(second!.decade)} have the most, ${num(first!.items.length)} each.`
			: first!.items.length / dated.length > 0.5
				? `Most of it is from ${name(first!.decade)}.`
				: `More of it is from ${name(first!.decade)} than any other decade.`;

	const detail: string[] = [];
	const named = per.slice(0, 3);
	const rest = dated.length - named.reduce((s, d) => s + d.items.length, 0);
	const ns = numsAlike([...named.map((d) => d.items.length), rest]);
	const older = per.slice(3).every((d) => d.decade < Math.min(...named.map((x) => x.decade)));
	const restWords = rest ? (older ? `; the other ${ns.at(-1)} ${rest === 1 ? "is" : "are"} older` : `; ${ns.at(-1)} from other decades`) : "";
	detail.push(`${cap(listWords(named.map((d, k) => `${ns[k]} from ${name(d.decade)}`)))}${restWords}.`);
	const oldestYear = Math.min(...dated.map((i) => i.year!));
	const oldest = dated.filter((i) => i.year === oldestYear);
	detail.push(
		oldest.length === 1
			? `The oldest is ${oldest[0]!.card.title}, from ${oldestYear}.`
			: oldest.length <= 3
				? `The oldest are ${listWords(oldest.map((i) => i.card.title))}, from ${oldestYear}.`
				: `The oldest are ${num(oldest.length)} things from ${oldestYear}.`,
	);
	// A decade you rate clearly higher than the rest.
	const overall = mean(dated);
	const scored = per.filter((d) => rated(d.items).length >= DECADE_RATED_MIN).map((d) => ({ ...d, avg: mean(d.items)! }));
	if (scored.length >= 2 && overall !== null) {
		const top = scored.sort((a, b) => b.avg - a.avg)[0]!;
		if (top.avg - overall >= DECADE_GAP) detail.push(`Things from ${name(top.decade)} rate highest, ${avgStars(top.avg)} stars on average.`);
	}
	const byAge = [...dated].sort((a, b) => a.year! - b.year!);
	// The list runs back in time, not by size: a decade's place is part of what it says.
	const byTime = [...per].sort((a, b) => b.decade - a.decade).map((d) => ({ key: String(d.decade), label: `${d.decade}s`, n: d.items.length }));
	return section("decades", statement, detail, [{ key: "oldest", label: null, sub: null, caption: "year", cards: cards(byAge, ROW_COVERS) }], null, { list: withRest(byTime, "Earlier") });
}

// Country names come from ISO codes. A few need "the", and a few old codes get their old names.
const REGION = (() => {
	try {
		return new Intl.DisplayNames(["en"], { type: "region" });
	} catch {
		return null;
	}
})();
const OLD_NAMES: Record<string, string> = { SU: "the Soviet Union", YU: "Yugoslavia", CS: "Czechoslovakia", DD: "East Germany", CN: "China" };
const WITH_THE = new Set(["US", "GB", "NL", "PH", "AE", "BS", "GM", "DO", "CF", "KY", "MV", "SC", "KM", "MH", "SB", "FO", "VG", "VI", "TC", "CK", "FK", "VA", "CZ"]);

/** "US" → "the United States", "JP" → "Japan"; anything that isn't a code is kept as it is. */
export function countryName(code: string): string {
	const c = code.trim().toUpperCase();
	if (OLD_NAMES[c]) return OLD_NAMES[c];
	if (!/^[A-Z]{2}$/.test(c)) return code.trim();
	let name = c;
	try {
		name = REGION?.of(c) ?? c;
	} catch {
		// an unknown code stays a code
	}
	return WITH_THE.has(c) && !name.startsWith("Czechia") ? `the ${name}` : name;
}

/** Where from, when enough works know their country. */
function countries(c: Ctx): StatsSection | null {
	const known = c.items.filter((i) => i.country);
	if (known.length < COUNTRY_MIN || known.length < c.items.length * COUNTRY_SHARE) return null;
	const per = [...groupBy(known, (i) => [i.country!.toUpperCase()])].map(([code, items]) => ({ code, name: countryName(code), items }));
	if (per.length < 2) return null;
	per.sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));

	const lead: typeof per = [];
	let sum = 0;
	for (const p of per) {
		if (lead.length === 2 || sum >= (known.length * 2) / 3) break;
		lead.push(p);
		sum += p.items.length;
	}
	const leadNames = listWords(lead.map((p) => p.name));
	const statement = sum / c.items.length > 0.5 ? `Most of it comes from ${leadNames}.` : `${cap(leadNames)} come${lead.length === 1 ? "s" : ""} up most.`;

	// Five countries by name, or six when naming the sixth is shorter than "1 from one other country".
	const named = per.length <= 6 ? per : per.slice(0, 5);
	const others = per.slice(named.length);
	const otherN = others.reduce((s, p) => s + p.items.length, 0);
	const unknown = c.items.length - known.length;
	const ns = numsAlike([...named.map((p) => p.items.length), otherN, unknown]);
	const parts = named.map((p, k) => `${ns[k]} from ${p.name}`);
	if (otherN) parts.push(`${ns[named.length]} from ${count(others.length, "other country", "other countries")}`);
	const detail = [`${cap(listWords(parts))}.`];
	if (unknown) detail.push(`${cap(ns.at(-1)!)} ${unknown === 1 ? "has" : "have"} no country.`);

	// Further afield: the works from outside the leading countries, a short row for each country.
	const leadCodes = new Set(lead.map((p) => p.code));
	let room = AFIELD_COVERS;
	const rows: StatsRow[] = [];
	for (const p of per.filter((x) => !leadCodes.has(x.code))) {
		const take = Math.min(p.items.length, AFIELD_EACH, room);
		if (take <= 0) break;
		room -= take;
		const label = cap(p.name.replace(/^the /, ""));
		rows.push({ key: p.code, label, sub: null, caption: "kindYear", cards: cards(byRating(p.items), take) });
	}
	return section("countries", statement, detail, rows, null, {
		list: withRest(per.map((p) => ({ key: p.code, label: cap(p.name.replace(/^the /, "")), n: p.items.length })), "Elsewhere"),
	});
}

/** The backlog: how big, what kinds, what's by creators you already rate highly, what's waited longest. */
function backlog(c: Ctx): StatsSection | null {
	const list = c.items.filter((i) => i.status === "backlog").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	const n = list.length;
	if (!n) return null;
	const statement =
		n === 1
			? `One thing is waiting in the backlog: ${list[0]!.card.title}.`
			: n <= 3
				? `${cap(count(n, "thing", "things"))} are waiting in the backlog: ${listWords(list.map((i) => i.card.title))}.`
				: `${cap(count(n, "thing", "things"))} are waiting in the backlog${ledBy(list, c)}.`;

	const detail: string[] = [];
	const kinds = byKind(list.map((i) => i.kind), c.groups);
	if (kinds.length > 1) detail.push(`${cap(listWords(kindCounts(kinds, c.kinds)))}.`);

	// By creators you already rate highly (from the works you've spent time on).
	const liked = new Map(
		creatorList(c)
			.filter((p) => p.rated.length >= LIKED_RATED && (p.avg ?? 0) >= LIKED_AVG)
			.flatMap((p) => p.keys.map((k) => [k, p] as const)),
	);
	const likedBy = (i: Item) => i.creators.map((p) => liked.get(p.key)).find(Boolean) ?? null;
	const fromLiked = list.filter((i) => likedBy(i));
	if (fromLiked.length) {
		const who = new Map<string, { name: string; n: number; avg: number }>();
		for (const i of fromLiked) {
			const p = likedBy(i)!;
			const w = who.get(p.key) ?? who.set(p.key, { name: p.name, n: 0, avg: p.avg ?? 0 }).get(p.key)!;
			w.n++;
		}
		const names = [...who.values()].sort((a, b) => b.n - a.n || b.avg - a.avg).map((w) => w.name);
		const shown = names.length > 3 ? [...names.slice(0, 2), count(names.length - 2, "other", "others")] : names;
		detail.push(
			n === 1
				? `It's by ${shown[0]}, whose work you already rate highly.`
				: fromLiked.length === n
					? `All of them are by creators you already rate highly: ${listWords(shown)}.`
					: `${cap(num(fromLiked.length))} ${fromLiked.length === 1 ? "is" : "are"} by creators you already rate highly: ${listWords(shown)}.`,
		);
	}
	// What's waited longest, when that's been a while.
	const oldest = list[0]!;
	const waited = (c.now.getTime() - new Date(oldest.createdAt).getTime()) / 86_400_000;
	if (n > 1 && waited >= WAIT_DAYS) detail.push(`${oldest.card.title} has waited longest, since ${monthYear(oldest.createdAt)}.`);

	const ordered = [...fromLiked, ...list.filter((i) => !likedBy(i))];
	return section("backlog", statement, detail, [{ key: "backlog", label: null, sub: null, caption: "kindYear", cards: cards(ordered, BACKLOG_COVERS) }]);
}

/** Endings: finished more than once, and dropped. */
function endings(c: Ctx): StatsSection | null {
	const again = c.items.filter((i) => i.timesCompleted >= 2).sort((a, b) => b.timesCompleted - a.timesCompleted || (b.rating ?? 0) - (a.rating ?? 0));
	const dropped = byRating(c.items.filter((i) => i.status === "dropped"));
	const finished = c.items.filter((i) => i.status === "completed").length;
	if (!again.length && !dropped.length && finished < ENDINGS_MIN) return null;

	let statement: string;
	const detail: string[] = [];
	if (again.length) {
		const first = again[0]!;
		statement =
			again.length === 1
				? `You've finished one thing more than once: ${first.card.title}, ${times(first.timesCompleted)}.`
				: `You've finished ${count(again.length, "thing", "things")} more than once.`;
		if (again.length > 1 && first.timesCompleted > again[1]!.timesCompleted) detail.push(`${first.card.title} the most, ${times(first.timesCompleted)}.`);
		if (dropped.length) detail.push(`${cap(count(dropped.length, "thing has", "things have"))} been dropped.`);
	} else if (dropped.length) {
		const [d, f] = numsAlike([dropped.length, finished]);
		statement = finished ? `You've dropped ${d} ${dropped.length === 1 ? "thing" : "things"} and finished ${f}.` : `You've dropped ${d} ${dropped.length === 1 ? "thing" : "things"}.`;
	} else {
		statement = `You've finished ${count(finished, "thing", "things")} and dropped none.`;
	}
	return section("endings", statement, detail, [
		{ key: "again", label: "More than once", sub: null, caption: "times", cards: cards(again, ROW_COVERS) },
		{ key: "dropped", label: "Dropped", sub: null, caption: "kindYear", cards: cards(dropped, ROW_COVERS) },
	]);
}

/** A few favourite covers for the blurred band behind the opening: highest rated and loved, with art first. */
export function heroCards(items: Item[]): EntryCard[] {
	const favourites = [...items].sort(
		(a, b) => (b.rating ?? 0) + (b.loved ? 1 : 0) - ((a.rating ?? 0) + (a.loved ? 1 : 0)) || b.card.updatedAt.localeCompare(a.card.updatedAt),
	);
	const withArt = favourites.filter((i) => i.card.thumb);
	return cards([...withArt, ...favourites.filter((i) => !i.card.thumb)], HERO_COVERS);
}
