// Commands in the ⌘K bar: "read tbate 250", "finish dune 4.5 2019", "add blood meridian". The grammar
// lives in src/shared/command.ts; this file resolves a command against your library and runs it
// through the same entry functions the work page and the +1 button use, so history is written as
// usual (origin "app").
//
// The preview is never written separately from the run: plan() works out the steps, then applies
// them inside a transaction that is always rolled back and describes the before and after rows.
// run() plans again from the same text and applies the same steps for real, so the line the bar
// showed is what happens. Undo puts the entry row back as it was and drops the events the command
// wrote: an undone typo isn't history. Undoing a delete puts the entry and every event back exactly
// as they were, row ids included.
//
// `note` is the one command with no title: its words, the works attached with @ and a picture go to
// the Commonplace (src/core/clips.ts) through createClip, the call the Commonplace itself makes. The
// preview is a rolled-back createClip too (a picture's bytes only come with ↩), and Undo deletes the
// note again, unless it was changed since.
import { z, ZodError } from "zod";
import {
	ACTION_STATUS,
	ADDING_ACTIONS,
	dayBefore,
	parseArgs,
	readCommand,
	readNote,
	STATUS_NAME,
	stars,
	titleScore,
	titleWords,
	type CommandArgs,
	type CommandWords,
} from "../shared/command";
import { formatDate, MONTH_NAMES } from "../shared/dates";
import { UNIT_PLURAL, type KindRegistry } from "../shared/kinds";
import { nextProgress } from "../shared/progress";
import type {
	ClipWork,
	CommandAction,
	CommandChange,
	CommandEffect,
	CommandHit,
	CommandNote,
	CommandPlan,
	CommandRequest,
	CommandRun,
	CommandRunRequest,
	CoreApi,
	EntryPatch,
	Kind,
	Result,
	Status,
	Unit,
} from "../shared/rpc";
import { ClipError, createClip, deleteClip, getClip, getClipRow, type ClipsCtx } from "./clips";
import { changeIntent } from "./intent";
import { getKinds } from "./customKinds";
import { transaction, type Db } from "./db/database";
import { systemClock, todayLocal, type Clock } from "./db/time";
import { ulid } from "./db/ulid";
import * as entries from "./entries";
import { BuiltinKind, HALF_STEP_UNITS, KindId } from "./kinds";
import { REASON_COLUMNS, cardContext, toCard, type CardRow } from "./library";
import { getSetting } from "./settings";
import { findWorkBySource } from "./sources/store";
import { insertManualWork } from "./works";

export interface CommandDeps {
	db: Db;
	clock?: Clock;
	/** The palette's add path (the source service): fetch the hit, store it, add the entry. */
	addFromHit: CoreApi["addFromHit"];
	/** The data folder: a note's picture goes in its clips/. Without one, a note can't keep a picture. */
	dataDir?: string;
}

export interface Commands {
	plan(p: CommandRequest): CommandPlan;
	run(p: CommandRunRequest): Promise<CommandRun>;
	undo(p: { token: string }): Result;
}

// --- validation ------------------------------------------------------------------------------

const HitZ = z.object({
	source: z.string().min(1).max(40),
	sourceId: z.string().min(1).max(300),
	kind: BuiltinKind,
	title: z.string().trim().min(1).max(500),
	altTitles: z.array(z.string().max(500)).max(50).optional(),
});
const RequestZ = z.object({
	text: z.string().max(500),
	kinds: z.array(KindId).max(100).nullable(),
	pick: z
		.union([z.object({ entryId: z.string().min(1) }), z.object({ hit: HitZ })])
		.nullable()
		.optional(),
	titleEnd: z.number().int().min(0).max(500).nullable().optional(),
	// The note's own limits (body length, how many works) are createClip's, so they read the same here.
	note: z
		.object({
			body: z.string().max(200_000),
			workIds: z.array(z.string().min(1).max(64)).max(1000),
			picture: z.boolean(),
			mention: z.string().max(200).nullable().optional(),
		})
		.nullable()
		.optional(),
});
const RunZ = z.object({ expect: z.string(), image: z.object({ data: z.string() }).nullable().optional() });

// --- your library, as the bar matches it ---------------------------------------------------------

type LibRow = CardRow & { alt_titles: string; work_unit: Unit | null; season_episodes: string | null };

/** The card query (library.ts), plus what matching and progress need: alt titles, unit, seasons. */
const LIB_SELECT = `
	SELECT e.*, ${REASON_COLUMNS}, w.kind, w.title, w.year, w.creators, w.cover_file, w.cover_color, w.updated_at AS work_updated_at,
	       w.total_units AS total_units, w.alt_titles AS alt_titles, w.unit AS work_unit, w.season_episodes AS season_episodes
	FROM entries e JOIN works w ON w.id = e.work_id`;

interface Item {
	row: LibRow;
	/** The title and its alt titles. */
	names: string[];
}

/** A library match and how well its names match what was typed (titleScore's tiers). */
interface Scored {
	item: Item;
	score: number;
}

function toItem(row: LibRow): Item {
	let alt: string[] = [];
	try {
		const parsed: unknown = JSON.parse(row.alt_titles);
		if (Array.isArray(parsed)) alt = parsed.filter((s): s is string => typeof s === "string");
	} catch {
		// unreadable alt titles: match the title alone
	}
	return { row, names: [row.title, ...alt] };
}

const seasonsOf = (row: LibRow): number[] | null => {
	try {
		const s: unknown = row.season_episodes ? JSON.parse(row.season_episodes) : null;
		return Array.isArray(s) && s.every((n) => typeof n === "number") ? (s as number[]) : null;
	} catch {
		return null;
	}
};

/** Statuses a log of progress picks back up: you're reading it again, so it's in progress. */
const RESUMES: ReadonlySet<Status> = new Set(["backlog", "on_hold", "dropped", "revisit"]);
const ACTIVE: ReadonlySet<Status> = new Set(["in_progress", "caught_up"]);
const DAY = 86_400_000;

/** What to type after the action word, when nothing has been typed yet. */
const ASK: Record<CommandAction, string> = {
	log: "Type a title, then where you are: 250, +3 or s2e4.",
	finish: "Type a title, then a rating and a date if you like: 4.5 2019.",
	start: "Type a title to start, and a date if it wasn't today.",
	rate: "Type a title, then a rating from 1 to 5 stars.",
	love: "Type a title to give it a ♥.",
	unlove: "Type a title to take its ♥ away.",
	queue: "Choose something for Up Next.",
	save: "Type a title, then an optional reason.",
	add: "Type a title to add to your Backlog.",
	hold: "Type a title to put On Hold.",
	drop: "Type a title to mark Dropped.",
	caught: "Type a title to mark Caught Up.",
	open: "Type a title to open.",
	delete: "Type a title to remove from your library.",
	note: "Type or paste anything worth keeping. @ attaches a work.",
};

/** What the words after the title should be, for the actions that take any. */
const ARGS_LIKE: Partial<Record<CommandAction, string>> = {
	log: "a position like 250, +3 or s2e4",
	finish: "a rating like 4.5 or a date like 2019",
	start: "a date like 2019 or yesterday",
	rate: "a rating from 1 to 5 stars",
};

const DATE_WORDS = ["today", "yesterday", ...MONTH_NAMES.map((m) => m.toLowerCase())];

