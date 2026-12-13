// The Commonplace (docs/SPEC.md, "Commonplace"): anything worth keeping, a quote, a thought, a pasted
// image, a link, attached to no work, one or several. One kind of thing with no types. The app calls
// each one a note; the code calls it a clip, because entries.note (a one-line remark on an entry)
// already exists.
//
// - Attaching a work stamps where its entry was at that moment (clip_works.at_progress), so a quote
//   reads "Ch. 249" years later. A stamp is never redone: re-saving a clip leaves its links alone.
// - Pictures live in clips/ in the data folder under a name made here, served to the window as
//   appdata://clips/<name>, like covers.
// - The wall (listClips) also shows every entry's note and "what it changed", read live from
//   entries, so it isn't empty on the first day. They're never copied into clips.
// - Notes can be related to each other (clip_relations, migration 007): a pair, no direction, between
//   any two things on the wall, an entry's texts included. It's optional. The Commonplace's map
//   (getClipMap) is every note and every relation.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z, ZodError } from "zod";
import type { KindRegistry } from "../shared/kinds";
import type { ClipMap, ClipPage, ClipRelated, ClipSource, ClipView, ClipWork, CoreApi, Progress, Unit as UnitT } from "../shared/rpc";
import { getKinds } from "./customKinds";
import { transaction, type Db } from "./db/database";
import { nowIso, type Clock } from "./db/time";
import { ulid } from "./db/ulid";
import { formatProgress } from "./entries";
import { excerptOf } from "../shared/excerpt";
import { findLinks } from "../shared/links";
import { readImageHeader, type ImageHeader } from "./imageHeader";
import { Unit } from "./kinds";
import { coverUrls } from "./works";

export class ClipError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ClipError";
	}
}

export interface ClipsCtx {
	db: Db;
	dataDir: string;
	clock?: Clock;
}

/** The folder in the data folder that holds clip pictures. */
export const CLIPS_DIR = "clips";
export const MAX_CLIP_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_BODY = 50_000;
const MAX_WORKS = 100;
const MAX_RELATED = 50;
const WALL_PAGE = 40;

/** A picture's file name as this module makes it: a ULID and the type read from its bytes. Safe to join onto clips/. */
export const isClipFileName = (name: unknown): name is string => typeof name === "string" && /^[0-9A-HJKMNP-TV-Z]{26}\.(png|jpg|webp|gif)$/.test(name);

/** The URL the window loads a picture from (the browser preview rewrites appdata:// like it does for covers). */
export const clipImageUrl = (file: string) => `appdata://${CLIPS_DIR}/${file}`;

// --- validation ----------------------------------------------------------------------------------

const Id = z.string().min(1).max(64);
// 15 MB as base64 is 20 MB of text; a data: URL adds a short prefix.
const ImageInputZ = z.object({ data: z.string().max(Math.ceil(MAX_CLIP_IMAGE_BYTES / 3) * 4 + 200) }).strict();
const WorkIdsZ = z.array(Id).max(MAX_WORKS, `A note can be attached to at most ${MAX_WORKS} works.`);
const RelatedIdsZ = z.array(Id).max(MAX_RELATED, `A note can be related to at most ${MAX_RELATED} others.`);

const ClipInputZ = z
	.object({
		body: z.string().max(MAX_BODY, "That note is too long."),
		image: ImageInputZ.nullable().optional(),
		workIds: WorkIdsZ,
		relatedIds: RelatedIdsZ.optional(),
	})
	.strict();

const ClipPatchZ = z
	.object({
		id: Id,
		body: z.string().max(MAX_BODY, "That note is too long.").optional(),
		workIds: WorkIdsZ.optional(),
		image: ImageInputZ.nullable().optional(),
		removeImage: z.boolean().optional(),
		relatedIds: RelatedIdsZ.optional(),
	})
	.strict();

const ListZ = z.object({
	before: z.string().max(200).nullable().optional(),
	limit: z.number().int().min(1).max(200).optional(),
	workId: Id.nullable().optional(),
	query: z.string().max(200).nullable().optional(),
});

/** A stamp, as clip_works.at_progress holds it: the shape events use for progress. */
const ProgressJsonZ = z.object({ season: z.number().nullable(), value: z.number().nullable(), unit: Unit.nullable(), text: z.string().nullable() });


/** Line endings made plain and the ends trimmed. A body of only spaces is no body. */
const cleanBody = (s: string) => s.replace(/\r\n?/g, "\n").trim();

