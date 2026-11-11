import { z } from "zod";
import type { EntryPatch, EntryView, HistoryEvent, Progress } from "../shared/rpc";
import { getKinds } from "./customKinds";
import { transaction, type Db } from "./db/database";
import { nowIso, systemClock, todayLocal, type Clock } from "./db/time";
import { ulid } from "./db/ulid";
import { HALF_STEP_UNITS, Status, UNFINISHED, Unit } from "./kinds";
import { getWorkRow } from "./works";

// Your relationship to a work: exactly one entry per work. Every change writes events rows in the
// same transaction (one row per changed field), which is what the history timeline and Stats read.

export type EventOrigin = "app" | "import" | "restore";
export type EntryOrigin = "app" | "compendium" | "letterboxd" | "backloggd" | "restore";

export interface Ctx {
	db: Db;
	clock?: Clock;
	/** Who made the change. Automatic dates only apply to "app". */
	origin?: EventOrigin;
}

export interface EntryRow {
	id: string;
	work_id: string;
	status: Status;
	progress_season: number | null;
	progress_value: number | null;
	progress_unit: Unit | null;
	progress_text: string | null;
	rating: number | null;
	rating_provisional: number;
	loved: number;
	why: string | null;
	note: string | null;
	owned: number;
	started_on: string | null;
	finished_on: string | null;
	origin: EntryOrigin;
	times_completed: number;
	status_changed_at: string;
	created_at: string;
	updated_at: string;
}

export class EntryError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "EntryError";
	}
}

// --- formatting ----------------------------------------------------------------------

const num = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));

/** "Ch. 42", "S2 E5"… `kindUnit` is the kind's default unit (registry), used when the progress names none. */
export function formatProgress(p: Progress, kindUnit: Unit): string | null {
	if (p.text) return p.text;
	if (p.value === null) return null;
	const unit = p.unit ?? kindUnit;
	const v = num(p.value);
	switch (unit) {
		case "chapter":
			return `Ch. ${v}`;
		case "episode":
			return p.season !== null ? `S${p.season} E${v}` : `Ep. ${v}`;
		case "volume":
			return `Vol. ${v}`;
		case "page":
			return `p. ${v}`;
		case "track":
			return `Track ${v}`;
		default:
			return null;
	}
}

const progressOf = (r: EntryRow): Progress => ({
	season: r.progress_season,
	value: r.progress_value,
	unit: r.progress_unit,
	text: r.progress_text,
});

export function toEntryView(r: EntryRow, kindUnit: Unit): EntryView {
	const progress = progressOf(r);
	return {
		id: r.id,
		workId: r.work_id,
		status: r.status,
		progress,
		progressLabel: formatProgress(progress, kindUnit),
		rating: r.rating,
		provisional: r.rating_provisional === 1,
		loved: r.loved === 1,
		why: r.why,
		note: r.note,
		owned: r.owned === 1,
		startedOn: r.started_on,
		finishedOn: r.finished_on,
		timesCompleted: r.times_completed,
		statusChangedAt: r.status_changed_at,
		createdAt: r.created_at,
		updatedAt: r.updated_at,
	};
}

// --- reads ---------------------------------------------------------------------------

export function getEntryRow(db: Db, id: string): EntryRow | null {
	return db.query("SELECT * FROM entries WHERE id = ?").get(id) as EntryRow | null;
}

export function getEntryForWork(db: Db, workId: string): EntryRow | null {
	return db.query("SELECT * FROM entries WHERE work_id = ?").get(workId) as EntryRow | null;
}

export function listHistory(db: Db, entryId: string): HistoryEvent[] {
	const rows = db
		.query("SELECT id, type, from_value, to_value, at, origin FROM events WHERE entry_id = ? ORDER BY at DESC, id DESC")
		.all(entryId) as { id: string; type: string; from_value: string | null; to_value: string | null; at: string; origin: string }[];
	return rows.map((r) => ({
		id: r.id,
		type: r.type,
		from: r.from_value === null ? null : JSON.parse(r.from_value),
		to: r.to_value === null ? null : JSON.parse(r.to_value),
		at: r.at,
		origin: r.origin,
	}));
}

// --- events --------------------------------------------------------------------------

type EventType = "created" | "status" | "progress" | "rating" | "provisional" | "loved" | "owned" | "why" | "note" | "dates" | "reread";