/** A word that could become one of the action's arguments once you finish typing it: "4.", "+", "s2", "ch", "ye", "mar". */
function argumentStart(action: CommandAction, word: string): boolean {
	const w = word.toLowerCase();
	if (/^[+\d.,½★/-]/.test(w)) return true;
	if (action === "log") return /^(s\d*|se|sea|ch|ep?|vo?l?|pg?|tr)\.?$/.test(w);
	return (action === "finish" || action === "start") && w.length >= 2 && DATE_WORDS.some((x) => x.startsWith(w));
}

/** Why the words after a settled title (the bar's title chip) aren't arguments for this action. */
function notArguments(action: CommandAction, word: string, rest: string[]): string {
	const typed = `“${rest.join(" ")}”`;
	const like = ARGS_LIKE[action];
	if (!like) return `${typed} doesn't go with ${word.toLowerCase()}: it takes just a title.`;
	return rest.every((w) => argumentStart(action, w)) ? `${typed} isn't ${like} yet.` : `${typed} isn't ${like}.`;
}

// --- what a command does ---------------------------------------------------------------------------

type Step = { type: "patch"; patch: EntryPatch } | { type: "reread" };

/** How lines name a work: its title, and its kind's label when two entries share the title. */
interface Name {
	title: string;
	kind: string | null;
}
const named = (n: Name) => (n.kind ? `${n.title} (${n.kind})` : n.title);

type Effect =
	| { type: "collect"; name: Name; target: { workId: string } | { hit: CommandHit }; queue: boolean; reason: string }
	| { type: "entry"; entryId: string; name: Name; kind: Kind; steps: Step[] }
	| { type: "add"; hit: CommandHit; status: Status; rating: number | null; patch: EntryPatch }
	| { type: "open"; workId: string; name: Name }
	| { type: "remove"; entryId: string; name: Name }
	| { type: "note"; body: string; workIds: string[]; picture: boolean };

/** A reading of the words: the first `words` are the title, the rest are arguments. */
interface Reading {
	words: number;
	args: CommandArgs;
}

const ROLLBACK = Symbol("dry run");

/** A stored row as SQLite has it, with its rowid, so it can go back exactly where it was. */
type StoredRow = Record<string, unknown> & { _rowid: number };

/** The last command that can be undone. */
type UndoRecord =
	| {
			type: "collect";
			token: string;
			entryId: string;
			added: boolean;
			before: number | null;
			after: number | null;
			path: string | null;
			updatedAt: string;
			noteId?: string;
			noteAt?: string;
	  }
	| ({ token: string; entryId: string; title: string } & (
			| {
					type: "edit";
					/** The entry as it was; null when the command added it. */
					before: entries.EntryRow | null;
					/** The events the command wrote. */
					eventIds: string[];
					/** The entry's updated_at right after the command: anything else that changed it since blocks the undo. */
					updatedAt: string;
			  }
			| {
					/** The command took the entry out of the library: everything that went with it, to put back. */
					type: "removed";
					entry: StoredRow;
					events: StoredRow[];
					/** Import items that pointed at it (the delete set them to NULL). */
					importItems: string[];
			  }
	  ))
	| {
			/** The command kept a note: undo deletes it again, unless it was edited since (its updated_at). */
			type: "note";
			token: string;
			clipId: string;
			updatedAt: string;
	  };

/** titleScore for the same words with a typo: the lowest match there is. */
const TYPO_SCORE = 60;

/** How long the line's quote of a note runs before it's cut ("“The night is darkest just before…”"). */
const NOTE_QUOTE_CHARS = 48;

/**
 * What the line calls a note: its first words, in quotes; "A picture" when it has none. A note that is
 * one quotation already keeps its own marks rather than gaining a second pair, and one that opens
 * with a quotation ("“I have no enemies.” Thorfinn…") is shown as it starts, unquoted.
 */
