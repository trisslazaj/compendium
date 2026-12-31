// COMPENDIUM.md export, JSON backups (daily, on quit, after imports, on demand), the "Export
// everything" ZIP, and restoring from either. See docs/SPEC.md, "Export and backup". Backups are
// JSON because syncing a live SQLite file can corrupt it; the database itself never leaves the data folder.
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { strFromU8, strToU8 } from "fflate";
import { isDate } from "../shared/dates";
import type { BackupInfo, CoreApi } from "../shared/rpc";
import { carryQueue, type QueuedEntry } from "./board";
import { BACKDROP_DIR, backdropFile } from "./backdrop";
import { CLIPS_DIR, isClipFileName, MAX_CLIP_IMAGE_BYTES } from "./clips";
import { isCoverFileName, makeMissingThumbnails, sniffImage } from "./covers";
import { adoptLibraryKinds } from "./customKinds";
import { transaction, type Db } from "./db/database";
import { currentSchemaVersion } from "./db/migrate";
import { nowIso, stampLocal, todayLocal, type Clock } from "./db/time";
import { ulid } from "./db/ulid";
import { writeCompendiumExport } from "./export/compendium";
import { CustomKindsZ } from "./kinds";
import { readImageHeader } from "./imageHeader";
import { getSetting } from "./settings";
import { isSafeEntryName, openZip, ZipError, ZipWriter } from "./zip";

export interface BackupServiceDeps {
	db: Db;
	dataDir: string;
	appVersion: string;
	clock?: Clock;
}

export interface BackupService extends Pick<CoreApi, "exportCompendium" | "backupNow" | "listBackups" | "restoreBackup" | "exportEverything"> {
	/** Writes today's backup if none exists yet (first launch of the day). Never throws. */
	maybeDailyBackup(): Promise<void>;
	/** Called from the before-quit hook. Never throws. */
	backupOnQuit(): Promise<void>;
}

/**
 * The backup file's own format. Still 1: a newer schema only adds tables and columns, which an older
 * app never reads (and it refuses a backup from a newer schema anyway), and older files restore here
 * with the tables they have. Clips (schema 6) added two tables and a clips/ folder, and their
 * relations (schema 7) one more table. The board (schema 10) added three, and took over from two
 * columns on entries; a file from before it has its Up next put on the board as it restores. Stacks
 * (schema 13) added one more.
 */
export const FORMAT_VERSION = 1;
const KEEP_DAYS = 30;
const MAX_BACKUP_BYTES = 500 * 1024 * 1024;

/**
 * Every table a backup holds, parents before children (insert order; delete runs in reverse). A
 * backup from before a table existed (clips before schema 6, their relations before schema 7, the board before 10) simply
 * has none of its rows.
 */
export const BACKUP_TABLES = [
	"works",
	"work_ids",
	"entries",
	"events",
	"series",
	"series_members",
	"work_links",
	"link_suggestions",
	"clips",
	"clip_works",
	"clip_relations",
	"board_bits",
	"board_nodes",
	"board_stacks",
	"board_lines",
	"settings",
] as const;
type Table = (typeof BACKUP_TABLES)[number];
type Row = Record<string, string | number | null>;

export type BackupFile = {
	format_version: number;
	schema_version: number;
	app_version: string;
	exported_at: string;
} & Record<Table, Row[]>;

/** Settings that must never leave the machine, whatever they're called. API keys live in the Keychain anyway. */
const PRIVATE_SETTING = /token|secret|password|api_?key/i;
const BACKUP_NAME = /^compendium-backup-(\d{4}-\d{2}-\d{2})-(\d{4})\.json$/;
const LISTED_NAME = /^compendium-(backup|before-restore)-\d{4}-\d{2}-\d{2}-\d{4}\.json$/;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// --- writing ---------------------------------------------------------------------------