function writeEvent(db: Db, entryId: string, type: EventType, from: unknown, to: unknown, at: string, origin: EventOrigin) {
	db.query("INSERT INTO events (id, entry_id, type, from_value, to_value, at, origin) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
		ulid(),
		entryId,
		type,
		from === undefined ? null : JSON.stringify(from),
		to === undefined ? null : JSON.stringify(to),
		at,
		origin,
	);
}

// --- validation ----------------------------------------------------------------------

const DateZ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates look like 2026-11-06");
const ProgressZ = z
	.object({
		season: z.number().int().positive().nullable().optional(),
		value: z.number().nonnegative().max(1_000_000).nullable().optional(),
		unit: Unit.nullable().optional(),
		text: z.string().trim().max(500).nullable().optional(),
	})
	.strict();
const RatingZ = z.number().int().min(2, "The lowest rating is ★").max(10, "The highest rating is ★★★★★");
const TextZ = z.string().max(5000).nullable();

export const EntryPatchZ = z
	.object({
		status: Status.optional(),
		progress: ProgressZ.nullable().optional(),
		rating: RatingZ.nullable().optional(),
		provisional: z.boolean().optional(),
		loved: z.boolean().optional(),
		why: TextZ.optional(),
		note: TextZ.optional(),
		owned: z.boolean().optional(),
		startedOn: DateZ.nullable().optional(),
		finishedOn: DateZ.nullable().optional(),
	})
	.strict();

const blankToNull = (s: string | null | undefined) => (s === undefined ? undefined : s === null || s.trim() === "" ? null : s.trim());

/** A new or changed rating is provisional by default while the entry is unfinished (but never during a reread). */
const defaultProvisional = (status: Status, timesCompleted: number) => UNFINISHED.has(status) && timesCompleted === 0;

// --- create --------------------------------------------------------------------------

export interface EntryInit {
	status: Status;
	progress?: Partial<Progress> | null;
	rating?: number | null;
	provisional?: boolean;
	loved?: boolean;
	why?: string | null;
	note?: string | null;
	owned?: boolean;
	startedOn?: string | null;
	finishedOn?: string | null;
	timesCompleted?: number;
	entryOrigin?: EntryOrigin;
}

/** Creates the entry for a work and its "created" event. Call inside a transaction. */
export function insertEntry(ctx: Ctx, workId: string, init: EntryInit): string {
	const { db } = ctx;
	const clock = ctx.clock ?? systemClock;
	const origin = ctx.origin ?? "app";
	const status = Status.parse(init.status);
	const rating = init.rating === undefined || init.rating === null ? null : RatingZ.parse(init.rating);
	const p = init.progress ? ProgressZ.parse(init.progress) : {};
	const now = nowIso(clock);
	const today = todayLocal(clock);
	const timesCompleted = init.timesCompleted ?? (status === "completed" ? 1 : 0);
	const startedOn = init.startedOn ?? (origin === "app" && status === "in_progress" ? today : null);
	const finishedOn = init.finishedOn ?? (origin === "app" && status === "completed" ? today : null);
	const provisional = rating === null ? false : (init.provisional ?? defaultProvisional(status, timesCompleted));
	const id = ulid();
	const row = {
		id,
		work_id: workId,
		status,
		progress_season: p.season ?? null,
		progress_value: p.value ?? null,
		progress_unit: p.unit ?? null,
		progress_text: blankToNull(p.text) ?? null,
		rating,
		rating_provisional: provisional ? 1 : 0,
		loved: init.loved ? 1 : 0,
		why: blankToNull(init.why) ?? null,
		note: blankToNull(init.note) ?? null,
		owned: init.owned ? 1 : 0,
		started_on: startedOn,
		finished_on: finishedOn,
		origin: init.entryOrigin ?? "app",
		times_completed: timesCompleted,
		status_changed_at: now,
		created_at: now,
		updated_at: now,
	};
	db.query(
		`INSERT INTO entries (id, work_id, status, progress_season, progress_value, progress_unit, progress_text, rating,
		                      rating_provisional, loved, why, note, owned, started_on, finished_on, origin, times_completed,
		                      status_changed_at, created_at, updated_at)
		 VALUES ($id, $work_id, $status, $progress_season, $progress_value, $progress_unit, $progress_text, $rating,
		         $rating_provisional, $loved, $why, $note, $owned, $started_on, $finished_on, $origin, $times_completed,
		         $status_changed_at, $created_at, $updated_at)`,
	).run(row);
	const { id: _id, work_id: _w, created_at: _c, updated_at: _u, status_changed_at: _s, ...snapshot } = row;
	writeEvent(db, id, "created", undefined, snapshot, now, origin);
	return id;
}

