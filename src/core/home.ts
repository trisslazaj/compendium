// The Home view: what you're in the middle of, what you did lately, what's next.
// Its covers are the library's cards; the diary reads the events table (only changes made in the
// app: an import's hundreds of "added" rows aren't something you did that day). Home's "Lately" is
// the last few works in the diary; the Diary page pages through all of it (getDiary).
import { z } from "zod";
import { UNIT_PLURAL, type KindRegistry } from "../shared/kinds";
import type { DiaryDay, DiaryLine, DiaryPage, EntryCard, HomeBanner, HomeView, Kind, KindInfo, LatelyCard, Progress, Status, Unit } from "../shared/rpc";
import { getKinds } from "./customKinds";
import type { Db } from "./db/database";
import { systemClock, todayLocal, type Clock } from "./db/time";
import { formatProgress } from "./entries";
import { CARD_SELECT, cardContext, mediumGroups, toCard, type CardContext, type CardRow } from "./library";
import { coverUrls } from "./works";

/** What Home has room for: the banner and a row of seven, then three and three. */
const CONTINUE = 8;
const LATELY = 3;
const UP_NEXT = 3;
/** Lately looks back this many local calendar days, today included. */
const LATELY_DAYS = 30;
/** A Diary page is whole days, at least this many lines (fewer only at the very start of your history). */
const DIARY_PAGE_LINES = 40;

export function getHome(db: Db, clock: Clock = systemClock): HomeView {
	const ctx = cardContext(db);
	const recent = lately(db, clock, ctx);
	// Last touched first, whatever the Library is sorted by.
	const cont = (db.query(`${CARD_SELECT} WHERE e.status = 'in_progress' ORDER BY e.updated_at DESC LIMIT ${CONTINUE}`).all() as CardRow[]).map((r) => toCard(r, ctx));
	return {
		empty: !db.query("SELECT 1 FROM entries LIMIT 1").get(),
		continue: cont,
		inProgress: (db.query("SELECT COUNT(*) AS n FROM entries WHERE status = 'in_progress'").get() as { n: number }).n,
		banner: cont[0] ? banner(db, cont[0].entryId) : null,
		lately: recent,
		// Whether the Diary shows anything: a card in Lately proves it; otherwise look for its newest
		// day with the same walk the Diary page does.
		hasDiary: recent.length > 0 || !diaryDays(db, null, null, clock).next().done,
		upNext: upNext(db, ctx),
		finished: finished(db),
	};
}

/**
 * The rating of everything you've finished, from the first to the latest: what the hills behind Home
 * are drawn from. Something with no finish date is taken to be old.
 */
const finished = (db: Db): (number | null)[] =>
	(db.query("SELECT rating FROM entries WHERE status = 'completed' ORDER BY finished_on, updated_at, id").all() as { rating: number | null }[]).map((r) => r.rating);

/**
 * From the board: works you could start now, then the ones right after something you're in the middle
 * of, then whatever is the fewest steps away.
 */
function upNext(db: Db, ctx: CardContext): EntryCard[] {
	const card = db.query(`${CARD_SELECT} WHERE e.id = ? AND e.status = 'backlog'`);
	const places = [...ctx.places].sort(([, a], [, b]) => Number(b.ready) - Number(a.ready) || Number(b.soon) - Number(a.soon) || a.steps - b.steps);
	const next: EntryCard[] = [];
	for (const [id] of places) {
		const row = card.get(id) as CardRow | null;
		if (row && next.push(toCard(row, ctx)) === UP_NEXT) break;
	}
	return next;
}

/** The banner's details for one entry: one row, read only for the first Continue card. */
function banner(db: Db, entryId: string): HomeBanner | null {
	const r = db
		.query(
			`SELECT e.progress_season, e.progress_value, e.progress_unit, e.progress_text,
			        w.kind, w.unit, w.season_episodes, w.synopsis
			 FROM entries e JOIN works w ON w.id = e.work_id WHERE e.id = ?`,
		)
		.get(entryId) as {
		progress_season: number | null;
		progress_value: number | null;
		progress_unit: Unit | null;
		progress_text: string | null;
		kind: Kind;
		unit: Unit | null;
		season_episodes: string | null;
		synopsis: string | null;
	} | null;
	if (!r) return null;
	return {
		entryId,
		progress: { season: r.progress_season, value: r.progress_value, unit: r.progress_unit, text: r.progress_text },
		// Resolved the way the work page and bumpProgress do: the work's own unit, else its kind's.
		unit: r.unit ?? getKinds(db).info(r.kind).unit,
		seasonEpisodes: r.season_episodes ? (JSON.parse(r.season_episodes) as number[]) : null,
		synopsis: r.synopsis?.trim() || null,
	};
}