const unique = (ids: string[]) => [...new Set(ids)];

// --- pictures ------------------------------------------------------------------------------------

interface DecodedImage {
	bytes: Uint8Array;
	header: ImageHeader;
}

/** Turns what the window sent into checked bytes: base64 (or a data: URL), at most 15 MB, PNG, JPEG, WebP or GIF by its first bytes. */
export function decodeImage(input: { data: string }): DecodedImage {
	// A data: URL's declared type is ignored: only the bytes say what it is.
	const base64 = input.data.replace(/^data:[^,]{0,100},/, "").replace(/\s+/g, "");
	if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw new ClipError("That picture didn't arrive in one piece.");
	const bytes = new Uint8Array(Buffer.from(base64, "base64"));
	if (bytes.length === 0) throw new ClipError("That picture is empty.");
	if (bytes.length > MAX_CLIP_IMAGE_BYTES) throw new ClipError("That picture is over 15 MB.");
	const header = readImageHeader(bytes);
	if (!header) throw new ClipError("A note can keep a PNG, JPEG, WebP or GIF picture, and that isn't one.");
	return { bytes, header };
}

/** A new picture's file name: made here, never taken from the window. */
const newImageName = (header: ImageHeader) => `${ulid()}.${header.type}`;

/** Writes a picture into clips/ (in tmp/ first, then moved, so a half-written file never appears). */
function writeImageFile(ctx: ClipsCtx, bytes: Uint8Array, name: string): string {
	const dir = join(ctx.dataDir, CLIPS_DIR);
	const tmpDir = join(ctx.dataDir, "tmp");
	mkdirSync(dir, { recursive: true });
	mkdirSync(tmpDir, { recursive: true });
	const tmp = join(tmpDir, `clip-${name}`);
	try {
		writeFileSync(tmp, bytes);
		renameSync(tmp, join(dir, name));
	} finally {
		rmSync(tmp, { force: true });
	}
	return name;
}

function removeImageFile(ctx: ClipsCtx, name: string | null) {
	if (isClipFileName(name)) rmSync(join(ctx.dataDir, CLIPS_DIR, name), { force: true });
}

// --- rows ----------------------------------------------------------------------------------------

export interface ClipRow {
	id: string;
	body: string;
	image_file: string | null;
	image_w: number | null;
	image_h: number | null;
	created_at: string;
	updated_at: string;
}

export function getClipRow(db: Db, id: string): ClipRow | null {
	return db.query("SELECT * FROM clips WHERE id = ?").get(id) as ClipRow | null;
}

const workExists = (db: Db, workId: string) => db.query("SELECT 1 FROM works WHERE id = ?").get(workId) !== null;

/**
 * Where the work's entry is right now, as at_progress stores it: JSON in the shape events use for
 * progress, or null when the work has no entry or the entry has no progress. The unit is the one the
 * progress is counted in (the entry's own, else the work's, else its kind's, as +1 counts), so the
 * stamp still reads the same if the work's unit changes later.
 */
export function progressStamp(db: Db, workId: string, kinds: KindRegistry = getKinds(db)): string | null {
	const r = db
		.query(
			`SELECT e.progress_season, e.progress_value, e.progress_unit, e.progress_text, w.unit, w.kind
			 FROM entries e JOIN works w ON w.id = e.work_id WHERE e.work_id = ?`,
		)
		.get(workId) as {
		progress_season: number | null;
		progress_value: number | null;
		progress_unit: UnitT | null;
		progress_text: string | null;
		unit: UnitT | null;
		kind: string;
	} | null;
	if (!r || (r.progress_value === null && r.progress_text === null)) return null;
	const counted = r.progress_unit ?? r.unit ?? kinds.info(r.kind).unit;
	const progress: Progress = { season: r.progress_season, value: r.progress_value, unit: counted === "none" ? null : counted, text: r.progress_text };
	return JSON.stringify(progress);
}

function readStamp(json: string | null): Progress | null {
	if (json === null) return null;
	try {
		const p = ProgressJsonZ.safeParse(JSON.parse(json));
		return p.success ? p.data : null;
	} catch {
		return null;
	}
}

