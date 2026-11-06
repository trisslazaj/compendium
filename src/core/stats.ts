// Stats as "a year in covers" with a written summary (docs/design/README.md, "Stats"; SPEC.md, "Stats").
// Everything is plain SQL over entries, works and events, then turned into sentences here.
//
// Rules worth knowing:
// - A "finish" is an entry with a finished_on date that was completed at least once. finished_on is
//   already a local calendar date (YYYY-MM-DD), so months and years are plain substrings of it.
// - Imported entries without a finish date are counted as "undated" and never placed in a month.
// - Provisional ratings are left out of anything rating-based unless includeProvisional is on.
// - Notes are all-time; the lede and months are about the chosen year.
import { CARD_SELECT, toCard, type CardRow } from "./library";
import type { EntryCard, Kind, MediumGroup, StatsMonth, StatsView } from "../shared/rpc";
import type { Db } from "./db/database";
import { systemClock, type Clock } from "./db/time";
import { getSetting } from "./settings";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Singular and plural nouns for sentences: "1 light novel", "3 manga". */
const NOUN: Record<Kind, [string, string]> = {
	movie: ["movie", "movies"],
	show: ["show", "shows"],
	anime: ["anime", "anime"],
	manga: ["manga", "manga"],
	manhwa: ["manhwa", "manhwa"],
	manhua: ["manhua", "manhua"],
	light_novel: ["light novel", "light novels"],
	web_novel: ["web novel", "web novels"],
	book: ["book", "books"],
	comic: ["comic", "comics"],
	game: ["game", "games"],
	album: ["album", "albums"],
};

// Spec, "★ vs ♥": loved with ★★★½ or lower, or ★★★★½ or higher without ♥ (ratings count half-stars).
const LOVED_MAX_RATING = 7;
const RATED_MIN_RATING = 9;
const GENRE_MIN_N = 3;
const DROP_MIN_N = 5;

// --- cards -------------------------------------------------------------------------


// --- words -------------------------------------------------------------------------

