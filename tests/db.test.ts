import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	assertSqliteSupported,
	compareVersions,
	inspectSqlite,
	openDatabase,
	SqliteUnsupportedError,
	transaction,
	type Db,
} from "../src/core/db/database";
import {
	DatabaseTooNewError,
	LATEST_SCHEMA_VERSION,
	MIGRATIONS,
	migrate,
	snapshotDatabase,
} from "../src/core/db/migrate";
import { getSetting, setSetting } from "../src/core/settings";
import { ulid } from "../src/core/db/ulid";

const freshDb = (): Db => {
	const db = openDatabase(":memory:");
	migrate(db);
	return db;
};

const NOW = "2026-11-06T12:00:00.000Z";
function insertWork(db: Db, overrides: Record<string, unknown> = {}) {
	const work = {
		id: ulid(),
		kind: "manga",
		title: "Chainsaw Man",
		alt_titles: JSON.stringify(["Chensō Man", "チェンソーマン"]),
		creators: JSON.stringify([{ name: "Tatsuki Fujimoto", role: "author" }]),
		source: "manual",
		source_id: null,
		created_at: NOW,
		updated_at: NOW,
		...overrides,
	};
	db.query(
		`INSERT INTO works (id, kind, title, alt_titles, creators, source, source_id, created_at, updated_at)
		 VALUES ($id, $kind, $title, $alt_titles, $creators, $source, $source_id, $created_at, $updated_at)`,
	).run(work);
	return work.id as string;
}
const search = (db: Db, q: string) =>
	(db.query("SELECT work_id FROM works_fts WHERE works_fts MATCH ?").all(q) as { work_id: string }[]).map((r) => r.work_id);

