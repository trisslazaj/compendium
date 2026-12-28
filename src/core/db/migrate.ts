import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import m001 from "./migrations/001_init.sql" with { type: "text" };
import m002 from "./migrations/002_defaults.sql" with { type: "text" };
import m003 from "./migrations/003_work_details.sql" with { type: "text" };
import m004 from "./migrations/004_open_kinds.sql" with { type: "text" };
import m005 from "./migrations/005_tier_rank.sql" with { type: "text" };
import m006 from "./migrations/006_commonplace.sql" with { type: "text" };
import m007 from "./migrations/007_clip_relations.sql" with { type: "text" };
import m008 from "./migrations/008_intent.sql" with { type: "text" };
import m009 from "./migrations/009_paths.sql" with { type: "text" };
import m010 from "./migrations/010_board.sql" with { type: "text" };
import m011 from "./migrations/011_queue_to_board.sql" with { type: "text" };
import m012 from "./migrations/012_board_sides.sql" with { type: "text" };
import m013 from "./migrations/013_stacks.sql" with { type: "text" };
import { carryQueue } from "../board";
import { type Db, transaction } from "./database";
import { nowIso, stampLocal, type Clock, systemClock } from "./time";

export interface Migration {
	version: number;
	name: string;
	sql: string;
	/**
	 * Rebuilds a table that other tables point at (drop and re-create), so it must run with foreign
	 * keys off: with them on, the DROP TABLE would cascade-delete every child row.
	 */
	foreignKeysOff?: boolean;
	/** Moves rows SQL alone can't, right after the SQL and in the same transaction. */
	then?: (db: Db) => void;
}

/** Every migration, in order. Add new files here; never edit one that has shipped. */
export const MIGRATIONS: Migration[] = [
	{ version: 1, name: "001_init", sql: m001 },
	{ version: 2, name: "002_defaults", sql: m002 },
	{ version: 3, name: "003_work_details", sql: m003 },
	{ version: 4, name: "004_open_kinds", sql: m004, foreignKeysOff: true },
	{ version: 5, name: "005_tier_rank", sql: m005 },
	{ version: 6, name: "006_commonplace", sql: m006 },
	{ version: 7, name: "007_clip_relations", sql: m007 },
	{ version: 8, name: "008_intent", sql: m008 },
	{ version: 9, name: "009_paths", sql: m009 },
	{ version: 10, name: "010_board", sql: m010, then: (db) => carryQueue(db) },
	{ version: 11, name: "011_queue_to_board", sql: m011 },
	{ version: 12, name: "012_board_sides", sql: m012 },
	{ version: 13, name: "013_stacks", sql: m013 },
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
		const apply = () => {
			db.exec(m.sql);
			m.then?.(db);
			db.query("INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)").run(
				m.version,
				m.name,
				nowIso(clock),
			);
		};
		if (m.foreignKeysOff) withForeignKeysOff(db, apply);
		else transaction(db, apply);
		applied.push(m.name);
	}
	return { from, to: currentSchemaVersion(db), applied };
}

const foreignKeysOn = (db: Db) => (db.query("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys === 1;

/**
 * Runs a table-rebuild migration the way sqlite.org/lang_altertable.html prescribes: foreign keys
 * off, one transaction, PRAGMA foreign_key_check before commit, foreign keys back on. The pragma
 * is silently ignored inside a transaction, so it's switched here, outside one, and read back:
 * if it didn't take, nothing runs at all rather than risk cascading deletes.
 */
function withForeignKeysOff(db: Db, apply: () => void) {
	const wasOn = foreignKeysOn(db);
	db.exec("PRAGMA foreign_keys = OFF");
	try {
		if (foreignKeysOn(db)) throw new Error("Couldn't switch foreign keys off for a migration (is a transaction open?), so it didn't run.");
		const brokenRefs = () => db.query("PRAGMA foreign_key_check").all().length;
		transaction(db, () => {
			const before = brokenRefs(); // 0 in any library made by this app; compared so an old oddity can't block a launch
			apply();
			const after = brokenRefs();
			if (after > before) throw new Error(`The migration would break ${after - before} reference(s) between tables, so it was rolled back.`);
		});
	} finally {
		if (wasOn) db.exec("PRAGMA foreign_keys = ON");
	}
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