/** Attaches works to a clip, each stamped with where its entry is now. Call inside a transaction. */
function attach(db: Db, clipId: string, workIds: string[]) {
	const kinds = getKinds(db);
	const insert = db.query("INSERT INTO clip_works (clip_id, work_id, at_progress) VALUES (?, ?, ?)");
	for (const workId of workIds) {
		if (!workExists(db, workId)) throw new ClipError("One of those works isn't in Compendium any more.");
		insert.run(clipId, workId, progressStamp(db, workId, kinds));
	}
}

// --- relations -----------------------------------------------------------------------------------
// A relation ties two things on the wall, each by its ClipView.id: a clip's own id, or
// "entry_note:<entryId>" / "entry_why:<entryId>". One row per pair, its ends in order (migration 007).

const ENTRY_ITEM = /^(entry_note|entry_why):(.+)$/;

/** Whether this id is on the wall right now: a clip, or an entry's note or "what it changed" that has words. */
function onWall(db: Db, id: string): boolean {
	const m = ENTRY_ITEM.exec(id);
	if (!m) return getClipRow(db, id) !== null;
	const r = db.query(`SELECT ${m[1] === "entry_note" ? "note" : "why"} AS body FROM entries WHERE id = ?`).get(m[2]!) as { body: string | null } | null;
	return Boolean(r?.body);
}

const inOrder = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);

/** Relates two notes. It has no direction, and doing it twice changes nothing. */
export function relateClips(ctx: ClipsCtx, x: string, y: string): void {
	if (x === y) throw new ClipError("A note can't be related to itself.");
	if (!onWall(ctx.db, x) || !onWall(ctx.db, y)) throw new ClipError("One of those notes no longer exists.");
	const [a, b] = inOrder(x, y);
	ctx.db.query("INSERT OR IGNORE INTO clip_relations (a, b, created_at) VALUES (?, ?, ?)").run(a, b, nowIso(ctx.clock));
}

/** Takes a relation away, whichever way round it's asked. */
export function unrelateClips(db: Db, x: string, y: string): void {
	const [a, b] = inOrder(x, y);
	db.query("DELETE FROM clip_relations WHERE a = ? AND b = ?").run(a, b);
}

/** Every id a note is related to as stored, oldest relation first. An end may be off the wall just now. */
function storedRelated(db: Db, id: string): string[] {
	const rows = db.query("SELECT CASE WHEN a = ?1 THEN b ELSE a END AS other FROM clip_relations WHERE a = ?1 OR b = ?1 ORDER BY rowid").all(id) as { other: string }[];
	return rows.map((r) => r.other);
}

/**
 * Makes a note's relations the given list: new ones are made, ones left out are taken away. A
 * relation whose other end is off the wall (an entry's text that was emptied) was never in the list
 * the window showed, so it's left alone. Call inside a transaction.
 */
function setRelated(ctx: ClipsCtx, id: string, ids: string[]) {
	const want = unique(ids).filter((other) => other !== id);
	const have = storedRelated(ctx.db, id);
	for (const other of have) if (!want.includes(other) && onWall(ctx.db, other)) unrelateClips(ctx.db, id, other);
	for (const other of want) if (!have.includes(other)) relateClips(ctx, id, other);
}

// --- create, update, delete ----------------------------------------------------------------------