// --- update --------------------------------------------------------------------------

export interface PatchResult {
	entry: EntryView;
	/** The entry just reached completed with a provisional rating, or finished a reread: ask "keep or change?" once. */
	confirmRating: boolean;
}

/** Applies a patch in one transaction: the entry row plus one event per changed field. */
export function updateEntry(ctx: Ctx, entryId: string, rawPatch: EntryPatch): PatchResult {
	const patch = EntryPatchZ.parse(rawPatch);
	return transaction(ctx.db, () => applyPatch(ctx, entryId, patch));
}

function applyPatch(ctx: Ctx, entryId: string, patch: z.infer<typeof EntryPatchZ>, extraEvents: (now: string) => void = () => {}): PatchResult {
	const { db } = ctx;
	const clock = ctx.clock ?? systemClock;
	const origin = ctx.origin ?? "app";
	const row = getEntryRow(db, entryId);
	if (!row) throw new EntryError("That entry no longer exists.");
	const work = getWorkRow(db, row.work_id)!;
	const now = nowIso(clock);
	const today = todayLocal(clock);
	const next: EntryRow = { ...row };
	const events: [EventType, unknown, unknown][] = [];
	let confirmRating = false;

	// status, and the automatic dates and counters that follow from it
	if (patch.status !== undefined && patch.status !== row.status) {
		next.status = patch.status;
		next.status_changed_at = now;
		events.push(["status", row.status, patch.status]);
		if (patch.status === "completed") {
			const wasReread = row.times_completed >= 1;
			next.times_completed = row.times_completed + 1;
			if (origin === "app" && patch.finishedOn === undefined && (wasReread || !row.finished_on)) next.finished_on = today;
			if (row.rating !== null && (row.rating_provisional === 1 || wasReread)) confirmRating = true;
			if (row.rating_provisional === 1 && patch.provisional === undefined) next.rating_provisional = 0;
		}
		if (patch.status === "in_progress" && origin === "app" && patch.startedOn === undefined && !row.started_on) {
			next.started_on = today;
		}
	}

	if (patch.progress !== undefined) {
		const p = patch.progress;
		if (p === null) {
			next.progress_season = next.progress_value = null;
			next.progress_unit = next.progress_text = null;
		} else {
			if (p.season !== undefined) next.progress_season = p.season;
			if (p.value !== undefined) next.progress_value = p.value;
			if (p.unit !== undefined) next.progress_unit = p.unit;
			if (p.text !== undefined) next.progress_text = blankToNull(p.text) ?? null;
		}
		const before = progressOf(row);
		const after = progressOf(next);
		if (JSON.stringify(before) !== JSON.stringify(after)) events.push(["progress", before, after]);
	}

	if (patch.rating !== undefined && patch.rating !== row.rating) {
		next.rating = patch.rating;
		events.push(["rating", row.rating, patch.rating]);
		if (patch.provisional === undefined) {
			next.rating_provisional = patch.rating !== null && defaultProvisional(next.status, next.times_completed) ? 1 : 0;
		}
	}
	if (patch.provisional !== undefined) next.rating_provisional = patch.provisional && next.rating !== null ? 1 : 0;
	if (next.rating === null) next.rating_provisional = 0;
	if (next.rating_provisional !== row.rating_provisional) events.push(["provisional", row.rating_provisional === 1, next.rating_provisional === 1]);

	const flag = (key: "loved" | "owned", value: boolean | undefined) => {
		if (value === undefined || (value ? 1 : 0) === row[key]) return;
		next[key] = value ? 1 : 0;
		events.push([key, row[key] === 1, value]);
	};
	flag("loved", patch.loved);
	flag("owned", patch.owned);

	const text = (key: "why" | "note", value: string | null | undefined) => {
		if (value === undefined) return;
		const v = blankToNull(value) ?? null;
		if (v === row[key]) return;
		next[key] = v;
		events.push([key, row[key], v]);
	};
	text("why", patch.why);
	text("note", patch.note);

	if (patch.startedOn !== undefined) next.started_on = patch.startedOn;
	if (patch.finishedOn !== undefined) next.finished_on = patch.finishedOn;
	if (next.started_on !== row.started_on || next.finished_on !== row.finished_on) {
		events.push(["dates", { started: row.started_on, finished: row.finished_on }, { started: next.started_on, finished: next.finished_on }]);
	}

	extraEvents(now);
	if (events.length > 0) {
		next.updated_at = now;
		db.query(
			`UPDATE entries SET status = $status, progress_season = $progress_season, progress_value = $progress_value,
			   progress_unit = $progress_unit, progress_text = $progress_text, rating = $rating,
			   rating_provisional = $rating_provisional, loved = $loved, why = $why, note = $note, owned = $owned,
			   started_on = $started_on, finished_on = $finished_on, times_completed = $times_completed,
			   status_changed_at = $status_changed_at, updated_at = $updated_at
			 WHERE id = $id`,
		).run({
			id: next.id,
			status: next.status,
			progress_season: next.progress_season,
			progress_value: next.progress_value,
			progress_unit: next.progress_unit,
			progress_text: next.progress_text,
			rating: next.rating,
			rating_provisional: next.rating_provisional,
			loved: next.loved,
			why: next.why,
			note: next.note,
			owned: next.owned,
			started_on: next.started_on,
			finished_on: next.finished_on,
			times_completed: next.times_completed,
			status_changed_at: next.status_changed_at,
			updated_at: next.updated_at,
		});
		for (const [type, from, to] of events) writeEvent(db, entryId, type, from, to, now, origin);
	}
	return { entry: toEntryView(next, getKinds(db).info(work.kind).unit), confirmRating };
}

