// Stats as "a year in covers" with a written summary (docs/design/README.md, "Stats"; SPEC.md, "Stats").
// Everything is plain SQL over entries, works and events, then turned into sentences here.
//
// Rules worth knowing:
// - A "finish" is an entry with a finished_on date that was completed at least once. finished_on is
//   a local calendar date, or only a month or a year ("2019-03-04", "2019-03", "2019"; see
//   src/shared/dates.ts). All three start with the year, so SQL picks the year with substr(…, 1, 4).
// - A finish dated to a month goes in that month. One dated only by its year counts toward the year
//   (the lede, the year tabs) and sits in a last row after the months, "Sometime in 2019".
// - Completed entries with no finish date at all are counted as "undated" and never placed. The
//   "Roughly when?" screen (src/core/roughlyWhen.ts) is where you give them one.
// - Provisional ratings are left out of anything rating-based unless includeProvisional is on.
// - Notes are all-time; the lede and months are about the chosen year.
import { cardContext, CARD_SELECT, toCard, type CardRow } from "./library";
import type { KindRegistry } from "../shared/kinds";
import type { EntryCard, Kind, MediumGroup, StatsMonth, StatsView } from "../shared/rpc";
import type { Db } from "./db/database";
import { systemClock, type Clock } from "./db/time";
import { monthOf } from "../shared/dates";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Nouns for sentences ("1 light novel", "3 manga", "2 podcasts") come from the kind registry.

// Spec, "★ vs ♥": loved with ★★★½ or lower, or ★★★★½ or higher without ♥ (ratings count half-stars).
const LOVED_MAX_RATING = 7;
const RATED_MIN_RATING = 9;
const GENRE_MIN_N = 3;
const DROP_MIN_N = 5;
const CREATOR_MIN_N = 2;
/** How many of the longest-waiting backlog titles the backlog note names. */
const BACKLOG_OLDEST = 3;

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

/** How many of each kind, biggest first, then in medium-group order, so "3 books and 2 games" reads biggest first. */
function byKind(list: Kind[], groups: MediumGroup[]): [Kind, number][] {
	const order = groups.flatMap((g) => g.kinds);
	const n = new Map<Kind, number>();
	for (const k of list) n.set(k, (n.get(k) ?? 0) + 1);
	return [...n.entries()].sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]));
}

/** [book, 3] → "3 books" */
const kindCount = ([k, n]: [Kind, number], kinds: KindRegistry) => count(n, kinds.info(k).noun, kinds.info(k).nounPlural);

/** A UTC timestamp's local month: "March 2026". */
function monthYear(iso: string): string {
	const d = new Date(iso);
	return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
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
	// Groups include the trailing "Other", so custom kinds you haven't placed still count.
	const ctx = cardContext(db);
	const { groups, kinds } = ctx;

	// Years with any dated finish, newest first; the current year is always there.
	const dated = db.query(`SELECT DISTINCT CAST(substr(e.finished_on, 1, 4) AS INTEGER) AS y FROM entries e WHERE ${FINISHED}`).all() as { y: number }[];
	const years = [...new Set([thisYear, ...dated.map((r) => r.y)])].filter((y) => y > 0).sort((a, b) => b - a);

	// Oldest first. String order is date order (compareDates), so in a month row a finish dated
	// only by the month comes before that month's days.
	const finished = (
		db.query(`${CARD_SELECT} WHERE ${FINISHED} AND substr(e.finished_on, 1, 4) = $year ORDER BY e.finished_on, w.title COLLATE NOCASE`).all({
			year: String(year),
		}) as CardRow[]
	).map((r) => ({ card: toCard(r, ctx), finishedOn: r.finished_on! }));

	const months = monthRows(finished, year, now);
	const lede = writeLede(db, { year, thisYear, finished: finished.map((f) => f.card), groups, kinds, prov });

	const undated = (db.query("SELECT COUNT(*) AS n FROM entries WHERE status = 'completed' AND finished_on IS NULL").get() as { n: number }).n;

	return {
		year,
		years,
		lede,
		months,
		allTime: writeAllTime(db, prov, ratingOk),
		notes: [
			...genreNotes(db, groups, prov, ratingOk),
			...loveNotes(db, prov, ratingOk),
			...creatorNotes(db, prov, ratingOk),
			...dropNotes(db, kinds),
			...backlogNotes(db, groups, kinds),
		],
		undated,
	};
}

/**
 * Every month of the year up to now (or up to December for past years), newest first, empty ones
 * included. Then, only when there are any, the finishes dated by the year alone: a last row whose
 * `month` is just the year and whose label is "Sometime in 2019".
 */
function monthRows(finished: { card: EntryCard; finishedOn: string }[], year: number, now: Date): StatsMonth[] {
	const latestFinished = finished.reduce((m, f) => Math.max(m, monthOf(f.finishedOn) ?? 0), 0);
	const last = year < now.getFullYear() ? 12 : Math.max(latestFinished, year === now.getFullYear() ? now.getMonth() + 1 : 0);
	const out: StatsMonth[] = [];
	for (let m = last; m >= 1; m--) {
		out.push({
			month: `${year}-${String(m).padStart(2, "0")}`,
			label: MONTHS[m - 1]!,
			cards: finished.filter((f) => monthOf(f.finishedOn) === m).map((f) => f.card),
		});
	}
	const sometime = finished.filter((f) => monthOf(f.finishedOn) === null);
	if (sometime.length) out.push({ month: String(year), label: `Sometime in ${year}`, cards: sometime.map((f) => f.card) });
	return out;
}