/** "A", "A and B", "A, B and C" */
export function listWords(xs: string[]): string {
	if (xs.length < 2) return xs.join("");
	return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** 7.6 (half-stars) → "3.8 stars" */
const starsWord = (avgRating: number) => `${(Math.round((avgRating / 2) * 10) / 10).toFixed(1)} stars`;

/** Up to three titles, then "and N more". */
function someTitles(titles: string[]): string {
	if (titles.length <= 3) return listWords(titles);
	return `${titles.slice(0, 2).join(", ")} and ${titles.length - 2} more`;
}

// --- the view ----------------------------------------------------------------------

/** Finished at least once: completed now, or completed before (a reread, or dropped on a second pass). */
const FINISHED = "e.finished_on IS NOT NULL AND (e.status = 'completed' OR e.times_completed > 0)";

export function getStats(db: Db, p: { year: number | null; includeProvisional: boolean }, clock: Clock = systemClock): StatsView {
	const now = clock();
	const thisYear = now.getFullYear();
	const year = p.year ?? thisYear;
	const prov = p.includeProvisional ? 1 : 0;
	const ratingOk = "e.rating IS NOT NULL AND ($prov = 1 OR e.rating_provisional = 0)";
	const groups = getSetting(db, "medium_groups");
	const groupOf = new Map<string, string>();
	for (const g of groups) for (const k of g.kinds) groupOf.set(k, g.id);

	// Years with any dated finish, newest first; the current year is always there.
	const dated = db.query(`SELECT DISTINCT CAST(substr(e.finished_on, 1, 4) AS INTEGER) AS y FROM entries e WHERE ${FINISHED}`).all() as { y: number }[];
	const years = [...new Set([thisYear, ...dated.map((r) => r.y)])].filter((y) => y > 0).sort((a, b) => b - a);

	const finished = (
		db.query(`${CARD_SELECT} WHERE ${FINISHED} AND substr(e.finished_on, 1, 4) = $year ORDER BY e.finished_on, w.title COLLATE NOCASE`).all({
			year: String(year),
		}) as CardRow[]
	).map((r) => ({ card: toCard(r, groupOf), finishedOn: r.finished_on! }));

	const months = monthRows(finished, year, now);
	const lede = writeLede(db, { year, thisYear, finished: finished.map((f) => f.card), groups, prov });

	const undated = (db.query("SELECT COUNT(*) AS n FROM entries WHERE status = 'completed' AND finished_on IS NULL").get() as { n: number }).n;

	return {
		year,
		years,
		lede,
		months,
		allTime: writeAllTime(db, prov, ratingOk),
		notes: [...genreNotes(db, groups, prov, ratingOk), ...loveNotes(db, prov, ratingOk), ...dropNotes(db)],
		undated,
	};
}

/** Every month of the year up to now (or up to December for past years), newest first, empty ones included. */
function monthRows(finished: { card: EntryCard; finishedOn: string }[], year: number, now: Date): StatsMonth[] {
	const latestFinished = finished.reduce((m, f) => Math.max(m, Number(f.finishedOn.slice(5, 7))), 0);
	const last = year < now.getFullYear() ? 12 : Math.max(latestFinished, year === now.getFullYear() ? now.getMonth() + 1 : 0);
	const out: StatsMonth[] = [];
	for (let m = last; m >= 1; m--) {
		const mm = String(m).padStart(2, "0");
		out.push({
			month: `${year}-${mm}`,
			label: MONTHS[m - 1]!,
			cards: finished.filter((f) => f.finishedOn.slice(5, 7) === mm).map((f) => f.card),
		});
	}
	return out;
}

function writeLede(
	db: Db,
	o: { year: number; thisYear: number; finished: EntryCard[]; groups: MediumGroup[]; prov: number },
): string {
	const { year, finished } = o;
	const y = String(year);
	const parts: string[] = [];

	if (!finished.length) {
		parts.push(year === o.thisYear ? `Nothing finished in ${year} yet.` : `Nothing finished in ${year}.`);
	} else {
		// Kinds by count, then in medium-group order, so "3 books and 2 games" reads biggest first.
		const order = o.groups.flatMap((g) => g.kinds);
		const byKind = new Map<Kind, number>();
		for (const c of finished) byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + 1);
		const kinds = [...byKind.entries()].sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]));
		const phrases = kinds.map(([k, n]) => count(n, NOUN[k][0], NOUN[k][1]));
		parts.push(kinds.length === 1 ? `You finished ${phrases[0]} in ${year}.` : `You finished ${count(finished.length, "thing", "things")} in ${year}: ${listWords(phrases)}.`);

		const fives = finished.filter((c) => c.rating === 10 && (o.prov === 1 || !c.provisional));
		if (fives.length === 1) parts.push(`${fives[0]!.title} got five stars.`);
		else if (fives.length > 1 && fives.length <= 3) parts.push(`${listWords(fives.map((c) => c.title))} got five stars.`);
		else if (fives.length > 3) parts.push(`${fives.length} of them got five stars.`);

		const loved = finished.filter((c) => c.loved).length;
		if (loved === finished.length && loved > 1) parts.push("You loved every one.");
		else if (loved === 1) parts.push(finished.length === 1 ? "You loved it." : "You loved one of them.");
		else if (loved > 1) parts.push(`You loved ${loved} of them.`);
	}

	const started = (
		db.query("SELECT COUNT(*) AS n FROM entries e WHERE substr(e.started_on, 1, 4) = $y AND e.status NOT IN ('completed', 'dropped')").get({ y }) as {
			n: number;
		}
	).n;
	if (started > 0) parts.push(`You also started ${count(started, "thing", "things")} you haven't finished yet.`);

	// One in-app progress event is one step (SPEC.md, "Stats"); events are UTC, so bucket them in local time.
	const steps = (
		db.query("SELECT COUNT(*) AS n FROM events WHERE type = 'progress' AND origin = 'app' AND strftime('%Y', at, 'localtime') = $y").get({ y }) as {
			n: number;
		}
	).n;
	if (steps > 0) parts.push(`Along the way you logged ${count(steps, "step", "steps")} of progress.`);

	return parts.join(" ");
}

function writeAllTime(db: Db, prov: number, ratingOk: string): string {
	const t = db
		.query(
			`SELECT COUNT(*) AS total,
			        COALESCE(SUM(e.status = 'completed'), 0) AS completed,
			        COALESCE(SUM(e.status IN ('in_progress', 'caught_up')), 0) AS going,
			        COALESCE(SUM(e.status = 'backlog'), 0) AS backlog,
			        COALESCE(SUM(e.loved), 0) AS loved
			 FROM entries e`,
		)
		.get() as { total: number; completed: number; going: number; backlog: number; loved: number };
	if (t.total === 0) return "Nothing in your library yet.";
	const r = db.query(`SELECT COUNT(*) AS n, AVG(e.rating) AS avg FROM entries e WHERE ${ratingOk}`).get({ prov }) as { n: number; avg: number | null };

	const status = [`${t.completed} finished`];
	if (t.going) status.push(`${t.going} in progress`);
	if (t.backlog) status.push(`${t.backlog} waiting in the backlog`);
	let line = `${count(t.total, "entry", "entries")}: ${listWords(status)}.`;
	const extra: string[] = [];
	if (r.n) extra.push(`${r.n} rated, averaging ${starsWord(r.avg ?? 0)}`);
	if (t.loved) extra.push(`${t.loved} loved`);
	if (extra.length) line += ` ${extra.join("; ")}.`;
	return line;
}

