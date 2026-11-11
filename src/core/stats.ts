// Stats (SPEC.md, "Stats"; docs/design/README.md, "Stats"): one call, getStats, in two parts.
//
// 1. A written portrait of the whole library that needs no dates (src/core/statsPortrait.ts): what
//    it is, what you rate highest, what you love, how you rate, who you come back to, genres,
//    decades, countries, the backlog and endings. Each part is a sentence or two with covers.
// 2. By year, for the years with a dated finish: a lede, then the covers finished each month.
//
// Everything is plain SQL over entries, works and events, turned into sentences here and in
// statsPortrait.ts, with the wording rules in statsWords.ts.
//
// Rules worth knowing:
// - A "finish" is an entry with a finished_on date that was completed at least once. finished_on is
//   a local calendar date, or only a month or a year ("2019-03-04", "2019-03", "2019"; see
//   src/shared/dates.ts). All three start with the year, so SQL picks the year with substr(…, 1, 4).
// - A finish dated to a month goes in that month. One dated only by its year counts toward the year
//   (the lede, the year list) and sits in a last row after the months, "Sometime in 2019".
// - Completed entries with no finish date at all are counted as "undated" and never placed. The
//   "Roughly when?" screen (src/core/roughlyWhen.ts) is where you give them one.
// - Provisional ratings are left out of anything rating-based unless includeProvisional is on.
import type { EntryCard, MediumGroup, StatsMonth, StatsView } from "../shared/rpc";
import type { KindRegistry } from "../shared/kinds";
import type { Db } from "./db/database";
import { systemClock, type Clock } from "./db/time";
import { monthOf } from "../shared/dates";
import { cardContext, CARD_SELECT, toCard, type CardRow } from "./library";
import { getSetting } from "./settings";
import { byKind, heroCards, kindCounts, loadItems, portrait } from "./statsPortrait";
import { cap, count, listWords, MONTHS, num } from "./statsWords";

export { listWords } from "./statsWords";

/** Finished at least once: completed now, or completed before (a reread, or dropped on a second pass). */
const FINISHED = "e.finished_on IS NOT NULL AND (e.status = 'completed' OR e.times_completed > 0)";

export function getStats(db: Db, p: { year: number | null; includeProvisional: boolean }, clock: Clock = systemClock): StatsView {
	const now = clock();
	const prov = p.includeProvisional ? 1 : 0;
	// Groups include the trailing "Other", so custom kinds you haven't placed still count.
	const ctx = cardContext(db);
	const { groups, kinds } = ctx;

	// Part 1: the portrait.
	const items = loadItems(db, ctx, p.includeProvisional);
	const sections = portrait({ items, kinds, groups, tiers: getSetting(db, "tiers"), now });
	const provisional = (db.query("SELECT COUNT(*) AS n FROM entries WHERE rating IS NOT NULL AND rating_provisional = 1").get() as { n: number }).n;

	// Part 2: years with a dated finish, newest first. The year asked for, or the newest.
	const dated = db.query(`SELECT DISTINCT CAST(substr(e.finished_on, 1, 4) AS INTEGER) AS y FROM entries e WHERE ${FINISHED}`).all() as { y: number }[];
	const years = [...new Set(dated.map((r) => r.y))].filter((y) => y > 0).sort((a, b) => b - a);
	const year = p.year !== null && years.includes(p.year) ? p.year : (years[0] ?? null);

	// The same rule as Roughly when? (src/core/roughlyWhen.ts), so the two always agree.
	const undated = (db.query("SELECT COUNT(*) AS n FROM entries WHERE status = 'completed' AND finished_on IS NULL").get() as { n: number }).n;

	let months: StatsMonth[] = [];
	let lede = "";
	if (year !== null) {
		// Oldest first. String order is date order (compareDates), so in a month row a finish dated
		// only by the month comes before that month's days.
		const finished = (
			db.query(`${CARD_SELECT} WHERE ${FINISHED} AND substr(e.finished_on, 1, 4) = $year ORDER BY e.finished_on, w.title COLLATE NOCASE`).all({
				year: String(year),
			}) as CardRow[]
		).map((r) => ({ card: toCard(r, ctx), finishedOn: r.finished_on! }));
		months = monthRows(finished, year, now);
		lede = writeLede(db, { year, thisYear: now.getFullYear(), finished: finished.map((f) => f.card), groups, kinds, prov });
	}

	return {
		empty: items.length === 0,
		sections,
		hero: heroCards(items),
		provisional,
		year,
		years,
		lede,
		months,
		undated,
		undatedLine: undatedLine(undated, years.length),
	};
}

/**
 * Every month of the year up to now (or up to December for past years), newest first, empty ones
 * included (the page folds runs of them). Then, only when there are any, the finishes dated by the
 * year alone: a last row whose `month` is just the year and whose label is "Sometime in 2019".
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

/** The quiet line over the years: how many finished things have no date, and what that means here. */
function undatedLine(undated: number, years: number): string | null {
	if (!undated) return null;
	if (!years) {
		return undated === 1
			? "The one finished thing has no date yet, so there's nothing to show by year."
			: undated === 2
				? "Neither finished thing has a date yet, so there's nothing to show by year."
				: `None of the ${num(undated)} finished things has a date yet, so there's nothing to show by year.`;
	}
	const what = years === 1 ? "the year below is" : "the years below are";
	return `${cap(count(undated, "finished thing has", "finished things have"))} no date, so ${what} incomplete.`;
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
		const phrases = kindCounts(byKind(finished.map((c) => c.kind), o.groups), o.kinds, [finished.length]);
		parts.push(
			phrases.length === 1
				? `You finished ${phrases[0]} in ${year}.`
				: `You finished ${count(finished.length, "thing", "things")} in ${year}: ${listWords(phrases)}.`,
		);

		const fives = finished.filter((c) => c.rating === 10 && (o.prov === 1 || !c.provisional));
		if (fives.length === 1) parts.push(`${fives[0]!.title} got five stars.`);
		else if (fives.length > 1 && fives.length <= 3) parts.push(`${listWords(fives.map((c) => c.title))} got five stars.`);
		else if (fives.length > 3) parts.push(`${cap(num(fives.length))} of them got five stars.`);

		const loved = finished.filter((c) => c.loved).length;
		if (loved === finished.length && loved > 1) parts.push(loved === 2 ? "You loved both." : "You loved every one.");
		else if (loved === 1) parts.push(finished.length === 1 ? "You loved it." : "You loved one of them.");
		else if (loved > 1) parts.push(`You loved ${num(loved)} of them.`);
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
