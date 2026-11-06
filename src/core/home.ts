// The Home view: what you're in the middle of, what you did lately, what's next.
// Shelves reuse the library's cards; the Lately diary reads the events table (only changes made in
// the app: an import's hundreds of "added" rows aren't something you did that day).
import type { DiaryDay, DiaryLine, HomeView, Kind, Progress, Status } from "../shared/rpc";
import type { Db } from "./db/database";
import { systemClock, todayLocal, type Clock } from "./db/time";
import { formatProgress } from "./entries";
import { listLibrary } from "./library";
import { coverUrls } from "./works";

const SHELF = 24;
const DIARY_LINES = 8;

export function getHome(db: Db, clock: Clock = systemClock): HomeView {
	const cards = (status: Status, sort: "updated" | "added") => listLibrary(db, { status, sort }).cards;

	// Recently finished: by finish date, newest first; undated (imported) ones after, by last update.
	const finishedOn = new Map(
		(db.query("SELECT id, finished_on FROM entries WHERE status = 'completed'").all() as { id: string; finished_on: string | null }[]).map((r) => [
			r.id,
			r.finished_on ?? "",
		]),
	);
	const finished = cards("completed", "updated")
		.map((c, i) => ({ c, i, d: finishedOn.get(c.entryId) ?? "" }))
		.sort((a, b) => b.d.localeCompare(a.d) || a.i - b.i)
		.map((x) => x.c);

	return {
		continue: cards("in_progress", "updated").slice(0, SHELF),
		waiting: [...cards("caught_up", "updated"), ...cards("hiatus", "updated")],
		lately: diary(db, clock),
		finished: finished.slice(0, SHELF),
		upNext: cards("backlog", "added").reverse().slice(0, SHELF),
	};
}

// --- the diary -----------------------------------------------------------------------------

const VERB: Record<Kind, string> = {
	manga: "Read",
	manhwa: "Read",
	manhua: "Read",
	light_novel: "Read",
	web_novel: "Read",
	book: "Read",
	comic: "Read",
	anime: "Watched",
	show: "Watched",
	movie: "Watched",
	game: "Played",
	album: "Listened to",
};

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

const finishVerb = (kind: Kind) => (kind === "movie" ? "Watched" : kind === "album" ? "Listened" : "Finished");

const rereadPhrase = (kind: Kind) =>
	kind === "anime" || kind === "show" || kind === "movie"
		? "Started a rewatch"
		: kind === "game"
			? "Started a replay"
			: kind === "album"
				? "Listening again"
				: "Started a reread";

function statusPhrase(to: Status, from: Status | null, kind: Kind): string {
	switch (to) {
		case "completed":
			return finishVerb(kind);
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

function createdPhrase(status: Status, kind: Kind): string {
	if (status === "backlog") return "Added to Backlog";
	if (status === "in_progress") return "Started";
	if (status === "completed") return finishVerb(kind);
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
function linePhrases(events: EventRow[]): string[] {
	const kind = events[0]!.kind;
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
				const label = formatProgress(to as Progress, kind);
				if (label) p = `${VERB[kind]} ${label}`;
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
				p = rereadPhrase(kind);
				break;
		}
		if (p && !out.includes(p)) out.push(p);
	}
	return out;
}

function diary(db: Db, clock: Clock): DiaryDay[] {
	const rows = db
		.query(
			`SELECT ev.id, ev.entry_id, ev.type, ev.from_value, ev.to_value, ev.at,
			        e.work_id, e.rating, e.rating_provisional,
			        w.kind, w.title, w.cover_file, w.cover_color, w.updated_at AS work_updated_at
			 FROM events ev JOIN entries e ON e.id = ev.entry_id JOIN works w ON w.id = e.work_id
			 WHERE ev.origin = 'app'
			 ORDER BY ev.at DESC, ev.id DESC
			 LIMIT 600`,
		)
		.all() as EventRow[];

	// One line per entry per day, in order of each line's latest event.
	const groups = new Map<string, { day: string; events: EventRow[] }>();
	for (const r of rows) {
		const day = localDay(r.at);
		const key = `${day}|${r.entry_id}`;
		const g = groups.get(key) ?? { day, events: [] };
		g.events.push(r);
		groups.set(key, g);
	}

	const today = todayLocal(clock);
	const days: DiaryDay[] = [];
	let count = 0;
	for (const { day, events } of groups.values()) {
		if (count >= DIARY_LINES) break;
		const chronological = [...events].reverse();
		const phrases = linePhrases(chronological);
		if (!phrases.length) continue;
		const e = events[0]!;
		const line: DiaryLine = {
			entryId: e.entry_id,
			workId: e.work_id,
			title: e.title,
			kind: e.kind,
			thumb: coverUrls({ id: e.work_id, cover_file: e.cover_file, updated_at: e.work_updated_at }).thumb,
			coverColor: e.cover_color,
			text: phrases.join(" · "),
		};
		const last = days[days.length - 1];
		if (last?.day === day) last.lines.push(line);
		else days.push({ day, label: dayLabel(day, today), lines: [line] });
		count++;
	}
	return days;
}