export function noteQuote(body: string): string {
	const flat = body.replace(/\s+/g, " ").trim();
	if (!flat) return "A picture";
	const whole = /^["“«「『]([^"“”«»「」『』]+)["”»」』]$/.exec(flat);
	const words = whole ? whole[1]!.trim() : flat;
	const quoted = Boolean(whole) || !/^["“«「『]/.test(flat);
	let out = "";
	for (const w of words.split(" ")) {
		const next = out ? `${out} ${w}` : w;
		if (next.length > NOTE_QUOTE_CHARS) break;
		out = next;
	}
	// One long word (a link): cut it.
	if (!out) out = words.slice(0, NOTE_QUOTE_CHARS);
	const cut = out.length < words.length ? "…" : "";
	return quoted ? `“${out}${cut}”` : `${out}${cut}`;
}

export function createCommands(deps: CommandDeps): Commands {
	const { db } = deps;
	const clock = deps.clock ?? systemClock;
	const ctx = { db, clock, origin: "app" as const };
	// Only a picture is ever written to the folder, and only with a data folder (see run).
	const clipsCtx: ClipsCtx = { db, dataDir: deps.dataDir ?? "", clock };
	let last: UndoRecord | null = null;

	// --- helpers -------------------------------------------------------------------------

	/** Turns the entry and note functions' expected refusals into words; anything else is a bug and is rethrown. */
	function refusal(e: unknown): string {
		if (e instanceof entries.EntryError || e instanceof ClipError) return e.message;
		if (e instanceof ZodError) return e.issues.map((i) => i.message).join("; ");
		throw e;
	}

	/** Runs fn in a transaction that is always rolled back: what a change would do, without doing it. */
	function dryRun<T>(fn: () => T): T {
		let out: T | undefined;
		try {
			db.transaction(() => {
				out = fn();
				throw ROLLBACK;
			})();
		} catch (e) {
			if (e !== ROLLBACK) throw e;
		}
		return out as T;
	}

	function applySteps(entryId: string, steps: Step[]) {
		for (const s of steps) {
			if (s.type === "reread") entries.startReread(ctx, entryId);
			else entries.updateEntry(ctx, entryId, s.patch);
		}
	}

	const lastEventRow = () => (db.query("SELECT COALESCE(MAX(rowid), 0) AS n FROM events").get() as { n: number }).n;
	const eventsSince = (entryId: string, mark: number) =>
		(db.query("SELECT id FROM events WHERE entry_id = ? AND rowid > ? ORDER BY rowid").all(entryId, mark) as { id: string }[]).map((r) => r.id);

	function library(): Item[] {
		return (db.query(LIB_SELECT).all() as LibRow[]).map(toItem);
	}

	/** Your abbreviation for this text, expanded ("TBATE" → "The Beginning After the End"), if it is one. */
	function aliasFor(typed: string): string | null {
		const key = titleWords(typed).join(" ");
		for (const [short, full] of Object.entries(getSetting(db, "aliases"))) if (titleWords(short).join(" ") === key) return full;
		return null;
	}

	const nameScore = (names: string[], typed: string, alias: string | null) =>
		Math.max(0, ...names.map((n) => Math.max(titleScore(typed, n), alias ? Math.min(95, titleScore(alias, n)) : 0)));

	/**
	 * Library matches for a title, best first: how well it matches (a better match always wins), then
	 * in-progress and recently touched works. planFull may reorder works that match equally well.
	 */
	function matches(items: Item[], typed: string): Scored[] {
		const alias = aliasFor(typed);
		const now = clock().getTime();
		const boost = (r: LibRow) => {
			const age = now - Date.parse(r.updated_at);
			return (ACTIVE.has(r.status) ? 4 : 0) + (age < 7 * DAY ? 3 : age < 30 * DAY ? 1 : 0);
		};
		return items
			.map((item) => ({ item, score: nameScore(item.names, typed, alias) }))
			.filter((m) => m.score > 0)
			.sort((a, b) => b.score - a.score || boost(b.item.row) - boost(a.item.row) || b.item.row.updated_at.localeCompare(a.item.row.updated_at));
	}

	// --- effects on an entry already in the library -------------------------------------------

	/** What +1 counts in: the same order bumpProgress uses. */
	const unitOf = (row: LibRow, kinds: KindRegistry): Unit => row.progress_unit ?? row.work_unit ?? kinds.info(row.kind).unit;

	/** At (or past) the known end already: the last chapter, the last episode of the last season. */
	function atEnd(row: LibRow): boolean {
		const v = row.progress_value;
		if (v === null) return false;
		const seasons = seasonsOf(row);
		if (seasons?.length && row.progress_season !== null) return row.progress_season >= seasons.length && v >= seasons[seasons.length - 1]!;
		return row.total_units !== null && v >= row.total_units;
	}

	/**
	 * The next unit: how it's typed ("250", or "s3e1" in a new season) for Tab's suggestion, and how
	 * it reads ("Ch. 250"). Null when there's no next unit.
	 */
	function nextUnit(row: LibRow, kinds: KindRegistry): CommandPlan["next"] {
		if (unitOf(row, kinds) === "none" || row.progress_text || atEnd(row)) return null;
		const n = nextProgress({ season: row.progress_season, value: row.progress_value }, { kind: row.kind, totalUnits: row.total_units, seasonEpisodes: seasonsOf(row) }, 1);
		const text = n.season !== null && n.season !== (row.progress_season ?? 1) ? `s${n.season}e${n.value}` : String(n.value);
		const label = entries.formatProgress({ season: n.season, value: n.value, unit: row.progress_unit, text: null }, kinds.info(row.kind).unit) ?? text;
		return { text, label };
	}

	const count = (n: number, unit: Unit) => `${n.toLocaleString("en-US")} ${n === 1 ? unit : UNIT_PLURAL[unit]}`;

	function logSteps(args: CommandArgs, row: LibRow, kinds: KindRegistry, title: string): Step[] | string {
		const unit = unitOf(row, kinds);
		const work = { kind: row.kind, totalUnits: row.total_units, seasonEpisodes: seasonsOf(row) };
		const resume: EntryPatch = RESUMES.has(row.status) ? { status: "in_progress" } : {};
		const pos = args.position;

		if (!pos) {
			// The next unit, exactly as +1 does. Nothing to count, a note for progress, or already at the
			// end: then it means you finished it, as Home's banner offers.
			if (unit === "none" || row.progress_text || atEnd(row)) {
				return row.status === "completed" ? `${title} is already Completed.` : [{ type: "patch", patch: { status: "completed" } }];
			}
			const n = nextProgress({ season: row.progress_season, value: row.progress_value }, work, 1);
			return [{ type: "patch", patch: { ...resume, progress: { season: n.season, value: n.value, text: null } } }];
		}

		let season: number | null;
		let value: number;
		let typedUnit: Unit | undefined;
		if (pos.type === "more") {
			if (unit === "none") return `${title} doesn't count progress.`;
			if (pos.count % 1 && !HALF_STEP_UNITS.has(unit)) return "Half steps only work for chapters and volumes.";
			let p = { season: row.progress_season, value: row.progress_value };
			for (let i = 0; i < Math.floor(pos.count); i++) p = nextProgress(p, work, 1);
			if (pos.count % 1) p = nextProgress(p, work, 0.5);
			season = p.season;
			value = p.value!;
		} else {
			const u = pos.unit ?? unit;
			if (u === "none") return `${title} doesn't count progress. Try finish, or a unit like p 50.`;
			if (pos.value % 1 && !HALF_STEP_UNITS.has(u)) return "Half steps only work for chapters and volumes.";
			// A bare number stays in the season you're in (a show you haven't started begins at season 1).
			season = u === "episode" ? (pos.season ?? row.progress_season ?? (work.seasonEpisodes?.length ? 1 : null)) : null;
			value = pos.value;
			if (pos.unit && pos.unit !== unit) typedUnit = pos.unit;
		}

		// Past the known end? Only in the work's own unit: a manga counted in chapters has no volume total.
		const own = row.work_unit ?? kinds.info(row.kind).unit;
		if ((typedUnit ?? unit) === own) {
			const seasons = work.seasonEpisodes;
			if (seasons?.length && season !== null) {
				if (season > seasons.length) return `${title} has ${seasons.length} season${seasons.length === 1 ? "" : "s"}.`;
				const inSeason = seasons[season - 1]!;
				if (value > inSeason) return `Season ${season} of ${title} has ${count(inSeason, "episode")}.`;
			} else if (row.total_units && value > row.total_units) {
				return `${title} has ${count(row.total_units, own)}.`;
			}
		}
		if (season === row.progress_season && value === row.progress_value && !typedUnit && !row.progress_text) {
			return `${title} is already at ${entries.formatProgress({ season, value, unit: row.progress_unit, text: null }, kinds.info(row.kind).unit)}.`;
		}
		return [{ type: "patch", patch: { ...resume, progress: { season, value, text: null, ...(typedUnit ? { unit: typedUnit } : {}) } } }];
	}

	/** The steps for a command on an entry you have, or why it can't run. `title` is how lines name it. */
	function entrySteps(action: CommandAction, args: CommandArgs, row: LibRow, kinds: KindRegistry, title = row.title): Step[] | string {
		const patch = (p: EntryPatch): Step[] => [{ type: "patch", patch: p }];
		switch (action) {
			case "log":
				return logSteps(args, row, kinds, title);
			case "finish": {
				const p: EntryPatch = {};
				if (row.status !== "completed") p.status = "completed";
				if (args.rating !== undefined) p.rating = args.rating;
				if (args.date) p.finishedOn = args.date;
				return Object.keys(p).length ? patch(p) : `${title} is already Completed.`;
			}
			case "start": {
				const dated: EntryPatch = args.date ? { startedOn: args.date } : {};
				// Starting something you finished is another pass: the work page's Start Reread.
				if (row.status === "completed") return [{ type: "reread" }, ...(args.date ? patch(dated) : [])];
				if (row.status !== "in_progress") return patch({ status: "in_progress", ...dated });
				return args.date ? patch(dated) : `${title} is already In Progress.`;
			}
			case "rate":
				return row.rating === args.rating ? `${title} is already rated ${stars(row.rating!)}.` : patch({ rating: args.rating });
			case "love":
				return row.loved ? `${title} already has a ♥.` : patch({ loved: true });
			case "unlove":
				return row.loved ? patch({ loved: false }) : `${title} has no ♥ to take away.`;
			default: {
				const status = ACTION_STATUS[action]!;
				return row.status === status ? `${title} is already ${STATUS_NAME[status]}.` : patch({ status });
			}
		}
	}

	// --- effects for a hit from the sources ----------------------------------------------------

	/** The entry a hit is added with (status and rating, as addFromHit takes them) and what follows. */
	function addFor(action: CommandAction, args: CommandArgs, hit: CommandHit, kinds: KindRegistry): Omit<Extract<Effect, { type: "add" }>, "type" | "hit"> | string {
		const status = ACTION_STATUS[action];
		if (action === "finish") return { status: "completed", rating: args.rating ?? null, patch: args.date ? { finishedOn: args.date } : {} };
		if (action === "start") return { status: "in_progress", rating: null, patch: args.date ? { startedOn: args.date } : {} };
		if (action !== "log") return { status: status!, rating: null, patch: {} };

		const unit = kinds.info(hit.kind).unit;
		const pos = args.position;
		const work = { kind: hit.kind, totalUnits: null, seasonEpisodes: null };
		if (!pos && unit === "none") return { status: "completed", rating: null, patch: {} };
		if (!pos || pos.type === "more") {
			if (unit === "none") return `${hit.title} doesn't count progress.`;
			const n = pos?.count ?? 1;
			if (n % 1 && !HALF_STEP_UNITS.has(unit)) return "Half steps only work for chapters and volumes.";
			let p: { season: number | null; value: number | null } = { season: null, value: null };
			for (let i = 0; i < Math.floor(n); i++) p = nextProgress(p, work, 1);
			if (n % 1) p = nextProgress(p, work, 0.5);
			return { status: "in_progress", rating: null, patch: { progress: { season: p.season, value: p.value, text: null } } };
		}
		const u = pos.unit ?? unit;
		if (u === "none") return `${hit.title} doesn't count progress. Try finish, or a unit like p 50.`;
		if (pos.value % 1 && !HALF_STEP_UNITS.has(u)) return "Half steps only work for chapters and volumes.";
		const progress = { season: u === "episode" ? pos.season : null, value: pos.value, text: null, ...(pos.unit && pos.unit !== unit ? { unit: pos.unit } : {}) };
		return { status: "in_progress", rating: null, patch: { progress } };
	}

	// --- describing a change -------------------------------------------------------------------

	/** One change as the line writes it: "In Progress → Completed", "finished Mar 2019". */
	const changeText = (c: CommandChange) => [c.text, c.from !== undefined ? `${c.from} → ${c.to}` : c.to].filter(Boolean).join(" ");

	/**
	 * A change, from the entry before and after: the line ("Dune · In Progress → Completed · ★★★★½ ·
	 * finished 2019", or "Add Blood Meridian to Backlog" for a new entry, "Added …" once done) and the
	 * same words in parts for the effect line.
	 */
	function describe(name: Name, kind: Kind, before: entries.EntryRow | null, after: entries.EntryRow, opts: { done: boolean; reread: boolean }) {
		const kinds = getKinds(db);
		const info = kinds.info(kind);
		const today = todayLocal(clock);
		const label = (r: entries.EntryRow) =>
			entries.formatProgress({ season: r.progress_season, value: r.progress_value, unit: r.progress_unit, text: r.progress_text }, info.unit);
		const rated = (r: entries.EntryRow) => (r.rating === null ? "no rating" : `${r.rating_provisional ? "~" : ""}${stars(r.rating)}`);
		const day = (d: string) => (d === today ? "today" : d === dayBefore(today) ? "yesterday" : formatDate(d));
		const changes: CommandChange[] = [];
		const dates = (b: entries.EntryRow | null) => {
			if (after.started_on && after.started_on !== b?.started_on) changes.push({ text: "started", to: day(after.started_on) });
			if (after.finished_on && after.finished_on !== b?.finished_on) changes.push({ text: "finished", to: day(after.finished_on) });
		};
		const effect = (): CommandEffect => ({ title: name.title, kind: name.kind, changes, danger: false });

		if (!before) {
			changes.push({ text: opts.done ? "Added to" : "Add to", to: STATUS_NAME[after.status] });
			const at = label(after);
			if (at) changes.push({ to: at });
			if (after.rating !== null) changes.push({ to: rated(after) });
			dates(null);
			const line = [`${opts.done ? "Added" : "Add"} ${named(name)} to ${STATUS_NAME[after.status]}`, ...changes.slice(1).map(changeText)].join(" · ");
			return { line, effect: effect() };
		}

		if (before.status !== after.status) changes.push({ from: STATUS_NAME[before.status], to: STATUS_NAME[after.status] });
		if (opts.reread) changes.push({ to: info.again });
		const was = label(before);
		const now = label(after);
		if (was !== now && !opts.reread) changes.push(was && now ? { from: was, to: now } : { to: now ?? "progress cleared" });
		if (before.rating !== after.rating || before.rating_provisional !== after.rating_provisional) {
			changes.push(before.rating === null ? { to: rated(after) } : { from: rated(before), to: rated(after) });
		}
		if (before.loved !== after.loved) changes.push({ to: after.loved ? "♥ Loved" : "♥ Removed" });
		dates(before);
		return { line: [named(name), ...changes.map(changeText)].join(" · "), effect: effect() };
	}

	/**
	 * What goes with an entry taken out of the library, in the line's words: "its rating, entry notes
	 * and history go too". The entry's own Notes and "what it changed" go with it; notes in the
	 * Commonplace don't (they stay attached to the work), so when it has some the line says they stay.
	 */
	function goesWith(row: entries.EntryRow): string {
		const things = [
			row.progress_value !== null || row.progress_text ? "progress" : null,
			row.rating !== null ? "rating" : null,
			row.loved ? "♥" : null,
			row.note || row.why ? "entry notes" : null,
			"history",
		].filter((t): t is string => t !== null);
		const list = things.length > 1 ? `${things.slice(0, -1).join(", ")} and ${things[things.length - 1]}` : things[0];
		const kept = (db.query("SELECT COUNT(*) AS n FROM clip_works WHERE work_id = ?").get(row.work_id) as { n: number }).n;
		const stays = kept ? `; ${kept === 1 ? "its note in the Commonplace stays" : `its ${kept} notes in the Commonplace stay`}` : "";
		return `its ${list} ${things.length > 1 ? "go" : "goes"} too${stays}`;
	}

	/**
	 * A note's line: its first words, then "with a picture", then each work as it will be stamped ("on
	 * Berserk at Ch. 372", the position in the accent), from the note as createClip stored it.
	 */
	function describeNote(effect: Extract<Effect, { type: "note" }>, works: ClipWork[]) {
		const kinds = getKinds(db);
		const quote = noteQuote(effect.body);
		const changes: CommandChange[] = [];
		if (effect.picture && quote !== "A picture") changes.push({ text: "with a picture" });
		const key = (w: ClipWork) => titleWords(w.title).join(" ");
		for (const w of works) {
			// Two attached works with one title (a manga and its novel): each is named with its kind.
			const name = works.some((o) => o !== w && key(o) === key(w)) ? `${w.title} (${kinds.info(w.kind).label})` : w.title;
			changes.push(w.positionText ? { text: `on ${name} at`, to: w.positionText } : { text: `on ${name}` });
		}
		return { line: [quote, ...changes.map(changeText)].join(" · "), effect: { title: quote, kind: null, changes, danger: false } satisfies CommandEffect };
	}

	/** The line for an effect (and its parts), from a dry run of the real thing, or why it would be refused. */
	function preview(effect: Effect): { line: string; effect: CommandEffect } | { problem: string } {
		try {
			if (effect.type === "collect") {
				const change = effect.queue ? "Add to queue" : "Save for later";
				const text = effect.reason ? change + " · " + effect.reason : change;
				return { line: named(effect.name) + " · " + text, effect: { ...effect.name, changes: [{ text }], danger: false } };
			}
			if (effect.type === "open") {
				return { line: `Open ${named(effect.name)}`, effect: { ...effect.name, changes: [{ text: "Open its page" }], danger: false } };
			}
			if (effect.type === "note") {
				// The same createClip ↩ makes, rolled back. A plan never carries the picture's bytes, so a
				// note that is only a picture is tried with a stand-in word; nothing is written to clips/.
				return dryRun(() => {
					const body = effect.body.trim() ? effect.body : effect.picture ? "·" : "";
					const id = createClip(clipsCtx, { body, image: null, workIds: effect.workIds });
					return describeNote(effect, getClip(db, id)?.works ?? []);
				});
			}
			if (effect.type === "remove") {
				const why = goesWith(entries.getEntryRow(db, effect.entryId)!);
				return {
					line: `Remove ${named(effect.name)} from your library: ${why}`,
					effect: { ...effect.name, changes: [{ text: `Remove from your library: ${why}` }], danger: true },
				};
			}
			if (effect.type === "entry") {
				return dryRun(() => {
					const before = entries.getEntryRow(db, effect.entryId)!;
					const mark = lastEventRow();
					applySteps(effect.entryId, effect.steps);
					const after = entries.getEntryRow(db, effect.entryId)!;
					if (!eventsSince(effect.entryId, mark).length) return { problem: `Nothing would change: ${named(effect.name)} is already like that.` };
					return describe(effect.name, effect.kind, before, after, { done: false, reread: effect.steps.some((s) => s.type === "reread") });
				});
			}
			// A hit isn't stored yet: try the same entry calls on a stand-in work, then roll it all back.
			return dryRun(() => {
				const workId = insertManualWork(db, { title: effect.hit.title, kind: effect.hit.kind }, clock);
				const id = entries.insertEntry(ctx, workId, { status: effect.status, rating: effect.rating });
				if (Object.keys(effect.patch).length) entries.updateEntry(ctx, id, effect.patch);
				return describe({ title: effect.hit.title, kind: null }, effect.hit.kind, null, entries.getEntryRow(db, id)!, { done: false, reread: false });
			});
		} catch (e) {
			return { problem: refusal(e) };
		}
	}

	// --- planning ------------------------------------------------------------------------------

	function libRowForWork(workId: string): LibRow | null {
		return db.query(`${LIB_SELECT} WHERE e.work_id = ?`).get(workId) as LibRow | null;
	}

	/** How many rows the tie-break weighs: each costs a dry run, and only the first few are seen. */
	const WEIGH = 12;

	/**
	 * Among works that match the title equally well (one title as a web novel and as a manga, say),
	 * the one the command can run on comes first. For a position ("250", "vol 10"), then the one that
	 * counts in that unit and sits closest below it (Ch. 249 for 250 beats Vol. 9 or nothing yet).
	 * What's still tied keeps the usual order (in progress, recently touched). A better title match is
	 * never overtaken: this only reorders works within one match tier.
	 */
	function preferRunnable(ranked: Scored[], action: CommandAction, args: CommandArgs, kinds: KindRegistry): Item[] {
		// Arguments that can't be used are wrong for every work alike, and open and delete always run.
		if (action === "save" || action === "queue" || args.problem || action === "open" || action === "delete") return ranked.map((m) => m.item);
		const pos = args.position?.type === "at" ? args.position : null;
		const fit = (row: LibRow) => {
			const steps = entrySteps(action, args, row, kinds);
			const runs = typeof steps !== "string" && "line" in preview({ type: "entry", entryId: row.id, name: { title: row.title, kind: null }, kind: row.kind, steps });
			const unit = unitOf(row, kinds);
			// How far below the typed position it is now, counted in the same unit and season; far off otherwise.
			let gap = Infinity;
			if (pos && (pos.unit ?? unit) === unit && (pos.season === null || row.progress_season === null || pos.season === row.progress_season)) {
				const d = pos.value - (row.progress_value ?? 0);
				gap = d >= 0 ? d : 1e9 - d;
			}
			return { runs, unitMatch: !pos?.unit || pos.unit === unit, gap };
		};
		const head = ranked.slice(0, WEIGH);
		const weighed = head.map((m, i) => ({ m, i, f: head.some((o, j) => j !== i && o.score === m.score) ? fit(m.item.row) : null }));
		weighed.sort((a, b) => {
			if (a.m.score !== b.m.score) return b.m.score - a.m.score;
			if (!a.f || !b.f) return a.i - b.i;
			if (a.f.runs !== b.f.runs) return a.f.runs ? -1 : 1;
			if (a.f.runs && pos && a.f.unitMatch !== b.f.unitMatch) return a.f.unitMatch ? -1 : 1;
			if (a.f.runs && pos && a.f.gap !== b.f.gap) return a.f.gap < b.f.gap ? -1 : 1;
			return a.i - b.i;
		});
		return [...weighed.map((w) => w.m.item), ...ranked.slice(WEIGH).map((m) => m.item)];
	}

	/**
	 * Tab's completion: the title while it's being typed, then the suggested next unit. A settled title
	 * (`pinned`, the bar's title chip) is never completed again.
	 */
	function ghostFor(text: string, cmd: CommandWords, titleWordCount: number, title: string | null, next: string | null, pinned: boolean): CommandPlan["ghost"] {
		const words = cmd.words;
		const typingTitle = !pinned && (!words.length || (titleWordCount === words.length && !cmd.trailingSpace));
		if (typingTitle && title) {
			const start = words[0]?.at ?? text.length;
			const typed = text.slice(start);
			if (typed.toLowerCase() !== title.toLowerCase()) {
				const accept = `${text.slice(0, start)}${title} `;
				const hint = title.toLowerCase().startsWith(typed.toLowerCase()) ? title.slice(typed.length) : `${typed ? " — " : ""}${title}`;
				return { accept, hint };
			}
		}
		if (titleWordCount === words.length && next && words.length) {
			const space = cmd.trailingSpace ? "" : " ";
			return { accept: `${text}${space}${next}`, hint: `${space}${next}` };
		}
		// today and yesterday complete too: "ye" → "yesterday".
		const lastWord = words[words.length - 1]?.text.toLowerCase() ?? "";
		if ((cmd.action === "finish" || cmd.action === "start") && !cmd.trailingSpace && lastWord.length >= 2 && titleWordCount < words.length) {
			const day = ["today", "yesterday"].find((d) => d.startsWith(lastWord) && d !== lastWord);
			if (day) return { accept: `${text}${day.slice(lastWord.length)} `, hint: day.slice(lastWord.length) };
		}
		return null;
	}

	/**
	 * A note: no title and no arguments, only its words, its works and maybe a picture. With an @ being
	 * typed (`mention`), the candidates are the library titles it could mean, the attached ones left
	 * out. Nothing to keep yet: the line says what to type instead.
	 */
	function planNote(base: CommandPlan, note: CommandNote): { plan: CommandPlan; effect: Effect | null } {
		const plan: CommandPlan = { ...base, action: "note" };
		const workIds = [...new Set(note.workIds)];
		if (note.mention?.trim()) {
			const attached = new Set(workIds);
			const ctxCards = cardContext(db);
			const found = matches(library().filter((i) => !attached.has(i.row.work_id)), note.mention);
			// An @ is typed a letter at a time: one-typo matches only when nothing names it better.
			const typoOnly = (found[0]?.score ?? 0) <= TYPO_SCORE;
			plan.candidates = found
				.filter((m) => typoOnly || m.score > TYPO_SCORE)
				.slice(0, 6)
				.map((m) => toCard(m.item.row, ctxCards));
		}
		if (!note.body.trim() && !note.picture) return { plan: { ...plan, problem: ASK.note }, effect: null };
		const effect: Effect = { type: "note", body: note.body, workIds, picture: note.picture };
		const p = preview(effect);
		if (!("line" in p)) return { plan: { ...plan, problem: p.problem }, effect: null };
		return { plan: { ...plan, preview: p.line, effect: p.effect }, effect };
	}

	function planFull(raw: CommandRequest): { plan: CommandPlan; effect: Effect | null } {
		const req = RequestZ.parse(raw);
		const text = req.text;
		// A note never goes through the title and argument reading below: everything typed is its words.
		const typedNote = req.note ? null : readNote(text);
		const note: CommandNote | null = req.note ?? (typedNote ? { body: typedNote.body, workIds: [], picture: false } : null);
		const cmd = note ? null : readCommand(text, getSetting(db, "palette_prefixes"));
		const empty: CommandPlan = {
			text,
			action: note ? "note" : (cmd?.action ?? "open"),
			candidates: [],
			search: null,
			target: null,
			preview: null,
			effect: null,
			titleEnd: null,
			next: null,
			problem: null,
			ghost: null,
		};
		if (note) return planNote(empty, note);
		if (!cmd) return { plan: { ...empty, problem: "Start with what you did: read, watched, finish, add…" }, effect: null };

		const kinds = cmd.kind ? [cmd.kind] : req.kinds;
		const registry = getKinds(db);
		const ctxCards = cardContext(db);
		const cards = (items: Item[]) => items.slice(0, 6).map((i) => toCard(i.row, ctxCards));
		const all = library();
		const lib = kinds ? all.filter((i) => kinds.includes(i.row.kind)) : all;
		const pick = req.pick ?? null;
		// A picked entry is found in the whole library: a title that starts like a prefix ("B: The
		// Beginning") mustn't hide the very entry that was picked.
		const pickedEntry = pick && "entryId" in pick ? (all.find((i) => i.row.id === pick.entryId) ?? null) : null;
		const plan: CommandPlan = { ...empty, action: cmd.action };
		// Split the private sentence before constructing a source search. A pinned title
		// can itself contain "because".
		const collecting = cmd.action === "save" || cmd.action === "queue";
		const split = collecting ? cmd.words.findIndex((w, i) => i > 0 && w.at >= (req.titleEnd ?? 0) && w.text.toLowerCase() === "because") : -1;
		const reason = split < 0 ? "" : text.slice(cmd.words[split]!.at + 7).trim();
		if (split >= 0) cmd.words = cmd.words.slice(0, split);
		const words = cmd.words.map((w) => w.text);
		// Two entries with one title (a web novel and its manga): the line names the kind as well.
		const sharing = new Map<string, number>();
		for (const i of all) {
			const key = titleWords(i.row.title).join(" ");
			sharing.set(key, (sharing.get(key) ?? 0) + 1);
		}
		const nameOf = (row: LibRow): Name => ({
			title: row.title,
			kind: (sharing.get(titleWords(row.title).join(" ")) ?? 0) > 1 ? registry.info(row.kind).label : null,
		});
		// The title chip: how many of the words are the title, decided by the bar.
		const pinned = req.titleEnd == null ? null : cmd.words.filter((w) => w.at < req.titleEnd!).length;

		// Nothing typed after the action word yet: offer what you're in the middle of (the backlog, to
		// start something), say what to type, and let Tab fill in the top one.
		if (!words.length || pinned === 0) {
			const want: Status[] = collecting || cmd.action === "start" ? ["backlog"] : ["in_progress", "caught_up"];
			const offered =
				cmd.action === "add" ? [] : lib.filter((i) => want.includes(i.row.status)).sort((a, b) => b.row.updated_at.localeCompare(a.row.updated_at));
			const top = pickedEntry ?? offered[0];
			return {
				plan: { ...plan, candidates: cards(offered), problem: ASK[cmd.action], ghost: ghostFor(text, cmd, 0, top?.row.title ?? null, null, false) },
				effect: null,
			};
		}

		const today = todayLocal(clock);
		const titleOf = (r: Reading) => words.slice(0, r.words).join(" ");
		// Every way to split the words into a title and arguments, the longest title first; or, with
		// the title settled, that one split, whatever the rest looks like (why it isn't arguments).
		const readings: Reading[] = [];
		if (pinned !== null) {
			const rest = words.slice(pinned);
			readings.push({ words: pinned, args: parseArgs(cmd.action, rest, today) ?? { problem: notArguments(cmd.action, cmd.word, rest) } });
		} else {
			for (let n = words.length; n >= 1; n--) {
				const args = parseArgs(cmd.action, words.slice(n), today);
				if (args) readings.push({ words: n, args });
			}
		}
		// The library's reading: the longest title that names something you have.
		let reading: Reading | null = null;
		let found: Scored[] = [];
		for (const r of readings) {
			found = matches(lib, titleOf(r));
			if (found.length) {
				reading = r;
				break;
			}
		}
		// The arguments are still being typed ("finish dune 4.", "read tbate ch"): keep the title you
		// have rather than searching the sources for "dune 4.". Only for actions that take arguments,
		// so "add dune messiah" still looks for Dune Messiah.
		let unfinished: string | null = null;
		if (!reading && pinned === null && ARGS_LIKE[cmd.action]) {
			for (let n = words.length - 1; n >= 1 && !reading; n--) {
				if (!words.slice(n).every((w) => argumentStart(cmd.action, w))) break;
				found = matches(lib, words.slice(0, n).join(" "));
				if (found.length) {
					reading = { words: n, args: {} };
					unfinished = `“${words.slice(n).join(" ")}” isn't ${ARGS_LIKE[cmd.action]} yet.`;
				}
			}
		}
		// The sources' reading: the shortest title whose arguments all make sense ("blade runner 2049" + 4.5).
		const sourceReading = [...readings].reverse().find((r) => !r.args.problem) ?? readings[0]!;
		// Equally good matches: the one this command can run on first (the rows keep the rest for ↑ ↓).
		const best = reading ? preferRunnable(found, cmd.action, reading.args, registry) : [];
		plan.candidates = cards(best);

		let effect: Effect | null = null;
		let used: Reading | null = reading;
		let targetTitle: string | null = null; // as Tab writes it
		let problem: string | null = null;

		// Which entry or hit: the row you picked, else the best match.
		// The source is checked where it counts: addFromHit only knows its own sources.
		const hitPick = pick && "hit" in pick ? (pick.hit as CommandHit) : null;
		// A hit that's already in your library is that entry.
		const hitWork = hitPick ? findWorkBySource(db, hitPick.source, hitPick.sourceId) : null;
		const hitRow = hitWork ? libRowForWork(hitWork) : null;
		const item = pickedEntry ?? (hitRow ? toItem(hitRow) : null) ?? (reading && !hitPick ? (best[0] ?? null) : null);

		if (!reading && !ADDING_ACTIONS.has(cmd.action) && !item) {
			plan.problem = `Nothing in your library matches “${titleOf(sourceReading)}”.`;
			return { plan, effect: null };
		}
		if (!reading && ADDING_ACTIONS.has(cmd.action)) plan.search = { query: titleOf(sourceReading), kinds };

		if (item) {
			// A row you picked keeps the longest reading whose title names it.
			if (pickedEntry || hitRow) used = readings.find((r) => nameScore(item.names, titleOf(r), aliasFor(titleOf(r))) > 0) ?? reading ?? sourceReading;
			const row = item.row;
			const name = nameOf(row);
			targetTitle = row.title;
			plan.target = { entryId: row.id, workId: row.work_id };
			if (cmd.action === "log") plan.next = nextUnit(row, registry);
			const args = used!.args;
			const steps =
				args.problem ??
				(unfinished && used === reading
					? unfinished
					: collecting || cmd.action === "open" || cmd.action === "delete"
						? []
						: entrySteps(cmd.action, args, row, registry, named(name)));
			if (typeof steps === "string") problem = steps;
			else if (collecting) {
				if (row.status !== "backlog") problem = "Already in your library · " + STATUS_NAME[row.status];
				else if (reason && row.reason_id) problem = "Already has a reason. Edit it in Backlog.";
				else if (!reason && (cmd.action === "save" || row.queue_rank != null))
					problem = cmd.action === "queue" ? "Already queued." : "Already saved. Add a reason with “because”.";
				else effect = { type: "collect", name, target: { workId: row.work_id }, queue: cmd.action === "queue" && row.queue_rank == null, reason };
			} else if (cmd.action === "open") effect = { type: "open", workId: row.work_id, name };
			else if (cmd.action === "delete") effect = { type: "remove", entryId: row.id, name };
			else effect = { type: "entry", entryId: row.id, name, kind: row.kind, steps };
		} else if (hitPick) {
			used = readings.find((r) => nameScore([hitPick.title, ...(hitPick.altTitles ?? [])], titleOf(r), null) > 0) ?? sourceReading;
			targetTitle = hitPick.title;
			plan.target = { hit: { source: hitPick.source, sourceId: hitPick.sourceId, kind: hitPick.kind } };
			// Only the adding actions take something from the sources; the rest need it in your library.
			const add = !ADDING_ACTIONS.has(cmd.action)
				? `${hitPick.title} isn't in your library.`
				: (used.args.problem ?? addFor(cmd.action, used.args, hitPick, registry));
			if (typeof add === "string") problem = add;
			else if (collecting)
				effect = { type: "collect", name: { title: hitPick.title, kind: null }, target: { hit: hitPick }, queue: cmd.action === "queue", reason };
			else effect = { type: "add", hit: hitPick, ...add };
		} else {
			problem = `Nothing in your library matches “${titleOf(sourceReading)}”.`;
		}

		if (collecting && split >= 0 && !reason) {
			effect = null;
			problem = "Finish the reason after “because”.";
		}
		if (effect) {
			const p = preview(effect);
			if ("line" in p) {
				plan.preview = p.line;
				plan.effect = p.effect;
			} else {
				problem = p.problem;
				effect = null;
			}
		}
		plan.problem = problem;
		if (used) plan.titleEnd = cmd.words[used.words - 1]!.at + words[used.words - 1]!.length;
		const next = used && !used.args.position && !problem ? (plan.next?.text ?? null) : null;
		plan.ghost = split >= 0 ? null : ghostFor(text, cmd, used?.words ?? words.length, targetTitle, next, pinned !== null);
		return { plan, effect: problem ? null : effect };
	}

	// --- undoing a delete ---------------------------------------------------------------------------

	/** Puts a stored row back as it was: every column, and its rowid while nothing else has taken it. */
	function putBack(table: "entries" | "events", row: StoredRow) {
		const { _rowid, ...cols } = row;
		const names = Object.keys(cols);
		const free = !db.query(`SELECT 1 FROM ${table} WHERE rowid = ?`).get(_rowid);
		const all = free ? ["rowid", ...names] : names;
		const values = (free ? [_rowid, ...names.map((n) => cols[n])] : names.map((n) => cols[n])) as (string | number | null)[];
		db.query(`INSERT INTO ${table} (${all.map((n) => `"${n}"`).join(", ")}) VALUES (${all.map(() => "?").join(", ")})`).run(...values);
	}

	/** Undoes a delete: the entry, every event and the import links come back exactly as they were. */
	function restore(u: Extract<UndoRecord, { type: "removed" }>): Result {
		const workId = u.entry.work_id as string;
		if (!db.query("SELECT 1 FROM works WHERE id = ?").get(workId)) {
			last = null;
			return { ok: false, error: `${u.title} is no longer stored, so it can't come back.` };
		}
		// Added again since (from Browse, say): that entry stays rather than be replaced by the old one.
		if (db.query("SELECT 1 FROM entries WHERE work_id = ?").get(workId)) return { ok: false, error: `${u.title} is in your library again, so it stays as it is.` };
		transaction(db, () => {
			putBack("entries", u.entry);
			for (const ev of u.events) putBack("events", ev);
			const link = db.query("UPDATE import_items SET entry_id = ? WHERE id = ? AND entry_id IS NULL");
			for (const id of u.importItems) link.run(u.entryId, id);
		});
		last = null;
		return { ok: true };
	}

	// --- the service ---------------------------------------------------------------------------

	return {
		plan: (p) => planFull(p).plan,

		async run(p) {
			const { expect, image } = RunZ.parse({ expect: p.expect, image: p.image });
			const { plan, effect } = planFull(p);
			if (!effect || plan.problem || plan.preview === null) return { ok: false, error: plan.problem ?? "That can't run yet." };
			// The library changed between the preview and ↩: show the new line rather than do something else.
			if (plan.preview !== expect) return { ok: false, error: "That changed just now. Check the line and press ↩ again." };

			if (effect.type === "collect") {
				let workId: string;
				const added = "hit" in effect.target;
				if ("hit" in effect.target) {
					const { source, sourceId, kind } = effect.target.hit;
					const saved = await deps.addFromHit({ source, sourceId, kind, status: "backlog" });
					if (!saved.ok) return saved;
					workId = saved.workId;
				} else workId = effect.target.workId;
				const row = libRowForWork(workId);
				if (!row || row.status !== "backlog" || (effect.reason && row.reason_id)) return { ok: false, error: "That title changed. Choose it again." };
				try {
					const recorded = transaction(db, () => {
						if (effect.queue) {
							const r = changeIntent(clipsCtx, { action: "queue", workId, rank: "last" });
							if (!r.ok) throw new Error(r.error);
						}
						let noteId: string | undefined;
						if (effect.reason) {
							const r = changeIntent(clipsCtx, { action: "reason", workId, body: effect.reason });
							if (!r.ok) throw new Error(r.error);
							noteId = r.noteId;
						}
						return { noteId, noteAt: noteId ? getClipRow(db, noteId)?.updated_at : undefined, after: libRowForWork(workId)!.queue_rank ?? null };
					});
					last = { type: "collect", token: ulid(), entryId: row.id, added, path: row.queue_path ?? null, before: row.queue_rank ?? null, updatedAt: row.updated_at, ...recorded };
					return { ok: true, message: plan.preview, undo: last.token, open: null };
				} catch (e) {
					return { ok: false, error: (added ? "Saved to Backlog. " : "") + refusal(e) };
				}
			}

			if (effect.type === "open") return { ok: true, message: plan.preview, undo: null, open: effect.workId };

			if (effect.type === "note") {
				if (effect.picture && !image) return { ok: false, error: "The picture didn't come with the note. Paste it again." };
				if (effect.picture && !deps.dataDir) return { ok: false, error: "This library has no folder to keep pictures in." };
				let clipId: string;
				try {
					clipId = createClip(clipsCtx, { body: effect.body, image: effect.picture ? image : null, workIds: effect.workIds });
				} catch (e) {
					return { ok: false, error: refusal(e) };
				}
				last = { type: "note", token: ulid(), clipId, updatedAt: getClipRow(db, clipId)!.updated_at };
				return { ok: true, message: "Saved to Commonplace", undo: last.token, open: null };
			}

			if (effect.type === "remove") {
				// Everything that goes with the entry, as stored (row ids too), so undo can put it back exactly.
				const gone = transaction(db, () => {
					const entry = db.query("SELECT rowid AS _rowid, * FROM entries WHERE id = ?").get(effect.entryId) as StoredRow;
					const events = db.query("SELECT rowid AS _rowid, * FROM events WHERE entry_id = ? ORDER BY rowid").all(effect.entryId) as StoredRow[];
					const importItems = (db.query("SELECT id FROM import_items WHERE entry_id = ?").all(effect.entryId) as { id: string }[]).map((r) => r.id);
					entries.deleteEntry(db, effect.entryId);
					return { entry, events, importItems };
				});
				last = { type: "removed", token: ulid(), entryId: effect.entryId, title: named(effect.name), ...gone };
				return { ok: true, message: `Removed ${named(effect.name)} from your library`, undo: last.token, open: null };
			}

			if (effect.type === "entry") {
				const done = transaction(db, () => {
					const before = entries.getEntryRow(db, effect.entryId)!;
					const mark = lastEventRow();
					applySteps(effect.entryId, effect.steps);
					return { before, after: entries.getEntryRow(db, effect.entryId)!, eventIds: eventsSince(effect.entryId, mark) };
				});
				last = {
					type: "edit",
					token: ulid(),
					entryId: effect.entryId,
					title: named(effect.name),
					before: done.before,
					eventIds: done.eventIds,
					updatedAt: done.after.updated_at,
				};
				const reread = effect.steps.some((s) => s.type === "reread");
				return { ok: true, message: describe(effect.name, effect.kind, done.before, done.after, { done: true, reread }).line, undo: last.token, open: null };
			}

			// A hit: the palette's own add path, then the rest (dates, progress) as an ordinary edit.
			const { hit } = effect;
			const storedId = findWorkBySource(db, hit.source, hit.sourceId);
			const existing = storedId ? entries.getEntryForWork(db, storedId) : null;
			const mark = lastEventRow();
			const added = await deps.addFromHit({ source: hit.source, sourceId: hit.sourceId, kind: hit.kind, status: effect.status, rating: effect.rating });
			if (!added.ok) return { ok: false, error: added.error };
			let error: string | null = null;
			try {
				if (Object.keys(effect.patch).length) entries.updateEntry(ctx, added.entryId, effect.patch);
			} catch (e) {
				error = refusal(e);
			}
			const after = entries.getEntryRow(db, added.entryId)!;
			last = {
				type: "edit",
				token: ulid(),
				entryId: added.entryId,
				title: hit.title,
				before: existing,
				eventIds: eventsSince(added.entryId, mark),
				updatedAt: after.updated_at,
			};
			const message = describe({ title: hit.title, kind: null }, hit.kind, existing, after, { done: true, reread: false }).line;
			return { ok: true, message: error ? `${message} (${error})` : message, undo: last.token, open: null };
		},

		undo(p) {
			const { token } = z.object({ token: z.string() }).parse(p);
			const u = last;
			if (!u || u.token !== token) return { ok: false, error: "Only the last command can be undone." };
			if (u.type === "collect") {
				const row = entries.getEntryRow(db, u.entryId);
				const changedNote =
					u.noteId && (getClipRow(db, u.noteId)?.updated_at !== u.noteAt || db.query("SELECT 1 FROM clip_relations WHERE a=? OR b=?").get(u.noteId, u.noteId));
				if (!row || changedNote || row.updated_at !== u.updatedAt || row.queue_rank !== u.after || (row.queue_path ?? null) !== u.path)
					return { ok: false, error: "This save changed. Keeping your edits." };
				transaction(db, () => {
					if (u.noteId) deleteClip(clipsCtx, u.noteId);
					if (u.added) entries.deleteEntry(db, u.entryId);
					else db.query("UPDATE entries SET queue_rank=? WHERE id=?").run(u.before, u.entryId);
				});
				last = null;
				return { ok: true };
			}
			if (u.type === "removed") return restore(u);
			if (u.type === "note") {
				// As for an entry: gone already, or edited since (in the Commonplace), and it stays as it is.
				const row = getClipRow(db, u.clipId);
				if (!row) {
					last = null;
					return { ok: false, error: "That note is already gone." };
				}
				if (row.updated_at !== u.updatedAt) return { ok: false, error: "That note changed since, so it stays as it is." };
				deleteClip(clipsCtx, u.clipId);
				last = null;
				return { ok: true };
			}
			const row = entries.getEntryRow(db, u.entryId);
			if (!row) {
				last = null;
				return { ok: false, error: `${u.title} is no longer in your library.` };
			}
			// Something else changed it since (the work page, a +1): putting the old row back would undo that too.
			if (row.updated_at !== u.updatedAt) return { ok: false, error: `${u.title} changed since, so it stays as it is.` };
			transaction(db, () => {
				// An entry the command added goes again, with its history; the stored work can stay.
				if (!u.before) return entries.deleteEntry(db, u.entryId);
				const del = db.query("DELETE FROM events WHERE id = ?");
				for (const id of u.eventIds) del.run(id);
				const b = u.before;
				db.query(
					`UPDATE entries SET status = $status, progress_season = $progress_season, progress_value = $progress_value,
					   progress_unit = $progress_unit, progress_text = $progress_text, rating = $rating,
					   rating_provisional = $rating_provisional, loved = $loved, why = $why, note = $note, owned = $owned,
					   started_on = $started_on, finished_on = $finished_on, times_completed = $times_completed,
					   status_changed_at = $status_changed_at, updated_at = $updated_at, tier_rank = $tier_rank,
					   queue_path = CASE WHEN status <> 'backlog' AND $status = 'backlog' THEN $queue_path ELSE queue_path END,
					   queue_rank = CASE WHEN status <> 'backlog' AND $status = 'backlog' THEN $queue_rank ELSE queue_rank END
					 WHERE id = $id`,
				).run({
					id: b.id,
					status: b.status,
					progress_season: b.progress_season,
					progress_value: b.progress_value,
					progress_unit: b.progress_unit,
					progress_text: b.progress_text,
					rating: b.rating,
					rating_provisional: b.rating_provisional,
					loved: b.loved,
					why: b.why,
					note: b.note,
					owned: b.owned,
					started_on: b.started_on,
					finished_on: b.finished_on,
					times_completed: b.times_completed,
					status_changed_at: b.status_changed_at,
					updated_at: b.updated_at,
					tier_rank: b.tier_rank,
					queue_rank: b.queue_rank ?? null,
					queue_path: b.queue_path ?? null,
				});
			});
			last = null;
			return { ok: true };
		},
	};
}