/** Everything worth keeping, as plain rows. Works leave out the raw source payload (it can be fetched again). */
export function snapshot(db: Db, appVersion: string, clock?: Clock): BackupFile {
	const all = (sql: string) => db.query(sql).all() as Row[];
	const works = all("SELECT * FROM works ORDER BY rowid").map(({ raw: _raw, ...w }) => w);
	return {
		format_version: FORMAT_VERSION,
		schema_version: currentSchemaVersion(db),
		app_version: appVersion,
		exported_at: nowIso(clock),
		works,
		work_ids: all("SELECT * FROM work_ids ORDER BY rowid"),
		entries: all("SELECT * FROM entries ORDER BY rowid"),
		events: all("SELECT * FROM events ORDER BY rowid"),
		series: all("SELECT * FROM series ORDER BY rowid"),
		series_members: all("SELECT * FROM series_members ORDER BY rowid"),
		work_links: all("SELECT * FROM work_links ORDER BY rowid"),
		link_suggestions: all("SELECT * FROM link_suggestions ORDER BY rowid"),
		clips: all("SELECT * FROM clips ORDER BY rowid"),
		// In rowid order: the order a clip's works were attached in.
		clip_works: all("SELECT * FROM clip_works ORDER BY rowid"),
// In rowid order: the order notes were related in.
clip_relations: all("SELECT * FROM clip_relations ORDER BY rowid"),
		board_bits: all("SELECT * FROM board_bits ORDER BY rowid"),
		board_nodes: all("SELECT * FROM board_nodes ORDER BY rowid"),
		board_stacks: all("SELECT * FROM board_stacks ORDER BY node_id, position"),
		board_lines: all("SELECT * FROM board_lines ORDER BY rowid"),
		settings: all("SELECT * FROM settings ORDER BY key").filter((s) => !PRIVATE_SETTING.test(String(s.key))),
	};
}

export function backupFolder(db: Db, dataDir: string): string {
	return getSetting(db, "backup_dir") ?? join(dataDir, "backups");
}

function writeAtomic(path: string, text: string) {
	const tmp = `${path}.tmp`;
	writeFileSync(tmp, text);
	renameSync(tmp, path);
}

/**
 * Hand-made works' covers can't be downloaded again, so they're copied next to the backups in
 * covers-manual/. Best effort: a missing cover never stops a backup.
 */
function copyManualCovers(db: Db, dataDir: string, dir: string) {
	const rows = db.query("SELECT id, cover_file FROM works WHERE source = 'manual' AND cover_file IS NOT NULL").all() as { id: string; cover_file: string }[];
	for (const r of rows) {
		for (const [from, to] of [
			[join(dataDir, "covers", "full", r.cover_file), join(dir, "covers-manual", "full", r.cover_file)],
			[join(dataDir, "covers", "thumb", `${r.id}.jpg`), join(dir, "covers-manual", "thumb", `${r.id}.jpg`)],
		] as const) {
			try {
				if (!existsSync(from) || (existsSync(to) && statSync(to).size === statSync(from).size)) continue;
				mkdirSync(join(to, ".."), { recursive: true });
				copyFileSync(from, to);
			} catch {}
		}
	}
}

/**
 * Pictures in notes can't be downloaded again either, so they're copied next to the backups in
 * clips/, under the same names. Names are never reused, so a file already there is the same picture.
 * Best effort, like the covers: a missing picture never stops a backup.
 */
function copyClipImages(db: Db, dataDir: string, dir: string) {
	const rows = db.query("SELECT image_file FROM clips WHERE image_file IS NOT NULL").all() as { image_file: string }[];
	for (const { image_file: name } of rows) {
		if (!isClipFileName(name)) continue;
		const from = join(dataDir, CLIPS_DIR, name);
		const to = join(dir, CLIPS_DIR, name);
		try {
			if (!existsSync(from) || existsSync(to)) continue;
			mkdirSync(join(dir, CLIPS_DIR), { recursive: true });
			copyFileSync(from, to);
		} catch {}
	}
}

/** The picture you chose for behind Home, as named in these settings rows. */
const chosenBackdrop = (settings: Row[]) => backdropFile(settings.find((s) => s.key === "backdrop")?.value);

