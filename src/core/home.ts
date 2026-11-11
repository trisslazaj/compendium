// The Home view: what you're in the middle of, what you did lately, what's next.
// Shelves reuse the library's cards; the diary reads the events table (only changes made in the
// app: an import's hundreds of "added" rows aren't something you did that day). Home's "Lately" is
// the diary's first few lines; the Diary page pages through all of it (getDiary).
import { z } from "zod";
import { compareDates } from "../shared/dates";
import type { KindRegistry } from "../shared/kinds";
import type { DiaryDay, DiaryLine, DiaryPage, HomeView, Kind, KindInfo, Progress, Status } from "../shared/rpc";
import { getKinds } from "./customKinds";
import type { Db } from "./db/database";
import { systemClock, todayLocal, type Clock } from "./db/time";
import { formatProgress } from "./entries";
import { listLibrary, mediumGroups } from "./library";
import { coverUrls } from "./works";

const SHELF = 24;
const DIARY_LINES = 8;
/** A Diary page is whole days, at least this many lines (fewer only at the very start of your history). */
const DIARY_PAGE_LINES = 40;

export function getHome(db: Db, clock: Clock = systemClock): HomeView {
	const cards = (status: Status, sort: "updated" | "added") => listLibrary(db, { status, sort }).cards;

	// Recently finished: by finish date, newest first; undated (imported) ones after, by last update.
	// A finish known only by its month or year sorts as that period's first day (compareDates), so
	// "2019" comes after everything dated within 2019.
	const finished = cards("completed", "updated")
		.map((c, i) => ({ c, i, d: c.finishedOn }))
		.sort((a, b) => (a.d && b.d ? compareDates(b.d, a.d) : Number(a.d === null) - Number(b.d === null)) || a.i - b.i)
		.map((x) => x.c);

	return {
		continue: cards("in_progress", "updated").slice(0, SHELF),
		waiting: [...cards("caught_up", "updated"), ...cards("hiatus", "updated")],
		lately: lately(db, clock),
		finished: finished.slice(0, SHELF),
		upNext: cards("backlog", "added").reverse().slice(0, SHELF),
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
/** An event's timestamp (UTC) as your local calendar day. */
const localDay = (iso: string) => {
	const d = new Date(iso);
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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

/** What a day's events (oldest first) for one entry add up to. Empty when nothing worth saying happened. */
function linePhrases(events: EventRow[], kinds: KindRegistry): string[] {
	const kind = kinds.info(events[0]!.kind);
	const rereadAt = new Set(events.filter((e) => e.type === "reread").map((e) => e.at));
	const provisionalAt = new Set(events.filter((e) => e.type === "provisional" && parse(e.to_value) === true).map((e) => e.at));
	// Several bumps in a day read as one: only the furthest progress counts.
	const lastProgress = [...events].reverse().find((e) => e.type === "progress" && parse(e.to_value) !== null);
	const out: string[] = [];
	for (const e of events) {
		const to = parse(e.to_value);
		const from = parse(e.from_value);
		let p: string | null = null;
		switch (e.type) {
			case "created":
				p = createdPhrase((to as { status: Status }).status, kind);
				break;
			case "status":
				if (!rereadAt.has(e.at)) p = statusPhrase(to as Status, from as Status | null, kind);
				break;
			case "progress": {
				if (e !== lastProgress) break;
				const label = formatProgress(to as Progress, kind.unit);
				if (label) p = `${kind.verb} ${label}`;
				break;
			}
			case "rating": {
				if (to === null) p = "Cleared the rating";
				else {
					const r = to as number;
					const tilde = provisionalAt.has(e.at) || (r === e.rating && e.rating_provisional === 1);
					p = `Rated ${tilde ? "~" : ""}${stars(r)}`;
				}
				break;
			}
			case "loved":
				if (to === true) p = "Loved";
				break;
			case "why":
				if (to) p = "Wrote what it changed";
				break;
			case "note":
				if (to) p = "Added a note";
				break;
			case "reread":
				p = kind.rereadPhrase;
				break;
			case "dates":
				// No words on purpose: giving old entries a rough finish date ("Roughly when?") isn't
				// something you did today, and two hundred of them would bury the real lines.
				break;
		}
		if (p && !out.includes(p)) out.push(p);
	}
	return out;
}

/** One day's events (newest first) as lines: one per entry, in order of each line's latest event. */
function dayLines(events: EventRow[], kinds: KindRegistry): DiaryLine[] {
	const byEntry = new Map<string, EventRow[]>();
	for (const r of events) byEntry.set(r.entry_id, [...(byEntry.get(r.entry_id) ?? []), r]);
	const lines: DiaryLine[] = [];
	for (const evs of byEntry.values()) {
		const phrases = linePhrases([...evs].reverse(), kinds);
		if (!phrases.length) continue;
		const e = evs[0]!;
		lines.push({
			entryId: e.entry_id,
			workId: e.work_id,
			title: e.title,
			kind: e.kind,
			thumb: coverUrls({ id: e.work_id, cover_file: e.cover_file, updated_at: e.work_updated_at }).thumb,
			coverColor: e.cover_color,
			text: phrases.join(" · "),
		});
	}
	return lines;
}

/** Later than any event, for "start from the newest". */
const END_OF_TIME = "9999-12-31T23:59:59.999Z";

/**
 * Walks back through your history one local day at a time, newest first, starting with the day
 * before `before` (or today). Each step finds the newest in-app event left, then reads that whole
 * day, so a day is never split. Days where nothing worth saying happened are skipped.
 */
function* diaryDays(db: Db, before: string | null, group: string | null, clock: Clock): Generator<DiaryDay> {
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
		const start = dayStartIso(day);
		const lines = dayLines(ofDay.all({ ...params, start, end }) as EventRow[], kinds);
		end = start;
		if (lines.length) yield { day, label: dayLabel(day, today), lines };
	}
}

/** Home's "Lately": the newest few lines. */
function lately(db: Db, clock: Clock): DiaryDay[] {
	const days: DiaryDay[] = [];
	let left = DIARY_LINES;
	for (const day of diaryDays(db, null, null, clock)) {
		days.push({ ...day, lines: day.lines.slice(0, left) });
		left -= day.lines.length;
		if (left <= 0) break;
	}
	return days;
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