// --- the diary -----------------------------------------------------------------------------
// The words for each kind (Read, Watched, Finished, Started a rewatch…) come from the kind registry.

const STATUS_NAME: Record<Status, string> = {
	in_progress: "In Progress",
	caught_up: "Caught Up",
	on_hold: "On Hold",
	revisit: "Revisit",
	hiatus: "Hiatus",
	dropped: "Dropped",
	backlog: "Backlog",
	completed: "Completed",
};

function statusPhrase(to: Status, from: Status | null, kind: KindInfo): string {
	switch (to) {
		case "completed":
			return kind.finishVerb;
		case "in_progress":
			return from === "on_hold" || from === "dropped" || from === "hiatus" ? "Picked up again" : "Started";
		case "caught_up":
			return "Caught up";
		case "on_hold":
			return "Put on hold";
		case "dropped":
			return "Dropped";
		case "backlog":
			return "Moved to Backlog";
		case "revisit":
			return "Marked to revisit";
		case "hiatus":
			return "On hiatus";
	}
}

function createdPhrase(status: Status, kind: KindInfo): string {
	if (status === "backlog") return "Added to Backlog";
	if (status === "in_progress") return "Started";
	if (status === "completed") return kind.finishVerb;
	return `Added as ${STATUS_NAME[status]}`;
}

/** 9 → "★★★★½" */
const stars = (r: number) => "★".repeat(Math.floor(r / 2)) + (r % 2 ? "½" : "");