/** Copies it between backdrop/ in the data folder and backdrop/ beside the backups. Best effort, like the rest. */
function copyBackdrop(name: string | null, fromDir: string, toDir: string) {
	if (!name) return;
	const from = join(fromDir, BACKDROP_DIR, name);
	const to = join(toDir, BACKDROP_DIR, name);
	try {
		if (!existsSync(from) || existsSync(to)) return;
		mkdirSync(join(toDir, BACKDROP_DIR), { recursive: true });
		copyFileSync(from, to);
	} catch {}
}

/** Writes compendium-<prefix>-YYYY-MM-DD-HHmm.json into the backup folder and returns its path. */
export function writeBackup(deps: BackupServiceDeps, prefix: "backup" | "before-restore" = "backup"): string {
	const dir = backupFolder(deps.db, deps.dataDir);
	mkdirSync(dir, { recursive: true });
	const path = join(dir, `compendium-${prefix}-${stampLocal(deps.clock)}.json`);
	writeAtomic(path, JSON.stringify(snapshot(deps.db, deps.appVersion, deps.clock), null, 1));
	copyManualCovers(deps.db, deps.dataDir, dir);
	copyClipImages(deps.db, deps.dataDir, dir);
	copyBackdrop(chosenBackdrop(deps.db.query("SELECT key, value FROM settings").all() as Row[]), deps.dataDir, dir);
	return path;
}

/** Keeps the newest backup of each of the last 30 days; older days and earlier same-day copies go. */
export function pruneBackups(dir: string, clock?: Clock): string[] {
	if (!existsSync(dir)) return [];
	const today = new Date(`${todayLocal(clock)}T00:00:00`);
	const cutoff = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (KEEP_DAYS - 1));
	const cutoffDay = todayLocal(() => cutoff);
	const newestPerDay = new Map<string, string>();
	const files = readdirSync(dir).filter((f) => BACKUP_NAME.test(f)).sort();
	for (const f of files) newestPerDay.set(BACKUP_NAME.exec(f)![1]!, f); // sorted, so the last one wins
	const removed: string[] = [];
	for (const f of files) {
		const day = BACKUP_NAME.exec(f)![1]!;
		if (day < cutoffDay || newestPerDay.get(day) !== f) {
			rmSync(join(dir, f), { force: true });
			removed.push(f);
		}
	}
	return removed;
}

export function listBackupFiles(dir: string): BackupInfo[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((f) => LISTED_NAME.test(f))
		.map((f) => {
			const path = join(dir, f);
			const st = statSync(path);
			return { path, at: st.mtime.toISOString(), bytes: st.size };
		})
		.sort((a, b) => (a.path < b.path ? 1 : -1));
}

// --- restoring ---------------------------------------------------------------------------

export class BackupError extends Error {}

/** Checks a backup's shape before anything is deleted. */
export function validateBackup(data: unknown, schemaVersion: number): BackupFile {
	if (!data || typeof data !== "object" || Array.isArray(data)) throw new BackupError("That isn't a Compendium backup.");
	const d = data as Record<string, unknown>;
	if (typeof d.format_version !== "number" || !Array.isArray(d.works) || !Array.isArray(d.entries)) throw new BackupError("That isn't a Compendium backup.");
	if (d.format_version > FORMAT_VERSION || (typeof d.schema_version === "number" && d.schema_version > schemaVersion)) {
		throw new BackupError("That backup was made by a newer version of Compendium. Update the app first.");
	}
	for (const t of BACKUP_TABLES) {
		const rows = d[t] ?? [];
		if (!Array.isArray(rows)) throw new BackupError(`The backup's ${t} aren't a list.`);
		for (const r of rows) {
			if (!r || typeof r !== "object" || Array.isArray(r)) throw new BackupError(`The backup has a broken row in ${t}.`);
			for (const v of Object.values(r)) {
				if (v !== null && typeof v !== "string" && typeof v !== "number") throw new BackupError(`The backup has a broken value in ${t}.`);
			}
		}
		d[t] = rows;
	}
	// Custom kinds name what the works are, so a broken list is refused rather than half-restored.
	const customKinds = (d.settings as Row[]).find((s) => s.key === "custom_kinds");
	if (customKinds) {
		let ok = false;
		try {
			ok = CustomKindsZ.safeParse(JSON.parse(String(customKinds.value))).success;
		} catch {}
		if (!ok) throw new BackupError("The backup's custom kinds are broken.");
	}
	// A work's id and cover file name become file names in covers/, so they must be plain names.
	for (const w of d.works as Row[]) {
		if (typeof w.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(w.id) || (w.cover_file != null && !isCoverFileName(w.cover_file))) {
			throw new BackupError("The backup has a work with a broken id or cover file name.");
		}
	}
	// A clip's picture name becomes a file name in clips/, so it must be one this app makes. A clip has
	// words or a picture (the table's CHECK says so too; this says it in words, before anything changes).
	for (const c of d.clips as Row[]) {
		if (typeof c.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(c.id) || (c.image_file != null && !isClipFileName(c.image_file))) {
			throw new BackupError("The backup has a note with a broken id or picture name.");
		}
		if (!c.body && c.image_file == null) throw new BackupError("The backup has a note with neither words nor a picture.");
	}
	// Entry dates are a year, a month or a day: "2019", "2019-03" or "2019-03-04".
	for (const e of d.entries as Row[]) {
		for (const v of [e.started_on, e.finished_on]) {
			if (v != null && !isDate(v)) throw new BackupError(`The backup has an entry with a date that isn't one ("${v}").`);
		}
	}
	return d as BackupFile;
}

