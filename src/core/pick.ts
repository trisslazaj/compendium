import { defaultPath } from "../shared/paths";
import { z } from "zod";
import type { PickLength, PickQuery, PickView, WorkDetails } from "../shared/rpc";
import type { Db } from "./db/database";
import { REASON_COLUMNS, cardContext, toCard, type CardRow } from "./library";

// Pick (docs/SPEC.md, "Pick"): "I want to watch a movie tonight". You say what and from where
// (the backlog, things you paused, an old favourite), maybe a genre, a length and a decade, and it
// hands you one work with the reason it chose it. "Another" hands you the next.
//
// Nothing is learned or sent anywhere: the choice is arithmetic over your own ratings. Every genre,
// tag and creator gets a score from how you rated the works that have it (above or below your own
// average, a ♥ counting extra); a candidate's score is how well its genres, tags and creators have
// done with you. The pick is drawn from the best few, so asking again gives variety, not a ranking.

const PickQueryZ = z.object({
	prefer: z.string().max(100).optional(),
	pool: z.enum(["queue", "saved", "all"]).optional(),
	from: z.enum(["backlog", "paused", "again"]),
	group: z.string().max(100).nullable().optional(),
	genre: z.string().max(200).nullable().optional(),
	length: z.enum(["short", "medium", "long"]).nullable().optional(),
	yearFrom: z.number().int().nullable().optional(),
	yearTo: z.number().int().nullable().optional(),
	seen: z.array(z.string().max(100)).max(10_000).optional(),
});

type Row = CardRow & { genres: string; tags: string; synopsis: string | null; details: string; work_unit: string | null };

const SELECT = `
	SELECT e.*, ${REASON_COLUMNS}, w.kind, w.title, w.year, w.creators, w.cover_file, w.cover_color, w.updated_at AS work_updated_at,
	       w.total_units AS total_units, w.genres, w.tags, w.synopsis, w.details, w.unit AS work_unit
	FROM entries e JOIN works w ON w.id = e.work_id`;

/** A work as the scoring sees it: its row with the JSON columns read once. */
interface Item {
	row: Row;
	genres: string[];
	tags: string[];
	/** Who made it. Publishers are left out: sharing one says nothing about a work. */
	creators: string[];
	length: { bucket: PickLength; label: string } | null;
}

const json = <T>(text: string | null, fallback: T): T => {
	try {
		return text ? (JSON.parse(text) as T) : fallback;
	} catch {
		return fallback;
	}
};

function toItem(row: Row, kindUnit: string): Item {
	return {
		row,
		genres: json<string[]>(row.genres, []),
		tags: json<string[]>(row.tags, []),
		creators: json<{ name: string; role: string }[]>(row.creators, [])
			.filter((c) => c.role !== "publisher")
			.map((c) => c.name),
		length: lengthOf(json<WorkDetails>(row.details, {}), row.total_units, row.work_unit ?? kindUnit),
	};
}

// --- how long something is ---------------------------------------------------------------------