/** Makes a note: words, a picture or both, attached to any number of works, related to any number of notes. Returns its id. */
export function createClip(ctx: ClipsCtx, input: unknown): string {
	const p = ClipInputZ.parse(input);
	const body = cleanBody(p.body);
	const image = p.image ? decodeImage(p.image) : null;
	if (!body && !image) throw new ClipError("A note needs some words or a picture.");
	const id = ulid();
	const now = nowIso(ctx.clock);
	const file = image ? writeImageFile(ctx, image.bytes, newImageName(image.header)) : null;
	try {
		transaction(ctx.db, () => {
			ctx.db
				.query("INSERT INTO clips (id, body, image_file, image_w, image_h, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
				.run(id, body, file, image?.header.width ?? null, image?.header.height ?? null, now, now);
			attach(ctx.db, id, unique(p.workIds));
if (p.relatedIds) setRelated(ctx, id, p.relatedIds);
		});
	} catch (e) {
		removeImageFile(ctx, file);
		throw e;
	}
	return id;
}

/**
 * Changes a note's words, works, picture or related notes. Works that stay attached keep their stamp;
 * newly attached ones are stamped now; ones left out are let go. updated_at moves only when the note
 * itself changed: a relation belongs to both its notes, so it moves neither's.
 */
export function updateClip(ctx: ClipsCtx, patch: unknown): void {
	const p = ClipPatchZ.parse(patch);
	const { db } = ctx;
	const row = getClipRow(db, p.id);
	if (!row) throw new ClipError("That note no longer exists.");
	if (p.image && p.removeImage) throw new ClipError("Choose a new picture or remove the old one, not both.");
	const image = p.image ? decodeImage(p.image) : null;
	const body = p.body === undefined ? row.body : cleanBody(p.body);
	const hasImage = image !== null || (!p.removeImage && row.image_file !== null);
	if (!body && !hasImage) throw new ClipError("A note needs some words or a picture.");

	const file = image ? writeImageFile(ctx, image.bytes, newImageName(image.header)) : null;
	// The old picture goes once the new state is saved: replaced, or removed.
	const oldFile = (image || p.removeImage) && row.image_file ? row.image_file : null;
	try {
		transaction(db, () => {
			let changed = false;
			if (body !== row.body) {
				db.query("UPDATE clips SET body = ? WHERE id = ?").run(body, row.id);
				changed = true;
			}
			if (image) {
				db.query("UPDATE clips SET image_file = ?, image_w = ?, image_h = ? WHERE id = ?").run(file, image.header.width, image.header.height, row.id);
				changed = true;
			} else if (p.removeImage && row.image_file) {
				db.query("UPDATE clips SET image_file = NULL, image_w = NULL, image_h = NULL WHERE id = ?").run(row.id);
				changed = true;
			}
			if (p.workIds) {
				const want = unique(p.workIds);
				const have = (db.query("SELECT work_id FROM clip_works WHERE clip_id = ? ORDER BY rowid").all(row.id) as { work_id: string }[]).map((r) => r.work_id);
				const drop = have.filter((w) => !want.includes(w));
				const add = want.filter((w) => !have.includes(w));
				for (const w of drop) db.query("DELETE FROM clip_works WHERE clip_id = ? AND work_id = ?").run(row.id, w);
				attach(db, row.id, add);
				if (drop.length || add.length) changed = true;
			}
			if (p.relatedIds) setRelated(ctx, row.id, p.relatedIds);
if (changed) db.query("UPDATE clips SET updated_at = ? WHERE id = ?").run(nowIso(ctx.clock), row.id);
		});
	} catch (e) {
		removeImageFile(ctx, file);
		throw e;
	}
	removeImageFile(ctx, oldFile);
}

/** A stored row as SQLite has it, with its rowid, so it can go back exactly where it was. */
type StoredRow = Record<string, string | number | null> & { _rowid: number };

/** Everything a deleted clip was: its row, its links (stamps included), its relations and its picture's bytes. Kept in memory for Undo. */
export interface ClipSnapshot {
	clip: StoredRow;
	links: StoredRow[];
	/** Its rows in clip_relations, which go when it does (a trigger). */
	relations: StoredRow[];
	/** The picture as it was on disk; null when the clip had none (or its file was already gone). */
	image: { file: string; bytes: Uint8Array } | null;
}

/** Deletes a clip, its links, its relations and its picture. Returns what Undo needs to put it back, or null when there was no such clip. */
export function deleteClip(ctx: ClipsCtx, id: string): ClipSnapshot | null {
	const { db } = ctx;
	const snapshot = transaction(db, () => {
		const clip = db.query("SELECT rowid AS _rowid, * FROM clips WHERE id = ?").get(id) as StoredRow | null;
		if (!clip) return null;
		const links = db.query("SELECT rowid AS _rowid, * FROM clip_works WHERE clip_id = ? ORDER BY rowid").all(id) as StoredRow[];
const relations = db.query("SELECT rowid AS _rowid, * FROM clip_relations WHERE a = ?1 OR b = ?1 ORDER BY rowid").all(id) as StoredRow[];
		const file = clip.image_file;
		const path = isClipFileName(file) ? join(ctx.dataDir, CLIPS_DIR, file) : null;
		const image = path && existsSync(path) ? { file: file as string, bytes: new Uint8Array(readFileSync(path)) } : null;
		db.query("DELETE FROM clips WHERE id = ?").run(id); // its links go with it (ON DELETE CASCADE), its relations too (a trigger)
		return { clip, links, relations, image };
	});
	if (snapshot) removeImageFile(ctx, snapshot.clip.image_file as string | null);
	return snapshot;
}

/**
 * Puts a deleted clip back exactly: same id, body, times, links with their stamps, the same rowids
 * while nothing else has taken them, its relations, and the picture under its old name. A link to a
 * work that's gone since is left out, and so is a relation to a note that is. Refuses when the clip
 * is already back.
 */
export function restoreClip(ctx: ClipsCtx, snapshot: ClipSnapshot): void {
	const { db } = ctx;
	if (getClipRow(db, String(snapshot.clip.id))) throw new ClipError("That note is already back.");
	const file = snapshot.image && isClipFileName(snapshot.image.file) ? snapshot.image.file : null;
	const wrote = file && !existsSync(join(ctx.dataDir, CLIPS_DIR, file));
	if (wrote) writeImageFile(ctx, snapshot.image!.bytes, file);
	try {
		transaction(db, () => {
			putBack(db, "clips", snapshot.clip);
			for (const link of snapshot.links) if (workExists(db, String(link.work_id))) putBack(db, "clip_works", link);
const id = String(snapshot.clip.id);
for (const r of snapshot.relations) if (onWall(db, String(r.a === id ? r.b : r.a))) putBack(db, "clip_relations", r);
		});
	} catch (e) {
		if (wrote) removeImageFile(ctx, file);
		throw e;
	}
}

/** Inserts a stored row as it was: every column, and its rowid while nothing else has taken it. */
function putBack(db: Db, table: "clips" | "clip_works" | "clip_relations", row: StoredRow) {
	const { _rowid, ...cols } = row;
	const names = Object.keys(cols);
	const free = !db.query(`SELECT 1 FROM ${table} WHERE rowid = ?`).get(_rowid);
	const all = free ? ["rowid", ...names] : names;
	const values = free ? [_rowid, ...names.map((n) => cols[n]!)] : names.map((n) => cols[n]!);
	db.query(`INSERT INTO ${table} (${all.map((n) => `"${n}"`).join(", ")}) VALUES (${all.map(() => "?").join(", ")})`).run(...(values as (string | number | null)[]));
}

// --- views ---------------------------------------------------------------------------------------

interface WorkLinkRow {
	clip_id: string;
	at_progress: string | null;
	work_id: string;
	title: string;
	kind: string;
	cover_file: string | null;
	cover_color: string | null;
	updated_at: string;
}

const LINK_SELECT = `
	SELECT cw.clip_id, cw.at_progress, w.id AS work_id, w.title, w.kind, w.cover_file, w.cover_color, w.updated_at
	FROM clip_works cw JOIN works w ON w.id = cw.work_id`;

function toClipWork(r: Omit<WorkLinkRow, "clip_id">, kinds: KindRegistry): ClipWork {
	const stamp = readStamp(r.at_progress);
	return {
		workId: r.work_id,
		title: r.title,
		kind: r.kind,
		thumb: coverUrls({ id: r.work_id, cover_file: r.cover_file, updated_at: r.updated_at }).thumb,
		coverColor: r.cover_color,
		positionText: stamp ? formatProgress(stamp, kinds.info(r.kind).unit) : null,
	};
}

/** Clip views for these ids, by id. One query for the clips and one for all their works. */
function clipViews(db: Db, ids: string[], kinds: KindRegistry): Map<string, ClipView> {
	const out = new Map<string, ClipView>();
	if (!ids.length) return out;
	const list = JSON.stringify(ids);
	const rows = db.query("SELECT * FROM clips WHERE id IN (SELECT value FROM json_each(?))").all(list) as ClipRow[];
	for (const r of rows) {
		out.set(r.id, {
			id: r.id,
			source: "clip",
			body: r.body,
			image: r.image_file && r.image_w && r.image_h ? { url: clipImageUrl(r.image_file), width: r.image_w, height: r.image_h } : null,
			works: [],
			entryId: null,
			related: [],
			createdAt: r.created_at,
			updatedAt: r.updated_at,
		});
	}
	const links = db.query(`${LINK_SELECT} WHERE cw.clip_id IN (SELECT value FROM json_each(?)) ORDER BY cw.rowid`).all(list) as WorkLinkRow[];
	for (const l of links) out.get(l.clip_id)?.works.push(toClipWork(l, kinds));
	return out;
}

/** One clip as the window shows it, or null. */
export function getClip(db: Db, id: string): ClipView | null {
	const view = clipViews(db, [id], getKinds(db)).get(id) ?? null;
	return view ? withRelated(db, [view])[0]! : null;
}

/** A wall item before it's turned into a view: which source, its key (clip or entry id) and its date. */
interface ItemRow {
	source: ClipSource;
	key: string;
	at: string;
}

/** Wall items for these rows, in the same order. Entry items read the entry's text and its work. */
function itemViews(db: Db, items: ItemRow[]): ClipView[] {
	const kinds = getKinds(db);
	const clips = clipViews(
		db,
		items.filter((i) => i.source === "clip").map((i) => i.key),
		kinds,
	);
	const entryIds = items.filter((i) => i.source !== "clip").map((i) => i.key);
	const entryRows = db
		.query(
			`SELECT e.id AS entry_id, e.note, e.why, NULL AS at_progress, w.id AS work_id, w.title, w.kind, w.cover_file, w.cover_color, w.updated_at
			 FROM entries e JOIN works w ON w.id = e.work_id WHERE e.id IN (SELECT value FROM json_each(?))`,
		)
		.all(JSON.stringify(entryIds)) as (Omit<WorkLinkRow, "clip_id"> & { entry_id: string; note: string | null; why: string | null })[];
	const entries = new Map(entryRows.map((r) => [r.entry_id, r]));
	const views: ClipView[] = [];
	for (const item of items) {
		if (item.source === "clip") {
			const v = clips.get(item.key);
			if (v) views.push(v);
			continue;
		}
		const e = entries.get(item.key);
		if (!e) continue;
		views.push({
			id: `${item.source}:${e.entry_id}`,
			source: item.source,
			body: (item.source === "entry_note" ? e.note : e.why) ?? "",
			image: null,
			works: [toClipWork(e, kinds)],
			entryId: e.entry_id,
			related: [],
			createdAt: item.at,
			updatedAt: item.at,
		});
	}
	return views;
}

const asRelated = (v: ClipView): ClipRelated => ({ id: v.id, source: v.source, excerpt: excerptOf(v.body), image: v.image?.url ?? null, workTitle: v.works[0]?.title ?? null });

/**
 * Fills in each view's related notes (and returns the same views). One query for the pairs; the
 * other ends that aren't among the views are read like any wall item. A relation shows only while
 * both its ends are on the wall: an entry's text that was emptied hides the ones it has.
 */
function withRelated(db: Db, views: ClipView[]): ClipView[] {
	if (!views.length) return views;
	const pairs = db
		.query("SELECT a, b FROM clip_relations WHERE a IN (SELECT value FROM json_each(?1)) OR b IN (SELECT value FROM json_each(?1)) ORDER BY rowid")
		.all(JSON.stringify(views.map((v) => v.id))) as { a: string; b: string }[];
	if (!pairs.length) return views;
	const mine = new Map(views.map((v) => [v.id, v]));
	const others = new Set<string>();
	for (const p of pairs) for (const id of [p.a, p.b]) if (!mine.has(id)) others.add(id);
	const known = new Map<string, ClipView>(mine);
	const rows = [...others].map((id): ItemRow => {
		const m = ENTRY_ITEM.exec(id);
		return m ? { source: m[1] as ClipSource, key: m[2]!, at: "" } : { source: "clip", key: id, at: "" };
	});
	// An entry item with no words isn't on the wall.
	for (const v of itemViews(db, rows)) if (v.source === "clip" || v.body) known.set(v.id, v);
	for (const p of pairs) {
		const a = known.get(p.a);
		const b = known.get(p.b);
		if (!a || !b) continue;
		if (mine.has(a.id)) a.related.push(asRelated(b));
		if (mine.has(b.id)) b.related.push(asRelated(a));
	}
	return views;
}

/** LIKE pattern for a typed search, with % _ and \ taken literally. */
const likePattern = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Every wall item matching the filters, as SQL: clips by created_at; an entry's note or why by its
 * latest note or why event (else the entry's updated_at). `sk` breaks ties in date order and is the
 * second half of the paging cursor.
 */
function wallItemsSql(filter: { workId?: string | null; query?: string | null }, params: Record<string, string | number | null>): string {
	const clipWhere: string[] = [];
	const entryWhere = (field: "note" | "why") => {
		const w = [`e.${field} IS NOT NULL`, `e.${field} <> ''`];
		if (filter.workId) w.push("e.work_id = $workId");
		if (params.like) w.push(`e.${field} LIKE $like ESCAPE '\\'`);
		return w.join(" AND ");
	};
	if (filter.workId) {
		params.workId = filter.workId;
		clipWhere.push("c.id IN (SELECT clip_id FROM clip_works WHERE work_id = $workId)");
	}
	const q = filter.query?.trim() ?? "";
	if (q) {
		params.like = likePattern(q);
		// Three characters or more: the trigram index. Fewer: LIKE, as the library's search does.
		if (q.length >= 3) {
			params.fts = `"${q.replace(/"/g, '""')}"`;
			clipWhere.push("c.id IN (SELECT clip_id FROM clips_fts WHERE clips_fts MATCH $fts)");
		} else clipWhere.push("c.body LIKE $like ESCAPE '\\'");
	}
	const latest = (type: "note" | "why") => `COALESCE((SELECT MAX(v.at) FROM events v WHERE v.entry_id = e.id AND v.type = '${type}'), e.updated_at)`;
	return `
		SELECT source, key, at, source || ':' || key AS sk FROM (
			SELECT 'clip' AS source, c.id AS key, c.created_at AS at FROM clips c ${clipWhere.length ? `WHERE ${clipWhere.join(" AND ")}` : ""}
			UNION ALL
			SELECT 'entry_note', e.id, ${latest("note")} FROM entries e WHERE ${entryWhere("note")}
			UNION ALL
			SELECT 'entry_why', e.id, ${latest("why")} FROM entries e WHERE ${entryWhere("why")}
		)`;
}

/** The wall, newest first, a page at a time. The cursor is the last item's date and key. */
export function listClips(db: Db, raw: unknown): ClipPage {
	const p = ListZ.parse(raw ?? {});
	const limit = p.limit ?? WALL_PAGE;
	const params: Record<string, string | number | null> = { limit: limit + 1, at: null, sk: null };
	if (p.before) {
		const cut = p.before.indexOf("|");
		if (cut < 1) throw new ClipError("That page marker isn't one this app made.");
		params.at = p.before.slice(0, cut);
		params.sk = p.before.slice(cut + 1);
	}
	const sql = `SELECT * FROM (${wallItemsSql(p, params)}) WHERE $at IS NULL OR (at, sk) < ($at, $sk) ORDER BY at DESC, sk DESC LIMIT $limit`;
	const rows = db.query(sql).all(params as never) as (ItemRow & { sk: string })[];
	const page = rows.slice(0, limit);
	const last = page[page.length - 1];
	return { items: withRelated(db, itemViews(db, page)), next: rows.length > limit && last ? `${last.at}|${last.sk}` : null };
}

/**
 * The Commonplace's map: every wall item, newest first, with its related notes, and each relation
 * between two of them once. Not paged: the map shows everything at once, and a note is small.
 */
export function getClipMap(db: Db): ClipMap {
	const params: Record<string, string | number | null> = {};
	const rows = db.query(`SELECT * FROM (${wallItemsSql({}, params)}) ORDER BY at DESC, sk DESC`).all(params as never) as ItemRow[];
	const notes = withRelated(db, itemViews(db, rows));
	const relations: [string, string][] = [];
	for (const n of notes) for (const r of n.related) if (n.id < r.id) relations.push([n.id, r.id]);
	const trails = (
		db.query("SELECT origin, CASE WHEN a=origin THEN b ELSE a END AS dest FROM clip_relations WHERE origin IS NOT NULL ORDER BY rowid").all() as {
			origin: string;
			dest: string;
		}[]
	).map(({ origin, dest }): [string, string] => [origin, dest]);
	const reasonIds = (db.query("SELECT clip_id FROM clip_works WHERE is_reason = 1").all() as { clip_id: string }[]).map((r) => r.clip_id);
	return { notes, relations, trails, reasonIds };
}

/**
 * A work's own notes (clips only; its entry's note and why are on the work page already), in reading
 * order: notes stamped with no position first (attached before you'd logged any), by date; then by
 * season and place, earliest first, with the date breaking ties.
 */
export function clipsForWork(db: Db, workId: string): ClipView[] {
	Id.parse(workId);
	const rows = db
		.query("SELECT cw.clip_id, cw.at_progress, c.created_at FROM clip_works cw JOIN clips c ON c.id = cw.clip_id WHERE cw.work_id = ?")
		.all(workId) as { clip_id: string; at_progress: string | null; created_at: string }[];
	const place = (r: (typeof rows)[number]) => {
		const s = readStamp(r.at_progress);
		return s && s.value !== null ? { season: s.season ?? 0, value: s.value } : null;
	};
	type Placed = (typeof rows)[number] & { place: { season: number; value: number } | null };
	const byPlace = (a: Placed, b: Placed) => {
		if (!a.place && !b.place) return 0;
		if (!a.place) return -1; // no position yet: first
		if (!b.place) return 1;
		return a.place.season - b.place.season || a.place.value - b.place.value;
	};
	const byDate = (a: Placed, b: Placed) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0);
	const sorted = rows.map((r) => ({ ...r, place: place(r) })).sort((a, b) => byPlace(a, b) || byDate(a, b));
	const views = clipViews(
		db,
		sorted.map((r) => r.clip_id),
		getKinds(db),
	);
	return withRelated(
		db,
		sorted.map((r) => views.get(r.clip_id)).filter((v): v is ClipView => v !== undefined),
	);
}

/**
 * A link the window asks to open, if it's really in that wall item's words (a clip, or an entry's
 * note or why: "entry_note:<entryId>"), as splitLinks reads them. Null otherwise: the core never
 * opens a URL just because the window sent one.
 */
export function linkInClip(db: Db, id: string, url: string): string | null {
	const m = /^(entry_note|entry_why):(.+)$/.exec(id);
	const body = m
		? (db.query(`SELECT ${m[1] === "entry_note" ? "note" : "why"} AS body FROM entries WHERE id = ?`).get(m[2]!) as { body: string | null } | null)?.body
		: getClipRow(db, id)?.body;
	if (!body || !/^https?:\/\//i.test(url)) return null;
	return findLinks(body).includes(url) ? url : null;
}

// --- the service the window calls (src/core/app.ts) ---------------------------------------------

export type ClipMethods = Pick<CoreApi, "listClips" | "clipsForWork" | "createClip" | "updateClip" | "deleteClip" | "undoDeleteClip" | "relateClips" | "unrelateClips" | "getClipMap">;

/**
 * The calls the window makes. Expected refusals (a missing note, a picture that isn't one) come back
 * as { ok: false, error }; anything else is a bug and throws. Undo reaches the last delete only, and
 * its snapshot (picture bytes included) stays here in the main process, never in the window.
 */
export function createClipService(ctx: ClipsCtx): ClipMethods {
	const { db } = ctx;
	let lastDelete: { token: string; snapshot: ClipSnapshot } | null = null;

	const refusal = (e: unknown): string => {
		if (e instanceof ClipError) return e.message;
		if (e instanceof ZodError) return e.issues.map((i) => i.message).join("; ");
		throw e;
	};
	const answer = (id: string) => {
		const clip = getClip(db, id);
		return clip ? { ok: true as const, clip } : { ok: false as const, error: "That note no longer exists." };
	};

	return {
		listClips: async (p) => listClips(db, p),
		clipsForWork: async (p) => clipsForWork(db, z.object({ workId: Id }).parse(p).workId),

		async createClip(p) {
			try {
				return answer(createClip(ctx, p));
			} catch (e) {
				return { ok: false, error: refusal(e) };
			}
		},

		async updateClip(p) {
			try {
				updateClip(ctx, p);
				return answer(p.id);
			} catch (e) {
				return { ok: false, error: refusal(e) };
			}
		},

		getClipMap: async () => getClipMap(db),

		async relateClips(p) {
			const { a, b } = z.object({ a: Id, b: Id }).parse(p);
			try {
				relateClips(ctx, a, b);
				return { ok: true };
			} catch (e) {
				return { ok: false, error: refusal(e) };
			}
		},

		async unrelateClips(p) {
			const { a, b } = z.object({ a: Id, b: Id }).parse(p);
			unrelateClips(db, a, b);
			return { ok: true };
		},

		async deleteClip(p) {
			const { id } = z.object({ id: Id }).parse(p);
			const snapshot = deleteClip(ctx, id);
			if (!snapshot) return { ok: false, error: "That note no longer exists." };
			lastDelete = { token: ulid(), snapshot };
			return { ok: true, undo: lastDelete.token };
		},

		async undoDeleteClip(p) {
			const { token } = z.object({ token: z.string() }).parse(p);
			const last = lastDelete;
			if (!last || last.token !== token) return { ok: false, error: "Only the last deleted note can come back." };
			try {
				restoreClip(ctx, last.snapshot);
			} catch (e) {
				return { ok: false, error: refusal(e) };
			}
			lastDelete = null;
			return answer(String(last.snapshot.clip.id));
		},
	};
}
