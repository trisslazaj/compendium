import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import m001 from "./migrations/001_init.sql" with { type: "text" };
import m002 from "./migrations/002_defaults.sql" with { type: "text" };
import m003 from "./migrations/003_work_details.sql" with { type: "text" };
import { type Db, transaction } from "./database";
import { nowIso, stampLocal, type Clock, systemClock } from "./time";

export interface Migration {
	version: number;
	name: string;
	sql: string;
}

/** Every migration, in order. Add new files here; never edit one that has shipped. */
export const MIGRATIONS: Migration[] = [
	{ version: 1, name: "001_init", sql: m001 },
	{ version: 2, name: "002_defaults", sql: m002 },
	{ version: 3, name: "003_work_details", sql: m003 },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

export class DatabaseTooNewError extends Error {
	constructor(found: number) {
		super(
			`This database is at schema version ${found}, newer than this app understands (${LATEST_SCHEMA_VERSION}). Use a newer build of Compendium.`,
		);
		this.name = "DatabaseTooNewError";
	}
}

function ensureVersionTable(db: Db) {
	db.exec(`CREATE TABLE IF NOT EXISTS schema_version (
		version    INTEGER PRIMARY KEY,
		name       TEXT NOT NULL,
		applied_at TEXT NOT NULL
	)`);
}

export function currentSchemaVersion(db: Db): number {
	ensureVersionTable(db);
	const row = db.query("SELECT MAX(version) AS v FROM schema_version").get() as { v: number | null };
	return row.v ?? 0;
}

export interface MigrateOptions {
	clock?: Clock;
	/** Called once, before the first pending migration, when the database already has data. */
	beforeMigrating?: (fromVersion: number) => void;
}

export interface MigrateResult {
	from: number;
	to: number;
	applied: string[];
}

/** Applies every pending migration, each in its own transaction. Safe to call on every launch. */
export function migrate(db: Db, opts: MigrateOptions = {}): MigrateResult {
	const clock = opts.clock ?? systemClock;
	const from = currentSchemaVersion(db);
	if (from > LATEST_SCHEMA_VERSION) throw new DatabaseTooNewError(from);

	const pending = MIGRATIONS.filter((m) => m.version > from);
	if (pending.length > 0 && from > 0) opts.beforeMigrating?.(from);

	const applied: string[] = [];
	for (const m of pending) {
		transaction(db, () => {
			db.exec(m.sql);
			db.query("INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)").run(
				m.version,
				m.name,
				nowIso(clock),
			);
		});
		applied.push(m.name);
	}
	return { from, to: currentSchemaVersion(db), applied };
}

/**
 * Writes a consistent copy of the database to snapshots/ with VACUUM INTO, then keeps only the
 * newest `keep` snapshots. Returns the new snapshot's path.
 */
export function snapshotDatabase(db: Db, dir: string, label: string, keep = 5, clock: Clock = systemClock): string {
	mkdirSync(dir, { recursive: true });
	let path = join(dir, `compendium-${stampLocal(clock)}-${label}.db`);
	for (let i = 2; existsSync(path); i++) path = join(dir, `compendium-${stampLocal(clock)}-${label}-${i}.db`);
	db.query("VACUUM INTO ?").run(path);
	// Oldest first by modification time (names alone don't order snapshots taken in the same minute).
	const snapshots = readdirSync(dir)
		.filter((f) => f.startsWith("compendium-") && f.endsWith(".db"))
		.map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
		.sort((a, b) => a.t - b.t || a.f.localeCompare(b.f));
	for (const { f } of snapshots.slice(0, Math.max(0, snapshots.length - keep))) {
		for (const suffix of ["", "-wal", "-shm"]) rmSync(join(dir, f + suffix), { force: true });
	}
	return path;
}