describe("SQLite", () => {
	test("this Mac's SQLite is supported (3.45+, FTS5 trigram)", () => {
		const db = openDatabase(":memory:");
		const info = inspectSqlite(db);
		expect(compareVersions(info.version, "3.45.0")).toBeGreaterThanOrEqual(0);
		expect(info.fts5).toBe(true);
		expect(info.trigram).toBe(true);
	});

	test("too-old or FTS-less SQLite is rejected with a clear error", () => {
		expect(() => assertSqliteSupported({ version: "3.44.2", fts5: true, trigram: true })).toThrow(SqliteUnsupportedError);
		expect(() => assertSqliteSupported({ version: "3.51.0", fts5: false, trigram: false })).toThrow(SqliteUnsupportedError);
		expect(() => assertSqliteSupported({ version: "3.45.0", fts5: true, trigram: true })).not.toThrow();
	});

	test("compareVersions", () => {
		expect(compareVersions("3.51.0", "3.45.0")).toBe(1);
		expect(compareVersions("3.45", "3.45.0")).toBe(0);
		expect(compareVersions("3.9.9", "3.10.0")).toBe(-1);
	});

	test("connection settings: foreign keys on, WAL for files", () => {
		const dir = mkdtempSync(join(tmpdir(), "compendium-test-"));
		try {
			const db = openDatabase(join(dir, "t.db"));
			expect((db.query("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys).toBe(1);
			expect((db.query("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode).toBe("wal");
			expect((db.query("PRAGMA busy_timeout").get() as { timeout: number }).timeout).toBe(5000);
			db.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("migrations", () => {
	test("apply cleanly to an empty database and create the full schema", () => {
		const db = openDatabase(":memory:");
		const r = migrate(db);
		expect(r).toEqual({
			from: 0,
			to: LATEST_SCHEMA_VERSION,
			applied: ["001_init", "002_defaults", "003_work_details", "004_open_kinds", "005_tier_rank", "006_commonplace", "007_clip_relations", "008_intent", "009_paths", "010_board", "011_queue_to_board", "012_board_sides", "013_stacks"],
		});
		expect(LATEST_SCHEMA_VERSION).toBe(13);
		expect((db.query("PRAGMA table_info(entries)").all() as { name: string; type: string }[]).find((c) => c.name === "tier_rank")).toMatchObject({ type: "REAL" });
		const tables = (db.query("SELECT name FROM sqlite_master WHERE type IN ('table') ORDER BY name").all() as { name: string }[])
			.map((t) => t.name)
			.filter((n) => !n.startsWith("works_fts_") && !n.startsWith("clips_fts_") && !n.startsWith("sqlite_"));
		expect(tables).toEqual([
			"api_cache",
			"board_bits",
			"board_lines",
			"board_nodes",
			"board_stacks",
			"clip_relations",
			"clip_works",
			"clips",
			"clips_fts",
			"entries",
			"events",
			"img_cache",
			"import_items",
			"import_sessions",
			"link_suggestions",
			"schema_version",
			"series",
			"series_members",
			"settings",
			"work_ids",
			"work_links",
			"works",
			"works_fts",
		]);
		const triggers = (db.query("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all() as { name: string }[]).map(
			(t) => t.name,
		);
		expect(triggers).toEqual(["clip_relations_clip_ad", "clip_relations_entry_ad", "clips_fts_ad", "clips_fts_ai", "clips_fts_au", "works_fts_ad", "works_fts_ai", "works_fts_au"]);
	});

	test("running again is a no-op", () => {
		const db = freshDb();
		expect(migrate(db)).toEqual({ from: LATEST_SCHEMA_VERSION, to: LATEST_SCHEMA_VERSION, applied: [] });
	});

	test("a database from a newer app version is refused", () => {
		const db = freshDb();
		db.query("INSERT INTO schema_version (version, name, applied_at) VALUES (999, 'future', ?)").run(NOW);
		expect(() => migrate(db)).toThrow(DatabaseTooNewError);
	});

	test("default settings are seeded and validate", () => {
		const db = freshDb();
		const tiers = getSetting(db, "tiers");
		expect(tiers.map((t) => t.rating)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2]);
		expect(tiers[0]!.label).toBe("changed something in me");
		expect(tiers[2]!.label).toBe("excellent at what it's trying to be");
		const groups = getSetting(db, "medium_groups");
		expect(groups.map((g) => g.name)).toEqual(["Manga & Anime", "Light & Web Novels", "Books", "Shows", "Movies", "Games", "Music"]);
		expect(groups.flatMap((g): string[] => g.kinds).sort()).toEqual(
			["album", "anime", "book", "comic", "game", "light_novel", "manga", "manhua", "manhwa", "movie", "show", "web_novel"].sort(),
		);
		expect(getSetting(db, "aliases").JJBA).toBe("JoJo's Bizarre Adventure");
		expect(getSetting(db, "palette_prefixes").mu).toBe("manhua");
		expect(getSetting(db, "theme")).toBe("dark");
		expect(getSetting(db, "backup_dir")).toBeNull();
	});

	test("defaults never overwrite a changed setting", () => {
		const db = freshDb();
		setSetting(db, "theme", "light");
		db.exec(MIGRATIONS.find((m) => m.name === "002_defaults")!.sql); // re-run the defaults
		expect(getSetting(db, "theme")).toBe("light");
	});

	test("snapshot before migrating writes a real copy and keeps the newest 5", () => {
		const dir = mkdtempSync(join(tmpdir(), "compendium-snap-"));
		try {
			const db = openDatabase(join(dir, "compendium.db"));
			migrate(db);
			insertWork(db);
			// Pretend 007 is new: undo it and forget it, so the next migrate() has something to apply.
			db.exec("DROP TABLE board_stacks; ALTER TABLE series DROP COLUMN stacked; ALTER TABLE series_members DROP COLUMN by_hand; ALTER TABLE series_members DROP COLUMN set_name; ALTER TABLE works DROP COLUMN series_at;");
			db.exec("DROP TABLE board_lines; DROP TABLE board_nodes; DROP TABLE board_bits; DROP INDEX one_reason_per_work; ALTER TABLE clip_works DROP COLUMN is_reason;");
			db.exec("DROP TRIGGER clip_relations_clip_ad; DROP TRIGGER clip_relations_entry_ad; DROP TABLE clip_relations;");
			db.exec("DELETE FROM schema_version WHERE version >= 7");
			let snap: string | null = null;
			migrate(db, { beforeMigrating: (from) => (snap = snapshotDatabase(db, join(dir, "snapshots"), `before-v${from}`)) });
			expect(snap).not.toBeNull();
			// Open the snapshot read-only: a snapshot must never be modified.
			const copy = new Database(snap!, { readonly: true });
			expect((copy.query("SELECT COUNT(*) AS n FROM works").get() as { n: number }).n).toBe(1);
			expect((copy.query("SELECT MAX(version) AS v FROM schema_version").get() as { v: number }).v).toBe(6);
			copy.close();
			for (let i = 0; i < 6; i++) {
				snapshotDatabase(db, join(dir, "snapshots"), `t${i}`);
				Bun.sleepSync(5); // distinct modification times
			}
			const left = readdirSync(join(dir, "snapshots")).sort();
			expect(left.length).toBe(5);
			expect(left.some((f) => f.includes("before-v6"))).toBe(false); // the oldest went first
			expect(left.some((f) => f.includes("-t5"))).toBe(true); // the newest stayed
			db.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("no snapshot for a brand-new database", () => {
		const db = openDatabase(":memory:");
		let called = false;
		migrate(db, { beforeMigrating: () => (called = true) });
		expect(called).toBe(false);
	});
});

describe("full-text search stays in sync with works", () => {
	test("insert indexes title, alt titles and creator names", () => {
		const db = freshDb();
		const id = insertWork(db);
		expect(search(db, "saw")).toEqual([id]); // substring of the title
		expect(search(db, "chenso")).toEqual([id]); // alt title, accent-insensitive
		expect(search(db, "チェンソー")).toEqual([id]); // native title
		expect(search(db, "fujimoto")).toEqual([id]); // creator name
	});

	test("JSON keys are not indexed", () => {
		const db = freshDb();
		insertWork(db);
		expect(search(db, "author")).toEqual([]);
		expect(search(db, "name")).toEqual([]);
		expect(search(db, "role")).toEqual([]);
	});

	test("update re-indexes, delete removes", () => {
		const db = freshDb();
		const id = insertWork(db);
		db.query("UPDATE works SET title = 'Vagabond', alt_titles = '[]' WHERE id = ?").run(id);
		expect(search(db, "saw")).toEqual([]);
		expect(search(db, "agabon")).toEqual([id]);
		db.query("DELETE FROM works WHERE id = ?").run(id);
		expect(search(db, "agabon")).toEqual([]);
		expect((db.query("SELECT COUNT(*) AS n FROM works_fts").get() as { n: number }).n).toBe(0);
	});
});

describe("transactions", () => {
	test("commit on success", () => {
		const db = freshDb();
		transaction(db, () => {
			insertWork(db);
			insertWork(db, { title: "Berserk" });
		});
		expect((db.query("SELECT COUNT(*) AS n FROM works").get() as { n: number }).n).toBe(2);
	});

	test("roll back everything if anything throws", () => {
		const db = freshDb();
		expect(() =>
			transaction(db, () => {
				insertWork(db);
				throw new Error("boom");
			}),
		).toThrow("boom");
		expect((db.query("SELECT COUNT(*) AS n FROM works").get() as { n: number }).n).toBe(0);
		expect(search(db, "saw")).toEqual([]); // the FTS trigger's write rolled back too
	});

	test("constraint failures roll back the whole transaction", () => {
		const db = freshDb();
		expect(() =>
			transaction(db, () => {
				insertWork(db);
				insertWork(db, { title: null }); // NOT NULL constraint
			}),
		).toThrow();
		expect((db.query("SELECT COUNT(*) AS n FROM works").get() as { n: number }).n).toBe(0);
	});
});

describe("schema rules", () => {
	const entry = (db: Db, workId: string, extra: Record<string, unknown> = {}) =>
		db
			.query(
				`INSERT INTO entries (id, work_id, status, rating, status_changed_at, created_at, updated_at)
				 VALUES ($id, $work_id, $status, $rating, $t, $t, $t)`,
			)
			.run({ id: ulid(), work_id: workId, status: "completed", rating: null, t: NOW, ...extra });

	test("one entry per work", () => {
		const db = freshDb();
		const id = insertWork(db);
		entry(db, id);
		expect(() => entry(db, id)).toThrow();
	});

	test("ratings are 2–10 half-stars", () => {
		const db = freshDb();
		expect(() => entry(db, insertWork(db), { rating: 1 })).toThrow();
		expect(() => entry(db, insertWork(db), { rating: 11 })).toThrow();
		expect(() => entry(db, insertWork(db), { rating: 9 })).not.toThrow();
	});

	test("foreign keys are enforced and deletes cascade to entries and events", () => {
		const db = freshDb();
		expect(() => entry(db, "no-such-work")).toThrow();
		const id = insertWork(db);
		entry(db, id);
		const entryId = (db.query("SELECT id FROM entries").get() as { id: string }).id;
		db.query("INSERT INTO events (id, entry_id, type, to_value, at) VALUES (?, ?, 'created', '{}', ?)").run(ulid(), entryId, NOW);
		db.query("DELETE FROM works WHERE id = ?").run(id);
		expect((db.query("SELECT COUNT(*) AS n FROM entries").get() as { n: number }).n).toBe(0);
		expect((db.query("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n).toBe(0);
	});

	test("TMDB movie and TV ids can't collide once namespaced", () => {
		const db = freshDb();
		insertWork(db, { kind: "movie", source: "tmdb", source_id: "movie:1399", title: "A" });
		expect(() => insertWork(db, { kind: "show", source: "tmdb", source_id: "tv:1399", title: "B" })).not.toThrow();
		expect(() => insertWork(db, { kind: "show", source: "tmdb", source_id: "tv:1399", title: "C" })).toThrow();
	});
});