function writeLede(
	db: Db,
	o: { year: number; thisYear: number; finished: EntryCard[]; groups: MediumGroup[]; kinds: KindRegistry; prov: number },
): string {
	const { year, finished } = o;
	const y = String(year);
	const parts: string[] = [];

	if (!finished.length) {
		parts.push(year === o.thisYear ? `Nothing finished in ${year} yet.` : `Nothing finished in ${year}.`);
	} else {
		const phrases = byKind(finished.map((c) => c.kind), o.groups).map((k) => kindCount(k, o.kinds));
		parts.push(phrases.length === 1 ? `You finished ${phrases[0]} in ${year}.` : `You finished ${count(finished.length, "thing", "things")} in ${year}: ${listWords(phrases)}.`);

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

/**
 * The creators you've rated most and best (SPEC.md, "Creators": at least 2 rated entries each).
 * Everyone in works.creators counts except publishers, who'd crowd out the people who made things.
 * "Most rated" is only said when one creator clearly leads; a tie at the top says nothing.
 */
function creatorNotes(db: Db, prov: number, ratingOk: string): string[] {
	const rows = db
		.query(
			`WITH credits AS (
			   -- one row per rated entry and person, even when a work credits someone twice (author and artist)
			   SELECT e.rating AS rating, lower(trim(c.value ->> '$.name')) AS who, MIN(trim(c.value ->> '$.name')) AS name
			   FROM entries e
			   JOIN works w ON w.id = e.work_id,
			        json_each(w.creators) AS c
			   WHERE ${ratingOk}
			     AND trim(COALESCE(c.value ->> '$.name', '')) <> ''
			     AND COALESCE(c.value ->> '$.role', '') <> 'publisher'
			   GROUP BY e.id, who
			 )
			 SELECT MIN(name) AS name, COUNT(*) AS n, AVG(rating) AS avg
			 FROM credits
			 GROUP BY who
			 HAVING COUNT(*) >= ${CREATOR_MIN_N}`,
		)
		.all({ prov }) as { name: string; n: number; avg: number }[];
	if (!rows.length) return [];
	const byCount = [...rows].sort((a, b) => b.n - a.n || b.avg - a.avg || a.name.localeCompare(b.name));
	const byAvg = [...rows].sort((a, b) => b.avg - a.avg || b.n - a.n || a.name.localeCompare(b.name));
	const most = byCount[0]!;
	const best = byAvg[0]!;
	const leads = byCount.length === 1 || most.n > byCount[1]!.n;
	const mostWords = `${most.name}, ${most.n} rated, averaging ${starsWord(most.avg)}`;
	if (leads && most === best) return [`Most rated and highest rated creator: ${mostWords}.`];
	const notes: string[] = [];
	if (leads) notes.push(`Most rated creator: ${mostWords}.`);
	notes.push(`Highest rated creator: ${best.name}, ${starsWord(best.avg)} on average across ${best.n}.`);
	return notes;
}

/** The backlog: how big it is, by kind, and what has waited longest in it (by date added). */
function backlogNotes(db: Db, groups: MediumGroup[], kinds: KindRegistry): string[] {
	const rows = db
		.query("SELECT w.kind AS kind, w.title AS title, e.created_at AS added FROM entries e JOIN works w ON w.id = e.work_id WHERE e.status = 'backlog' ORDER BY e.created_at, e.rowid")
		.all() as { kind: Kind; title: string; added: string }[];
	if (!rows.length) return [];
	const counts = byKind(rows.map((r) => r.kind), groups);
	const since = `since ${monthYear(rows[0]!.added)}`;
	if (rows.length === 1) return [`The backlog holds ${kindCount(counts[0]!, kinds)}: ${rows[0]!.title}, waiting ${since}.`];

	// Up to four kinds by name; past that, three and "N more".
	const named = counts.length > 4 ? counts.slice(0, 3) : counts;
	const phrases = named.map((k) => kindCount(k, kinds));
	const rest = rows.length - named.reduce((s, [, n]) => s + n, 0);
	if (rest > 0) phrases.push(`${rest} more`);
	const oldest = rows.slice(0, BACKLOG_OLDEST).map((r) => r.title);
	oldest[0] = `${oldest[0]} (${since})`;
	return [
		counts.length === 1 ? `The backlog holds ${phrases[0]}.` : `The backlog holds ${rows.length}: ${listWords(phrases)}.`,
		`Waiting longest: ${listWords(oldest)}.`,
	];
}

/** dropped ÷ (dropped + completed), overall and the kind you drop most (at least 5 either way). */
function dropNotes(db: Db, kinds: KindRegistry): string[] {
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
		notes.push(`Most dropped: ${kinds.info(worst.kind).nounPlural}, ${worst.dropped} of ${worst.dropped + worst.completed} (${pct(worst.dropped, worst.completed)}%).`);
	}
	return notes;
}