const pad = (n: number) => String(n).padStart(2, "0");
/** A moment as its local calendar day: "2026-11-06". */
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** An event's timestamp (UTC) as your local calendar day. */
const localDay = (iso: string) => ymd(new Date(iso));
/** The calendar day `n` days after `day` (before, when n is negative). Date does the month ends and clock changes. */
const shiftDay = (day: string, n: number) => {
	const [y, m, d] = day.split("-").map(Number);
	return ymd(new Date(y!, m! - 1, d! + n));
};
/** The UTC timestamp where a local calendar day begins, in the same format as events.at, so the two compare as strings. */
const dayStartIso = (day: string) => {
	const [y, m, d] = day.split("-").map(Number);
	return new Date(y!, m! - 1, d!).toISOString();
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Today", "Yesterday", "Tuesday" within the week, then "Tue 4 Nov" (with the year if it isn't this one). */
export function dayLabel(day: string, today: string): string {
	const at = (s: string) => {
		const [y, m, d] = s.split("-").map(Number);
		return new Date(y!, m! - 1, d!, 12);
	};
	const then = at(day);
	const now = at(today);
	const n = Math.round((now.getTime() - then.getTime()) / 86_400_000);
	if (n <= 0) return "Today";
	if (n === 1) return "Yesterday";
	if (n < 7) return WEEKDAYS[then.getDay()]!;
	const label = `${WEEKDAYS[then.getDay()]!.slice(0, 3)} ${then.getDate()} ${MONTHS[then.getMonth()]}`;
	return then.getFullYear() === now.getFullYear() ? label : `${label} ${then.getFullYear()}`;
}

interface EventRow {
	id: string;
	entry_id: string;
	type: string;
	from_value: string | null;
	to_value: string | null;
	at: string;
	work_id: string;
	rating: number | null;
	rating_provisional: number;
	kind: Kind;
	title: string;
	cover_file: string | null;
	cover_color: string | null;
	work_updated_at: string;
}

const parse = (v: string | null): unknown => (v === null ? null : JSON.parse(v));

/**
 * When several things happened to a work in a day, a card names the one that matters most: the
 * lowest rank here. Finishing beats any other change of status, which beats a rating, then
 * progress, then ♥, then notes.
 */
const RANK = { finish: 0, status: 1, rating: 2, progress: 3, loved: 4, note: 5 } as const;

interface Phrase {
	/** The diary's words: "Watched 3 episodes, up to S2 E6". */
	text: string;
	/** The card's words, where they're shorter: "Watched 3 episodes". */
	short?: string;
	rank: number;
}

/**
 * A day's progress steps for one entry (oldest first) as one phrase. When every step is a plain
 * number in one unit (and one season), it counts how far you got, from where the first step started
 * to where the last one ended: "Watched 3 episodes". The diary has no progress chip, so its version
 * adds where that was: "Watched 3 episodes, up to S2 E6". A count of 1, a count that isn't a whole
 * number, a change of season or unit, or a start from nothing says where you got to instead:
 * "Watched S2 E4".
 */
function progressPhrase(steps: EventRow[], kind: KindInfo): Omit<Phrase, "rank"> | null {
	const points = steps.flatMap((e) => [parse(e.from_value), parse(e.to_value)] as (Progress | null)[]);
	const start = points[0] ?? null;
	const end = points[points.length - 1] ?? null;
	const label = end ? formatProgress(end, kind.unit) : null;
	if (!end || !label) return null;
	const where = { text: `${kind.verb} ${label}` };

	if (!start) return where;
	const unit = start.unit ?? kind.unit;
	const plain = (p: Progress | null) => p !== null && p.value !== null && !p.text && (p.unit ?? kind.unit) === unit && p.season === start.season;
	if (!points.every(plain)) return where;
	const n = end.value! - start.value!; // both numbers: plain() checked
	if (!Number.isInteger(n) || n < 2) return where;
	const count = `${kind.verb} ${n} ${UNIT_PLURAL[unit]}`;
	return { text: `${count}, up to ${label}`, short: count };
}

/**
 * What a day's events (oldest first) for one entry add up to. `text` is the diary's line, every
 * phrase in order ("Read 2 chapters, up to Ch. 42 · Loved · Rated ~★★★★½"); `short` is the card's:
 * the phrase that matters most (RANK), with the day's rating beside it as stars when that isn't
 * already it ("Finished · ★★★★½"). Null when nothing worth saying happened.
 */
function describeDay(events: EventRow[], kinds: KindRegistry): { text: string; short: string } | null {
	const kind = kinds.info(events[0]!.kind);
	const rereadAt = new Set(events.filter((e) => e.type === "reread").map((e) => e.at));
	const provisionalAt = new Set(events.filter((e) => e.type === "provisional" && parse(e.to_value) === true).map((e) => e.at));
	const steps = events.filter((e) => e.type === "progress");
	const phrases: Phrase[] = [];
	const say = (rank: number, text: string, short?: string) => {
		if (!phrases.some((p) => p.text === text)) phrases.push({ text, short, rank });
	};
	let rated: string | null = null; // the day's rating as it ended up, "~★★★★½"
	for (const e of events) {
		const to = parse(e.to_value);
		const from = parse(e.from_value);
		switch (e.type) {
			case "created": {
				const status = (to as { status: Status }).status;
				say(status === "completed" ? RANK.finish : RANK.status, createdPhrase(status, kind));
				break;
			}
			case "status":
				if (!rereadAt.has(e.at)) say(to === "completed" ? RANK.finish : RANK.status, statusPhrase(to as Status, from as Status | null, kind));
				break;
			case "progress": {
				// All the day's steps make one phrase, said where the last one happened.
				if (e !== steps[steps.length - 1]) break;
				const p = progressPhrase(steps, kind);
				if (p) say(RANK.progress, p.text, p.short);
				break;
			}
			case "rating": {
				if (to === null) {
					rated = null;
					say(RANK.rating, "Cleared the rating");
				} else {
					const r = to as number;
					const tilde = provisionalAt.has(e.at) || (r === e.rating && e.rating_provisional === 1);
					rated = `${tilde ? "~" : ""}${stars(r)}`;
					say(RANK.rating, `Rated ${rated}`);
				}
				break;
			}
			case "loved":
				if (to === true) say(RANK.loved, "Loved");
				break;
			case "why":
				if (to) say(RANK.note, "Wrote what it changed");
				break;
			case "note":
				if (to) say(RANK.note, "Added a note");
				break;
			case "reread":
				say(RANK.status, kind.rereadPhrase);
				break;
			case "dates":
				// No words on purpose: giving old entries a rough finish date ("Roughly when?") isn't
				// something you did today, and two hundred of them would bury the real lines.
				break;
		}
	}
	if (!phrases.length) return null;
	// Of equal ranks the latest wins: "Added to Backlog", then "Started", is a start.
	const top = phrases.reduce((best, p) => (p.rank <= best.rank ? p : best));
	const short = top.short ?? top.text;
	return {
		text: phrases.map((p) => p.text).join(" · "),
		short: rated && top.rank !== RANK.rating ? `${short} · ${rated}` : short,
	};
}

/** One day's events (newest first) as lines: one per entry, in order of each line's latest event. */
function dayLines(events: EventRow[], kinds: KindRegistry): DiaryLine[] {
	const byEntry = new Map<string, EventRow[]>();
	for (const r of events) byEntry.set(r.entry_id, [...(byEntry.get(r.entry_id) ?? []), r]);
	const lines: DiaryLine[] = [];
	for (const evs of byEntry.values()) {
		const said = describeDay([...evs].reverse(), kinds);
		if (!said) continue;
		const e = evs[0]!;
		lines.push({
			entryId: e.entry_id,
			workId: e.work_id,
			title: e.title,
			kind: e.kind,
			thumb: coverUrls({ id: e.work_id, cover_file: e.cover_file, updated_at: e.work_updated_at }).thumb,
			coverColor: e.cover_color,
			text: said.text,
			short: said.short,
		});
	}
	return lines;
}

/** Later than any event, for "start from the newest". */
const END_OF_TIME = "9999-12-31T23:59:59.999Z";

/**
 * Walks back through your history one local day at a time, newest first, starting with the day
 * before `before` (or the newest day there is). Each step finds the newest in-app event left, then
 * reads that whole day, so a day is never split. Days where nothing worth saying happened are
 * skipped. With `since`, the walk stops at days older than that one.
 */
function* diaryDays(db: Db, before: string | null, group: string | null, clock: Clock, since: string | null = null): Generator<DiaryDay> {
	const today = todayLocal(clock);
	const kinds = getKinds(db);
	// The medium filter: the group's kinds (its "Other" group included), as bound parameters.
	const params: Record<string, string> = {};
	let only = "";
	if (group) {
		const groupKinds = mediumGroups(db, kinds).find((g) => g.id === group)?.kinds ?? [];
		groupKinds.forEach((k, i) => (params[`k${i}`] = k));
		only = `AND w.kind IN (${groupKinds.map((_, i) => `$k${i}`).join(", ") || "NULL"})`;
	}
	const from = "FROM events ev JOIN entries e ON e.id = ev.entry_id JOIN works w ON w.id = e.work_id";
	const newest = db.query(`SELECT ev.at ${from} WHERE ev.origin = 'app' AND ev.at < $end ${only} ORDER BY ev.at DESC LIMIT 1`);
	const ofDay = db.query(
		`SELECT ev.id, ev.entry_id, ev.type, ev.from_value, ev.to_value, ev.at,
		        e.work_id, e.rating, e.rating_provisional,
		        w.kind, w.title, w.cover_file, w.cover_color, w.updated_at AS work_updated_at
		 ${from}
		 WHERE ev.origin = 'app' AND ev.at >= $start AND ev.at < $end ${only}
		 ORDER BY ev.at DESC, ev.id DESC`,
	);

	let end = before ? dayStartIso(before) : END_OF_TIME;
	for (;;) {
		const latest = newest.get({ ...params, end }) as { at: string } | null;
		if (!latest) return;
		const day = localDay(latest.at);
		if (since && day < since) return;
		const start = dayStartIso(day);
		const lines = dayLines(ofDay.all({ ...params, start, end }) as EventRow[], kinds);
		end = start;
		if (lines.length) yield { day, label: dayLabel(day, today), lines };
	}
}

/**
 * Home's "Lately": the last few works you did something with, newest first, each as it is now plus what
 * happened that day. Not the ones in progress, which are right above it, or in the backlog: a title you
 * only saved isn't something you did.
 */
function lately(db: Db, clock: Clock, ctx: CardContext): LatelyCard[] {
	const today = todayLocal(clock);
	const card = db.query(`${CARD_SELECT} WHERE e.id = ? AND e.status NOT IN ('in_progress', 'backlog')`);
	const seen = new Set<string>();
	const cards: LatelyCard[] = [];
	// Walking back from tomorrow starts with today, so an event stamped in the future (the Mac's
	// clock was moved) doesn't come first.
	for (const day of diaryDays(db, shiftDay(today, 1), null, clock, shiftDay(today, 1 - LATELY_DAYS))) {
		for (const line of day.lines) {
			if (seen.has(line.entryId)) continue;
			seen.add(line.entryId);
			const row = card.get(line.entryId) as CardRow | null;
			if (row && cards.push({ ...toCard(row, ctx), short: line.short, text: line.text }) === LATELY) return cards;
		}
	}
	return cards;
}

const DiaryQueryZ = z.object({
	before: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
	group: z.string().max(100).nullable(),
});

/**
 * The whole diary, a page at a time: whole days, newest first, until the page has at least
 * `pageLines` lines. Pass the page's `next` back as `before` for the days before it; `next` is null
 * once there's nothing older. Optionally only one medium group.
 */
export function getDiary(db: Db, raw: { before: string | null; group: string | null }, clock: Clock = systemClock, pageLines = DIARY_PAGE_LINES): DiaryPage {
	const p = DiaryQueryZ.parse(raw);
	const days: DiaryDay[] = [];
	let lines = 0;
	for (const day of diaryDays(db, p.before, p.group, clock)) {
		// The page is full, and this day proves there's more: the next page starts before the last day shown.
		if (lines >= pageLines) return { days, next: days[days.length - 1]!.day };
		days.push(day);
		lines += day.lines.length;
	}
	return { days, next: null };
}

