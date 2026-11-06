import { Database } from "bun:sqlite";

export type Db = Database;

/** The trigram tokenizer's remove_diacritics option needs SQLite 3.45. macOS 26 ships 3.51. */
export const MIN_SQLITE_VERSION = "3.45.0";

export class SqliteUnsupportedError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "SqliteUnsupportedError";
	}
}

export function compareVersions(a: string, b: string): number {
	const pa = a.split(".").map(Number);
	const pb = b.split(".").map(Number);
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const d = (pa[i] ?? 0) - (pb[i] ?? 0);
		if (d !== 0) return Math.sign(d);
	}
	return 0;
}

export interface SqliteInfo {
	version: string;
	fts5: boolean;
	trigram: boolean;
}

export function inspectSqlite(db: Db): SqliteInfo {
	const version = (db.query("SELECT sqlite_version() AS v").get() as { v: string }).v;
	const options = (db.query("PRAGMA compile_options").all() as { compile_options: string }[]).map(
		(r) => r.compile_options,
	);
	const fts5 = options.includes("ENABLE_FTS5");
	let trigram = false;
	if (fts5) {
		try {
			db.exec("CREATE VIRTUAL TABLE temp.__trigram_probe USING fts5(x, tokenize = 'trigram remove_diacritics 1')");
			db.exec("DROP TABLE temp.__trigram_probe");
			trigram = true;
		} catch {
			trigram = false;
		}
	}
	return { version, fts5, trigram };
}

/** Throws SqliteUnsupportedError if this SQLite can't run Compendium's schema. */
export function assertSqliteSupported(info: SqliteInfo): void {
	if (compareVersions(info.version, MIN_SQLITE_VERSION) < 0) {
		throw new SqliteUnsupportedError(
			`Compendium needs SQLite ${MIN_SQLITE_VERSION} or newer; this Mac has ${info.version}. Update macOS to fix this.`,
		);
	}
	if (!info.fts5 || !info.trigram) {
		throw new SqliteUnsupportedError("This Mac's SQLite is missing full-text search (FTS5 with the trigram tokenizer).");
	}
}

/**
 * Opens (creating if needed) the database with Compendium's connection settings:
 * foreign keys on, WAL journal, 5 s busy timeout. Throws if SQLite is too old.
 */
export function openDatabase(path: string): Db {
	const db = new Database(path, { create: true, strict: true });
	try {
		if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
		db.exec("PRAGMA foreign_keys = ON");
		db.exec("PRAGMA busy_timeout = 5000");
		assertSqliteSupported(inspectSqlite(db));
	} catch (e) {
		db.close();
		throw e;
	}
	return db;
}

/**
 * Runs fn inside one write transaction (BEGIN IMMEDIATE). Commits if fn returns, rolls back if it
 * throws. Nested calls become savepoints. fn must be synchronous: bun:sqlite is synchronous, and
 * awaiting inside a transaction would let other writes interleave.
 */
export function transaction<T>(db: Db, fn: () => T): T {
	return db.transaction(fn).immediate();
}