const bucket = (n: number, short: number, medium: number): PickLength => (n <= short ? "short" : n <= medium ? "medium" : "long");
const minutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m} min`);

/**
 * Short, medium or long, from whatever the work says about itself: a runtime (a film under 1h40 is
 * short, over 2h20 long), an album's tracks, a page count, or how many episodes, chapters or
 * volumes there are. Null when it doesn't say (games, anything still unknown), and then a length
 * filter leaves the work out.
 */
export function lengthOf(details: WorkDetails, totalUnits: number | null, unit: string | null): { bucket: PickLength; label: string } | null {
	if (details.runtime_minutes) return { bucket: bucket(details.runtime_minutes, 99, 140), label: minutes(details.runtime_minutes) };
	const seconds = (details.tracks ?? []).reduce((sum, t) => sum + (t.seconds ?? 0), 0);
	if (seconds > 0) {
		const m = Math.round(seconds / 60);
		return { bucket: bucket(m, 34, 60), label: minutes(m) };
	}
	if (details.pages) return { bucket: bucket(details.pages, 249, 450), label: `${details.pages} pages` };
	if (!totalUnits) return null;
	const n = totalUnits;
	const count = (word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
	if (unit === "episode") return { bucket: bucket(n, 13, 26), label: count("episode") };
	if (unit === "chapter") return { bucket: bucket(n, 60, 200), label: count("chapter") };
	if (unit === "volume") return { bucket: bucket(n, 5, 15), label: count("volume") };
	return null;
}

// --- taste ---------------------------------------------------------------------------------------

interface Stat {
	sum: number;
	n: number;
	/** The best-rated work that has it, for "who made …". */
	best: { workId: string; title: string; rating: number };
}

/** Evidence from one or two works counts for little: a feature needs a few before its score means much. */
const score = (s: Stat | undefined) => (s ? s.sum / (s.n + 2) : 0);

interface Taste {
	genre: Map<string, Stat>;
	tag: Map<string, Stat>;
	creator: Map<string, Stat>;
}

function tasteOf(items: Item[]): Taste {
	const rated = items.filter((i) => i.row.rating !== null);
	const mean = rated.reduce((sum, i) => sum + i.row.rating!, 0) / (rated.length || 1);
	const taste: Taste = { genre: new Map(), tag: new Map(), creator: new Map() };
	const note = (map: Map<string, Stat>, key: string, i: Item, weight: number) => {
		const s = map.get(key);
		const best = { workId: i.row.work_id, title: i.row.title, rating: i.row.rating! };
		if (!s) return void map.set(key, { sum: weight, n: 1, best });
		s.sum += weight;
		s.n += 1;
		if (best.rating > s.best.rating) s.best = best;
	};
	for (const i of rated) {
		// In half-stars above or below your average; a ♥ is worth one more.
		const weight = i.row.rating! - mean + (i.row.loved ? 1 : 0);
		for (const g of i.genres) note(taste.genre, g, i, weight);
		for (const t of i.tags) note(taste.tag, t, i, weight);
		for (const c of i.creators) note(taste.creator, c, i, weight);
	}
	return taste;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** How well a work's genres, its three best tags and its best-loved creator have done with you. */
function fit(i: Item, taste: Taste): number {
	const genres = mean(i.genres.map((g) => score(taste.genre.get(g))));
	const tags = mean(
		i.tags
			.map((t) => score(taste.tag.get(t)))
			.sort((a, b) => b - a)
			.slice(0, 3),
	);
	const creator = Math.max(0, ...i.creators.map((c) => score(taste.creator.get(c))));
	return genres + tags * 0.5 + creator * 1.5;
}

/** An old favourite: the rating, a ♥, and how long it's been (half a point a year, three years at most). */
function fitAgain(i: Item, now: number): number {
	const years = Math.max(0, now - Date.parse(i.row.updated_at)) / (365 * 86_400_000);
	return (i.row.rating ?? 0) + (i.row.loved ? 1 : 0) + Math.min(3, years) * 0.5;
}

// --- reasons -------------------------------------------------------------------------------------

/** 9 → "★★★★½" */
const stars = (r: number) => "★".repeat(Math.floor(r / 2)) + (r % 2 ? "½" : "");
const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en", { month: "short", year: "numeric" });
const both = (a: string[]) => (a.length > 1 ? `${a[0]} and ${a[1]}` : a[0]!);

/** One or two plain sentences on why this one. Each is true of the library as it stands. */
function reasonsFor(i: Item, from: PickQuery["from"], taste: Taste, progressLabel: string | null): string[] {
	const r = i.row;
	if (from === "again") {
		const out = [r.rating !== null ? `You gave it ${stars(r.rating)}${r.loved ? " and a ♥" : ""}.` : "You gave it a ♥."];
		if (r.finished_on) out.push(`You last finished it in ${r.finished_on.slice(0, 4)}.`);
		return out;
	}
	const out: string[] = [];
	if (from === "paused" && progressLabel) out.push(`You left off at ${progressLabel}.`);
	// Someone whose other work you rated ★★★★ or more.
	const by = i.creators
		.map((name) => ({ name, stat: taste.creator.get(name) }))
		.filter((c) => c.stat && c.stat.best.rating >= 8 && c.stat.best.workId !== r.work_id)
		.sort((a, b) => b.stat!.best.rating - a.stat!.best.rating)[0];
	if (by) out.push(`From ${by.name}, who made ${by.stat!.best.title} (${stars(by.stat!.best.rating)}).`);
	// Genres you rate above your average, on the strength of three works or more.
	const liked = i.genres
		.map((g) => ({ g, stat: taste.genre.get(g) }))
		.filter((x) => x.stat && x.stat.n >= 3 && score(x.stat) >= 0.3)
		.sort((a, b) => score(b.stat) - score(a.stat))
		.slice(0, 2)
		.map((x) => x.g);
	if (liked.length && out.length < 2) out.push(`You rate ${both(liked)} highly.`);
	if (!out.length) out.push(from === "backlog" ? `In your backlog since ${monthYear(r.created_at)}.` : `Paused since ${monthYear(r.status_changed_at)}.`);
	return out;
}

// --- the pick ------------------------------------------------------------------------------------

const STATUSES: Record<PickQuery["from"], string[]> = {
	backlog: ["backlog"],
	paused: ["on_hold", "revisit"],
	again: ["completed"],
};

/** The pick is drawn from this many of the best (more when they tie). */
const WINDOW = 5;
/** How many of the next best come back with the pick, for the shelf under it. */
const OTHERS = 14;

export function pick(db: Db, raw: PickQuery, deps: { rng?: () => number; now?: () => Date } = {}): PickView {
	const q = PickQueryZ.parse(raw);
	const rng = deps.rng ?? Math.random;
	const ctx = cardContext(db);
	const items = (db.query(SELECT).all() as Row[]).map((row) => toItem(row, ctx.kinds.info(row.kind).unit));
	const taste = tasteOf(items);

	const groupKinds = q.group ? new Set(ctx.groups.find((g) => g.id === q.group)?.kinds ?? []) : null;
	const queued = q.from === "backlog" && items.some((i) => i.row.status === "backlog" && i.row.queue_rank != null);
	const source = q.from === "backlog" ? (q.pool ?? (queued ? "queue" : "all")) : "all";
	const pool = items.filter(
		(i) =>
			STATUSES[q.from].includes(i.row.status) &&
			(source === "all" || (source === "queue") === (i.row.queue_rank != null)) &&
			(!groupKinds || groupKinds.has(i.row.kind)) &&
			// An old favourite is one you rated ★★★★ or more, or gave a ♥.
			(q.from !== "again" || (i.row.rating ?? 0) >= 8 || i.row.loved === 1),
	);

	// The genre menu: what this pool has, most common first.
	const counts = new Map<string, number>();
	for (const i of pool) for (const g of i.genres) counts.set(g, (counts.get(g) ?? 0) + 1);
	const genres = [...counts]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([g]) => g)
		.slice(0, 40);

	const fits = pool.filter(
		(i) =>
			(!q.genre || i.genres.includes(q.genre)) &&
			(!q.length || i.length?.bucket === q.length) &&
			(q.yearFrom == null || (i.row.year !== null && i.row.year >= q.yearFrom)) &&
			(q.yearTo == null || (i.row.year !== null && i.row.year <= q.yearTo)),
	);
	const view = { ...(queued ? { queued } : {}), pool: pool.length, fits: fits.length, genres };
	if (!fits.length) return { ...view, pick: null, others: [], wrapped: false };

	// Once you've seen them all it starts over, though never with the one you just had.
	const seen = new Set(q.seen ?? []);
	let left = fits.filter((i) => !seen.has(i.row.id));
	const wrapped = !left.length;
	if (wrapped) {
		const last = q.seen?.[q.seen.length - 1];
		left = fits.length > 1 ? fits.filter((i) => i.row.id !== last) : fits;
	}

	const now = (deps.now ?? (() => new Date()))().getTime();
	const scored = left
		.map((i) => ({ i, s: q.from === "again" ? fitAgain(i, now) : fit(i, taste) }))
		.sort((a, b) => b.s - a.s || a.i.row.title.localeCompare(b.i.row.title) || a.i.row.id.localeCompare(b.i.row.id));
	// Each queue has its own front. A second book can be drawn once the first
	// has been seen, even when the user is still choosing a game.
	const path = (i: Item) => i.row.queue_path ?? defaultPath(i.row.kind);
	const order = source === "queue" ? [...scored].sort((a, b) => a.i.row.queue_rank! - b.i.row.queue_rank! || a.i.row.id.localeCompare(b.i.row.id)) : scored;
	const fronts = new Map<string, (typeof order)[number]>();
	for (const x of order) if (!fronts.has(path(x.i))) fronts.set(path(x.i), x);
	const draw = source === "queue" ? scored.filter((x) => fronts.get(path(x.i))?.i.row.queue_rank === x.i.row.queue_rank) : scored;
	const cutoff = draw[Math.min(WINDOW, draw.length) - 1]!.s;
	const window = draw.filter((x) => x.s >= cutoff);
	const weights = window.map((x) => x.s - cutoff + 1);
	let at = rng() * weights.reduce((a, b) => a + b, 0);
	const chosen = scored.find((x) => x.i.row.id === q.prefer)?.i ?? (window.find((_, n) => (at -= weights[n]!) < 0) ?? window[window.length - 1]!).i;

	const mix = new Map<string, { name: string; count: number; next: string }>();
	// Counts describe the whole filtered set. Only unseen alternatives are promoted.
	for (const item of fits) {
		const name = path(item);
		const row = mix.get(name) ?? { name, count: 0, next: "" };
		row.count++;
		mix.set(name, row);
	}
	for (const { i } of order) if (i !== chosen) mix.get(path(i))!.next ||= i.row.id;
	const card = toCard(chosen.row, ctx);
	return {
		...view,
		mix: [...mix.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
		wrapped,
		// The rest of the best, in order: "Another" draws from the front of these.
		others: order
			.filter((x) => x.i !== chosen)
			.slice(0, OTHERS)
			.map((x) => toCard(x.i.row, ctx)),
		pick: {
			card,
			reasons: reasonsFor(chosen, q.from, taste, card.progressLabel),
			genres: chosen.genres,
			synopsis: chosen.row.synopsis,
			length: chosen.length?.label ?? null,
		},
	};
}