/** Per medium group, the genre you rate highest (at least 3 rated entries in it). */
function genreNotes(db: Db, groups: MediumGroup[], prov: number, ratingOk: string): string[] {
	const rows = db
		.query(
			`WITH kind_group AS (
			   SELECT g.value ->> '$.id' AS group_id, k.value AS kind
			   FROM json_each($groups) AS g, json_each(g.value -> '$.kinds') AS k
			 )
			 SELECT kg.group_id AS groupId, MIN(gn.value) AS genre, COUNT(*) AS n, AVG(e.rating) AS avg
			 FROM entries e
			 JOIN works w ON w.id = e.work_id
			 JOIN kind_group kg ON kg.kind = w.kind,
			      json_each(w.genres) AS gn
			 WHERE ${ratingOk}
			 GROUP BY kg.group_id, lower(gn.value)
			 HAVING COUNT(*) >= ${GENRE_MIN_N}
			 ORDER BY avg DESC, n DESC, genre`,
		)
		.all({ groups: JSON.stringify(groups), prov }) as { groupId: string; genre: string; n: number; avg: number }[];

	const notes: string[] = [];
	for (const g of groups) {
		const mine = rows.filter((r) => r.groupId === g.id);
		const top = mine[0];
		if (!top) continue;
		notes.push(
			mine.length > 1
				? `In ${g.name}, ${top.genre} rates highest: ${starsWord(top.avg)} on average across ${top.n}.`
				: `In ${g.name}, ${top.genre} averages ${starsWord(top.avg)} across ${top.n}.`,
		);
	}
	return notes.slice(0, 4);
}

/** "Loved more than rated" and "Rated, not loved" (SPEC.md, "★ vs ♥"). */
function loveNotes(db: Db, prov: number, ratingOk: string): string[] {
	const titles = (where: string) =>
		(db.query(`SELECT w.title FROM entries e JOIN works w ON w.id = e.work_id WHERE ${ratingOk} AND ${where} ORDER BY e.rating DESC, w.title COLLATE NOCASE`).all({ prov }) as { title: string }[]).map(
			(r) => r.title,
		);
	const notes: string[] = [];
	const lovedMore = titles(`e.loved = 1 AND e.rating <= ${LOVED_MAX_RATING}`);
	if (lovedMore.length) notes.push(`Loved more than rated (♥ with ★★★½ or less): ${someTitles(lovedMore)}.`);
	// Only worth saying once you use ♥ at all; otherwise every high rating would be "not loved".
	const anyLoved = (db.query("SELECT EXISTS (SELECT 1 FROM entries WHERE loved = 1) AS x").get() as { x: number }).x === 1;
	if (anyLoved) {
		const ratedNot = titles(`e.loved = 0 AND e.rating >= ${RATED_MIN_RATING}`);
		if (ratedNot.length) notes.push(`Rated, not loved (★★★★½ or more, no ♥): ${someTitles(ratedNot)}.`);
	}
	return notes;
}

/** dropped ÷ (dropped + completed), overall and the kind you drop most (at least 5 either way). */
function dropNotes(db: Db): string[] {
	const rows = db
		.query(
			`SELECT w.kind AS kind, SUM(e.status = 'dropped') AS dropped, SUM(e.status = 'completed') AS completed
			 FROM entries e JOIN works w ON w.id = e.work_id
			 WHERE e.status IN ('dropped', 'completed')
			 GROUP BY w.kind`,
		)
		.all() as { kind: Kind; dropped: number; completed: number }[];
	const dropped = rows.reduce((s, r) => s + r.dropped, 0);
	const completed = rows.reduce((s, r) => s + r.completed, 0);
	if (dropped + completed < DROP_MIN_N) return [];
	const pct = (d: number, c: number) => Math.round((100 * d) / (d + c));
	const notes = [
		dropped === 0
			? `Nothing dropped yet: ${completed} finished.`
			: `You've dropped ${dropped} and finished ${completed}: a ${pct(dropped, completed)}% drop rate.`,
	];
	const perKind = rows.filter((r) => r.dropped + r.completed >= DROP_MIN_N && r.dropped > 0);
	if (perKind.length > 1 || (perKind.length === 1 && rows.length > 1)) {
		const worst = perKind.sort((a, b) => pct(b.dropped, b.completed) - pct(a.dropped, a.completed))[0]!;
		notes.push(`Most dropped: ${NOUN[worst.kind][1]}, ${worst.dropped} of ${worst.dropped + worst.completed} (${pct(worst.dropped, worst.completed)}%).`);
	}
	return notes;
}