// --- progress ------------------------------------------------------------------------

export interface BumpResult {
	entry: EntryView;
	/** Progress reached the known end (last chapter/episode): offer "Mark completed?". */
	reachedEnd: boolean;
}

/** +1 (or +0.5 for chapters and volumes). Shows roll over to the next season using known episode counts. */
export function bumpProgress(ctx: Ctx, entryId: string, delta: 1 | 0.5): BumpResult {
	return transaction(ctx.db, () => {
		const row = getEntryRow(ctx.db, entryId);
		if (!row) throw new EntryError("That entry no longer exists.");
		const work = getWorkRow(ctx.db, row.work_id)!;
		const unit = row.progress_unit ?? work.unit ?? getKinds(ctx.db).info(work.kind).unit;
		if (unit === "none") throw new EntryError("This doesn't track progress.");
		if (delta === 0.5 && !HALF_STEP_UNITS.has(unit)) throw new EntryError("Half steps only work for chapters and volumes.");

		const seasons = work.season_episodes ? (JSON.parse(work.season_episodes) as number[]) : null;
		const isShow = work.kind === "show";
		let season = row.progress_season;
		let value: number;
		if (row.progress_value === null) {
			value = delta;
			if (isShow && season === null) season = 1;
		} else {
			value = Math.round((row.progress_value + delta) * 2) / 2;
			const inSeason = isShow && seasons && season !== null ? seasons[season - 1] : undefined;
			if (inSeason !== undefined && value > inSeason) {
				season = (season ?? 1) + 1;
				value = 1;
			}
		}

		let reachedEnd = false;
		if (isShow && seasons && season !== null) {
			reachedEnd = season === seasons.length && value >= seasons[seasons.length - 1]!;
		} else if (work.total_units) {
			reachedEnd = value >= work.total_units;
		}
		const { entry } = applyPatch(ctx, entryId, { progress: { season, value, text: null } });
		return { entry, reachedEnd };
	});
}

// --- rereads and deletion ------------------------------------------------------------

/** Starts another pass: in progress, progress cleared, rating kept (and final). */
export function startReread(ctx: Ctx, entryId: string): EntryView {
	return transaction(ctx.db, () => {
		const row = getEntryRow(ctx.db, entryId);
		if (!row) throw new EntryError("That entry no longer exists.");
		if (row.times_completed < 1 && row.status !== "completed") throw new EntryError("Only something you've finished can be reread.");
		const today = todayLocal(ctx.clock ?? systemClock);
		const origin = ctx.origin ?? "app";
		const { entry } = applyPatch(
			ctx,
			entryId,
			{ status: "in_progress", progress: null, startedOn: today, finishedOn: row.finished_on },
			(now) => writeEvent(ctx.db, entryId, "reread", null, { pass: Math.max(row.times_completed, 1) + 1 }, now, origin),
		);
		return entry;
	});
}

/** Deletes the entry and its history. The work stays until garbage collection. */
export function deleteEntry(db: Db, entryId: string): void {
	db.query("DELETE FROM entries WHERE id = ?").run(entryId);
}