/** Up next in a backup from schema 8 or 9, where it was two columns on each entry. */
function oldQueue(backup: BackupFile): QueuedEntry[] {
	const kinds = new Map(backup.works.map((w) => [w.id, String(w.kind)]));
	return backup.entries
		.filter((e) => e.status === "backlog" && typeof e.queue_rank === "number")
		.map((e) => ({ id: String(e.id), kind: kinds.get(e.work_id!) ?? "", rank: Number(e.queue_rank), path: e.queue_path == null ? null : String(e.queue_path) }));
}

/**
 * Replaces the library with a backup's rows, in one transaction: either all of it lands or none.
 * The database stays open and cover files stay on disk. Your backup folder choice is kept.
 */
export function restoreRows(db: Db, backup: BackupFile): void {
	transaction(db, () => {
		// This Mac's own settings survive: the backup folder, and anything private a backup never holds.
		const keep = (db.query("SELECT key, value FROM settings").all() as { key: string; value: string }[]).filter(
			(s) => s.key === "backup_dir" || PRIVATE_SETTING.test(s.key),
		);
		// The spec restores into a fresh database, so imports waiting for review in the library being
		// replaced go too (the copy set aside keeps them). Caches stay: they aren't anyone's library.
		db.exec("DELETE FROM import_items");
		db.exec("DELETE FROM import_sessions");
		for (const t of [...BACKUP_TABLES].reverse()) db.exec(`DELETE FROM ${t}`);
		for (const t of BACKUP_TABLES) {
			// Only columns this schema has; names come from the schema, never from the file.
			const columns = new Set((db.query(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
			const statements = new Map<string, ReturnType<Db["query"]>>();
			for (const row of backup[t]) {
				// The backup folder is this Mac's choice, never the file's: another Mac's (or the dev
				// build's) would point two libraries at one folder, pruning each other's backups.
				if (t === "settings" && row.key === "backup_dir") continue;
				// Schema 10 and 11 had words in two sizes and big area names; now it's a number, as in migration 012.
				if (t === "board_bits" && "big" in row && (row.big === 1 || row.kind === "area")) row.size ??= 34;
				// Before schema 13, every series was one you made.
				if (t === "series_members") row.by_hand ??= 1;
				const cols = Object.keys(row).filter((c) => columns.has(c));
				if (!cols.length) continue;
				const sql = `INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
				let stmt = statements.get(sql);
				if (!stmt) {
					stmt = db.query(sql);
					statements.set(sql, stmt);
				}
				stmt.run(...(cols.map((c) => row[c] ?? null) as (string | number | null)[]));
			}
		}
		if (!backup.board_nodes.length) carryQueue(db, oldQueue(backup));
		for (const s of keep) {
			db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(s.key, s.value);
		}
		// Every kind your entries use must be a known kind afterwards; see adoptLibraryKinds.
		const invalid = adoptLibraryKinds(db);
		if (invalid.length) throw new BackupError(`The backup has works of a kind that can't exist ("${invalid[0]}").`);
	});
}

/** Copies the pictures this backup's notes use from clips/ beside it into the data folder, where they're missing. */
function restoreClipImages(backupPath: string, dataDir: string, backup: BackupFile) {
	const from = join(backupPath, "..", CLIPS_DIR);
	if (!existsSync(from)) return;
	const to = join(dataDir, CLIPS_DIR);
	for (const c of backup.clips) {
		const name = c.image_file;
		if (!isClipFileName(name) || existsSync(join(to, name)) || !existsSync(join(from, name))) continue;
		try {
			mkdirSync(to, { recursive: true });
			copyFileSync(join(from, name), join(to, name));
		} catch {}
	}
}

/** Copies hand-made covers saved beside a backup back into the data folder, where they're missing. */
function restoreManualCovers(backupPath: string, dataDir: string) {
	const src = join(backupPath, "..", "covers-manual");
	for (const sub of ["full", "thumb"]) {
		const from = join(src, sub);
		if (!existsSync(from)) continue;
		const to = join(dataDir, "covers", sub);
		try {
			mkdirSync(to, { recursive: true });
			for (const f of readdirSync(from)) if (!existsSync(join(to, f))) copyFileSync(join(from, f), join(to, f));
		} catch {}
	}
}

/**
 * Keeps the database as it is now beside the live one, as compendium.db.bak-<timestamp> (the spec's
 * "moves the current DB aside"). It's a copy made with VACUUM INTO rather than a move: the open
 * database stays in use, and the restore replaces its rows in one transaction, which is what makes
 * a failed restore change nothing. Never pruned: it may be the only copy of a library you replaced.
 */
export function setAsideDatabase(deps: BackupServiceDeps): string {
	const stamp = stampLocal(deps.clock);
	let path = join(deps.dataDir, `compendium.db.bak-${stamp}`);
	for (let i = 2; existsSync(path); i++) path = join(deps.dataDir, `compendium.db.bak-${stamp}-${i}`);
	mkdirSync(deps.dataDir, { recursive: true });
	deps.db.query("VACUUM INTO ?").run(path);
	return path;
}

function readJsonBackup(path: string, schemaVersion: number): BackupFile {
	if (statSync(path).size > MAX_BACKUP_BYTES) throw new BackupError("That file is too big to be a backup.");
	return validateBackup(JSON.parse(readFileSync(path, "utf8")), schemaVersion);
}

// --- export everything -----------------------------------------------------------------------
// One ZIP for moving to another Mac (spec: "Moving to a new Mac"):
//   compendium-backup.json        the full JSON backup, the same file a daily backup is
//   covers/full/<work id>.<ext>   every cover the library uses, as downloaded
//   covers/thumb/<work id>.jpg    and its thumbnail, so a restore works offline straight away
//   clips/<name>                  every picture in a note (schema 6 and later)
//   backdrop/<name>               the picture you chose for behind Home, if you did
// Never secrets (snapshot leaves them out), the API cache or the search image cache.

export const BACKUP_IN_ZIP = "compendium-backup.json";
const MAX_COVER_BYTES = 50 * 1024 * 1024;
const COVER_IN_ZIP = /^covers\/(full|thumb)\/([^/]+)$/;
const CLIP_IN_ZIP = /^clips\/([^/]+)$/;

/**
 * Writes compendium-export-YYYY-MM-DD.zip into the folder (…-2, …-3 when the name is taken) and
 * returns its path. Covers and pictures are read one at a time, so memory stays flat however many
 * there are. `missing` counts covers and pictures that weren't on disk.
 */
export async function writeExport(deps: BackupServiceDeps, folder: string): Promise<{ path: string; covers: number; images: number; missing: number }> {
	const day = todayLocal(deps.clock);
	let path = join(folder, `compendium-export-${day}.zip`);
	for (let i = 2; existsSync(path); i++) path = join(folder, `compendium-export-${day}-${i}.zip`);
	// Written under a temporary name and renamed when complete, so a half-written export never looks finished.
	const tmp = `${path}.tmp`;
	const fd = openSync(tmp, "w");
	let open = true;
	try {
		const zip = new ZipWriter(fd);
		zip.add(BACKUP_IN_ZIP, strToU8(JSON.stringify(snapshot(deps.db, deps.appVersion, deps.clock), null, 1)), true);
		let covers = 0;
		let missing = 0;
		const rows = deps.db.query("SELECT id, cover_file FROM works WHERE cover_file IS NOT NULL ORDER BY rowid").all() as { id: string; cover_file: string }[];
		for (const r of rows) {
			const thumbName = `${r.id}.jpg`;
			const full = join(deps.dataDir, "covers", "full", r.cover_file);
			if (!isCoverFileName(r.cover_file) || !isCoverFileName(thumbName) || !existsSync(full)) {
				missing++;
				continue;
			}
			zip.add(`covers/full/${r.cover_file}`, await Bun.file(full).bytes(), false);
			covers++;
			const thumb = join(deps.dataDir, "covers", "thumb", thumbName);
			if (existsSync(thumb)) zip.add(`covers/thumb/${thumbName}`, await Bun.file(thumb).bytes(), false);
		}
		let images = 0;
		const clips = deps.db.query("SELECT image_file FROM clips WHERE image_file IS NOT NULL ORDER BY rowid").all() as { image_file: string }[];
		for (const { image_file: name } of clips) {
			const file = join(deps.dataDir, CLIPS_DIR, name);
			if (!isClipFileName(name) || !existsSync(file)) {
				missing++;
				continue;
			}
			zip.add(`${CLIPS_DIR}/${name}`, await Bun.file(file).bytes(), false);
			images++;
		}
		const backdrop = chosenBackdrop(deps.db.query("SELECT key, value FROM settings").all() as Row[]);
		if (backdrop) {
			const file = join(deps.dataDir, BACKDROP_DIR, backdrop);
			if (existsSync(file)) zip.add(`${BACKDROP_DIR}/${backdrop}`, await Bun.file(file).bytes(), false);
			else missing++;
		}
		zip.end();
		closeSync(fd);
		open = false;
		renameSync(tmp, path);
		return { path, covers, images, missing };
	} catch (e) {
		if (open) closeSync(fd);
		rmSync(tmp, { force: true });
		throw e;
	}
}

/**
 * Reads an export ZIP without touching the library: refuses the whole file if any name in it could
 * point outside it, reads and checks the backup, then unpacks the covers that backup's works use
 * into a staging folder in the data folder (tmp/restore-…), ready to be moved into place.
 */
async function readExport(path: string, dataDir: string, schemaVersion: number): Promise<{ backup: BackupFile; staging: string }> {
	const zip = openZip(path);
	// A restore cut short (the app quit halfway) leaves its staging folder behind; only one runs at a time.
	const tmpDir = join(dataDir, "tmp");
	if (existsSync(tmpDir)) for (const f of readdirSync(tmpDir)) if (f.startsWith("restore-")) rmSync(join(tmpDir, f), { recursive: true, force: true });
	const staging = join(tmpDir, `restore-${ulid()}`);
	try {
		const unsafe = zip.entries.find((e) => !isSafeEntryName(e.name));
		if (unsafe) throw new BackupError(`That ZIP has a file named “${unsafe.name}” that points outside it, so it was refused.`);
		const json = zip.entries.find((e) => e.name === BACKUP_IN_ZIP);
		if (!json) throw new BackupError("That ZIP has no Compendium backup in it.");
		const backup = validateBackup(JSON.parse(strFromU8(zip.read(json, MAX_BACKUP_BYTES))), schemaVersion);

		// Only covers this backup's works use, by names validateBackup has already checked.
		const wanted = { full: new Set<string>(), thumb: new Set<string>() };
		for (const w of backup.works) {
			if (typeof w.cover_file !== "string") continue;
			wanted.full.add(w.cover_file);
			wanted.thumb.add(`${w.id}.jpg`);
		}
		for (const e of zip.entries) {
			const m = COVER_IN_ZIP.exec(e.name);
			const sub = m?.[1] as "full" | "thumb" | undefined;
			if (!m || !sub || !wanted[sub].has(m[2]!)) continue;
			const bytes = zip.read(e, MAX_COVER_BYTES);
			if (!sniffImage(bytes)) continue; // not an image after all: that work downloads its cover again
			mkdirSync(join(staging, sub), { recursive: true });
			await Bun.write(join(staging, sub, m[2]!), bytes);
		}
		// Pictures in notes: only names this backup's notes use (validateBackup checked them), and only
		// real PNG, JPEG, WebP or GIF files, as when a note is made.
		const pictures = new Set(backup.clips.map((c) => c.image_file).filter(isClipFileName));
		for (const e of zip.entries) {
			const name = CLIP_IN_ZIP.exec(e.name)?.[1];
			if (!name || !pictures.has(name)) continue;
			const bytes = zip.read(e, MAX_CLIP_IMAGE_BYTES);
			if (!readImageHeader(bytes)) continue; // not a picture after all: that note shows without one
			mkdirSync(join(staging, CLIPS_DIR), { recursive: true });
			await Bun.write(join(staging, CLIPS_DIR, name), bytes);
		}
		const backdrop = chosenBackdrop(backup.settings);
		const picture = backdrop && zip.entries.find((e) => e.name === `${BACKDROP_DIR}/${backdrop}`);
		if (picture) {
			const bytes = zip.read(picture, MAX_COVER_BYTES);
			if (sniffImage(bytes)?.ext === "jpg") {
				mkdirSync(join(staging, BACKDROP_DIR), { recursive: true });
				await Bun.write(join(staging, BACKDROP_DIR, backdrop), bytes);
			}
		}
		return { backup, staging };
	} catch (e) {
		rmSync(staging, { recursive: true, force: true });
		throw e;
	} finally {
		zip.close();
	}
}

/** Moves unpacked covers into covers/ (replacing a work's earlier cover, whose extension may differ), and pictures into clips/ and backdrop/. */
function placeCovers(staging: string, dataDir: string) {
	for (const dir of [CLIPS_DIR, BACKDROP_DIR]) {
		const from = join(staging, dir);
		if (!existsSync(from)) continue;
		mkdirSync(join(dataDir, dir), { recursive: true });
		for (const f of readdirSync(from)) renameSync(join(from, f), join(dataDir, dir, f));
	}
	for (const sub of ["full", "thumb"] as const) {
		const from = join(staging, sub);
		if (!existsSync(from)) continue;
		const to = join(dataDir, "covers", sub);
		mkdirSync(to, { recursive: true });
		// Work id → its files already in covers/full, so an old cover.png can't linger beside the new cover.jpg.
		const earlier = new Map<string, string[]>();
		if (sub === "full") {
			for (const f of readdirSync(to)) {
				const id = f.split(".")[0]!;
				earlier.set(id, [...(earlier.get(id) ?? []), f]);
			}
		}
		for (const f of readdirSync(from)) {
			for (const old of earlier.get(f.split(".")[0]!) ?? []) if (old !== f) rmSync(join(to, old), { force: true });
			renameSync(join(from, f), join(to, f));
		}
	}
	rmSync(staging, { recursive: true, force: true });
}

// --- the service -----------------------------------------------------------------------------

export function createBackupService(deps: BackupServiceDeps): BackupService {
	const { db } = deps;
	const dir = () => backupFolder(db, deps.dataDir);
	// One export or restore at a time: a second click while a big one runs gets a sentence, not a race.
	let busy = false;

	const backupNow = async () => {
		try {
			const path = writeBackup(deps);
			pruneBackups(dir(), deps.clock);
			return { ok: true as const, path };
		} catch (e) {
			return { ok: false as const, error: `Couldn't write the backup: ${message(e)}` };
		}
	};

	return {
		async exportCompendium() {
			try {
				return { ok: true, path: writeCompendiumExport(db, deps.dataDir) };
			} catch (e) {
				return { ok: false, error: `Couldn't write the export: ${message(e)}` };
			}
		},

		backupNow,

		async listBackups() {
			try {
				return listBackupFiles(dir());
			} catch {
				return [];
			}
		},

		async exportEverything(p) {
			const folder = typeof p?.folder === "string" ? p.folder : "";
			if (!isAbsolute(folder) || !existsSync(folder) || !statSync(folder).isDirectory()) return { ok: false, error: "Choose a folder to export to." };
			if (busy) return { ok: false, error: "An export or restore is still running." };
			busy = true;
			try {
				return { ok: true, ...(await writeExport(deps, folder)) };
			} catch (e) {
				return { ok: false, error: e instanceof ZipError ? e.message : `Couldn't write the export: ${message(e)}` };
			} finally {
				busy = false;
			}
		},

		/**
		 * Restores a JSON backup or an export ZIP (spec: "Restore"). The file is read and checked in full
		 * first; then the library as it is now is kept, the rows are replaced in one transaction, and the
		 * covers come back. Anything that fails before the transaction commits leaves the library as it was.
		 * After a JSON backup, covers that aren't on disk download in the background (see app.ts).
		 */
		async restoreBackup(p) {
			const path = typeof p?.path === "string" ? p.path : "";
			const kind = /\.zip$/i.test(path) ? "zip" : /\.json$/i.test(path) ? "json" : null;
			if (!kind) return { ok: false, error: "Choose a .json backup or an export .zip." };
			if (busy) return { ok: false, error: "An export or restore is still running." };
			busy = true;
			let staging: string | null = null;
			const fail = (error: string) => {
				if (staging) rmSync(staging, { recursive: true, force: true });
				return { ok: false as const, error };
			};
			try {
				// 1. Read and check everything: the backup, every name in a ZIP, every cover's checksum.
				let backup: BackupFile;
				try {
					if (kind === "zip") ({ backup, staging } = await readExport(path, deps.dataDir, currentSchemaVersion(db)));
					else backup = readJsonBackup(path, currentSchemaVersion(db));
				} catch (e) {
					if (e instanceof BackupError || e instanceof ZipError) return fail(e.message);
					if (e instanceof SyntaxError) return fail(kind === "zip" ? "The backup in that ZIP isn't valid JSON." : "That file isn't valid JSON.");
					return fail(`Couldn't read that ${kind === "zip" ? "ZIP" : "backup"}: ${message(e)}`);
				}
				// 2. Keep the library as it is now, twice: a JSON backup (listed under Restore, so a mistake
				//    is one click to undo) and a copy of the database file itself.
				try {
					writeBackup(deps, "before-restore");
					setAsideDatabase(deps);
				} catch (e) {
					return fail(`Couldn't save a copy of the current library first, so nothing was restored (${message(e)}).`);
				}
				// 3. Every row, in one transaction: all of it lands or none of it.
				try {
					restoreRows(db, backup);
				} catch (e) {
					return fail(`That backup couldn't be restored, so nothing changed: ${message(e)}`);
				}
				// 4. Covers and pictures: a ZIP brings them all; beside a JSON backup there are only the
				//    hand-made covers and the pictures in notes. Files the old library used stay on disk
				//    (the compendium.db.bak copy still points at them).
				try {
					if (staging) placeCovers(staging, deps.dataDir);
					else {
						restoreManualCovers(path, deps.dataDir);
						restoreClipImages(path, deps.dataDir, backup);
						copyBackdrop(chosenBackdrop(backup.settings), join(path, ".."), deps.dataDir);
					}
				} catch (e) {
					console.error("[backup] restored, but couldn't put every cover in place:", e);
				}
				// 5. Thumbnails for any full-size cover that came without one.
				await makeMissingThumbnails(deps);
				return { ok: true };
			} finally {
				busy = false;
			}
		},

		async maybeDailyBackup() {
			try {
				const today = todayLocal(deps.clock);
				const d = dir();
				const hasToday = existsSync(d) && readdirSync(d).some((f) => BACKUP_NAME.exec(f)?.[1] === today);
				if (!hasToday) await backupNow();
			} catch (e) {
				console.error("[backup] daily backup failed:", e);
			}
		},

		async backupOnQuit() {
			try {
				const r = await backupNow();
				if (!r.ok) console.error("[backup]", r.error);
			} catch (e) {
				console.error("[backup] backup on quit failed:", e);
			}
		},
	};
}
