// COMPENDIUM.md export, JSON backups (daily, on quit, after imports, on demand) and restore.
// See docs/SPEC.md, "Export and backup". Backups are JSON because syncing a live SQLite file can
// corrupt it; the database itself never leaves the data folder.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BackupInfo, CoreApi } from "../shared/rpc";
import { adoptLibraryKinds } from "./customKinds";
import { transaction, type Db } from "./db/database";
import { currentSchemaVersion } from "./db/migrate";
import { nowIso, stampLocal, todayLocal, type Clock } from "./db/time";
import { writeCompendiumExport } from "./export/compendium";
import { CustomKindsZ } from "./kinds";
import { getSetting } from "./settings";

export interface BackupServiceDeps {
	db: Db;
	dataDir: string;
	appVersion: string;
	clock?: Clock;
}

export interface BackupService extends Pick<CoreApi, "exportCompendium" | "backupNow" | "listBackups" | "restoreBackup"> {
	/** Writes today's backup if none exists yet (first launch of the day). Never throws. */
	maybeDailyBackup(): Promise<void>;
	/** Called from the before-quit hook. Never throws. */
	backupOnQuit(): Promise<void>;
}

export const FORMAT_VERSION = 1;
const KEEP_DAYS = 30;

/** Every table a backup holds, parents before children (insert order; delete runs in reverse). */
export const BACKUP_TABLES = ["works", "work_ids", "entries", "events", "series", "series_members", "work_links", "link_suggestions", "settings"] as const;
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

/** Writes compendium-<prefix>-YYYY-MM-DD-HHmm.json into the backup folder and returns its path. */
export function writeBackup(deps: BackupServiceDeps, prefix: "backup" | "before-restore" = "backup"): string {
	const dir = backupFolder(deps.db, deps.dataDir);
	mkdirSync(dir, { recursive: true });
	const path = join(dir, `compendium-${prefix}-${stampLocal(deps.clock)}.json`);
	writeAtomic(path, JSON.stringify(snapshot(deps.db, deps.appVersion, deps.clock), null, 1));
	copyManualCovers(deps.db, deps.dataDir, dir);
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
	return d as BackupFile;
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
		for (const t of [...BACKUP_TABLES].reverse()) db.exec(`DELETE FROM ${t}`);
		for (const t of BACKUP_TABLES) {
			// Only columns this schema has; names come from the schema, never from the file.
			const columns = new Set((db.query(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
			const statements = new Map<string, ReturnType<Db["query"]>>();
			for (const row of backup[t]) {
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
		for (const s of keep) {
			db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(s.key, s.value);
		}
		// Every kind your entries use must be a known kind afterwards; see adoptLibraryKinds.
		const invalid = adoptLibraryKinds(db);
		if (invalid.length) throw new BackupError(`The backup has works of a kind that can't exist ("${invalid[0]}").`);
	});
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

// --- the service -----------------------------------------------------------------------------

export function createBackupService(deps: BackupServiceDeps): BackupService {
	const { db } = deps;
	const dir = () => backupFolder(db, deps.dataDir);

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

		async restoreBackup(p) {
			let backup: BackupFile;
			try {
				if (typeof p?.path !== "string" || !p.path.endsWith(".json")) return { ok: false, error: "Choose a .json backup file." };
				if (statSync(p.path).size > 500 * 1024 * 1024) return { ok: false, error: "That file is too big to be a backup." };
				backup = validateBackup(JSON.parse(readFileSync(p.path, "utf8")), currentSchemaVersion(db));
			} catch (e) {
				if (e instanceof BackupError) return { ok: false, error: e.message };
				if (e instanceof SyntaxError) return { ok: false, error: "That file isn't valid JSON." };
				return { ok: false, error: `Couldn't read that backup: ${message(e)}` };
			}
			// A copy of the library as it is now, in case the restore was a mistake.
			try {
				writeBackup(deps, "before-restore");
			} catch (e) {
				return { ok: false, error: `Couldn't save a copy of the current library first, so nothing was restored (${message(e)}).` };
			}
			try {
				restoreRows(db, backup);
			} catch (e) {
				return { ok: false, error: `That backup couldn't be restored, so nothing changed: ${message(e)}` };
			}
			restoreManualCovers(p.path, deps.dataDir);
			return { ok: true };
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
