import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore, type Shell } from "../src/core/app";
import { createBackupService, snapshot } from "../src/core/backup";
import { getKinds } from "../src/core/customKinds";
import { openDatabase, transaction, type Db } from "../src/core/db/database";
import { currentSchemaVersion, migrate, MIGRATIONS } from "../src/core/db/migrate";
import { nowIso } from "../src/core/db/time";
import { ulid } from "../src/core/db/ulid";
import * as entries from "../src/core/entries";
import { renderCompendium } from "../src/core/export/compendium";
import { createImportService } from "../src/core/import/service";
import { UnknownKindError } from "../src/core/kinds";
import { getSetting, setSetting } from "../src/core/settings";
import type { SourceService } from "../src/core/sources/service";
import { insertManualWork } from "../src/core/works";
import { BUILTIN_KINDS, createKindRegistry, registryFromList } from "../src/shared/kinds";
import type { CustomKind, HitRef } from "../src/shared/rpc";

const NOW = "2026-11-06T12:00:00.000Z";
const clock = () => new Date(2026, 10, 6, 9, 0);

const PODCAST: CustomKind = { id: "podcast", name: "Podcast", plural: "Podcasts", unit: "episode", verb: "Listened to", coverShape: "square" };
const BOARD_GAME: CustomKind = { id: "board_game", name: "Board Game", plural: "Board Games", unit: "none", verb: "Played", finishVerb: "Beat", coverShape: "portrait" };

// --- migration 004 -----------------------------------------------------------------------------

/** A database at schema version 3, made exactly as the runner made it before 004 existed. */
function openV3(path: string): Db {
	const db = openDatabase(path);
	currentSchemaVersion(db); // creates schema_version
	for (const m of MIGRATIONS.filter((x) => x.version <= 3)) {
		transaction(db, () => {
			db.exec(m.sql);
			db.query("INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)").run(m.version, m.name, NOW);
		});
	}
	return db;
}

/** Something in every table: a work of each built-in kind, entries, history, ids, series, links, imports, caches. */
function populate(db: Db) {
	transaction(db, () => {
		const work = db.query(
			`INSERT INTO works (id, kind, title, alt_titles, year, creators, genres, unit, release_status, overrides, source, source_id,
			                    release_date, details, created_at, updated_at)
			 VALUES ($id, $kind, $title, $alt, $year, $creators, '["Drama"]', $unit, 'finished', $overrides, $source, $source_id,
			         $release_date, $details, $t, $t)`,
		);
		const ids: string[] = [];
		BUILTIN_KINDS.forEach((kind, i) => {
			const id = ulid();
			ids.push(id);
			work.run({
				id,
				kind,
				title: `Title ${kind} ${i}`,
				alt: JSON.stringify([`Alt ${kind}`, `別名${i}`]),
				year: 2000 + i,
				creators: JSON.stringify([{ name: `Creator${i} Person`, role: "author" }]),
				unit: i % 2 ? "chapter" : null,
				overrides: i === 3 ? '{"kind":true}' : "{}",
				source: i % 3 ? "manual" : "tmdb",
				source_id: i % 3 ? null : `movie:${i}`,
				release_date: `${2000 + i}-01-02`,
				details: i === 0 ? '{"runtime_minutes":120}' : "{}",
				t: NOW,
			});
		});
		// A gap in the rowids, which the rebuild must keep.
		const gone = ulid();
		work.run({ id: gone, kind: "book", title: "Deleted", alt: "[]", year: null, creators: "[]", unit: null, overrides: "{}", source: "manual", source_id: null, release_date: null, details: "{}", t: NOW });
		db.query("DELETE FROM works WHERE id = ?").run(gone);

		const entryIds = ids.slice(0, 10).map((workId, i) => {
			const id = ulid();
			db.query(
				`INSERT INTO entries (id, work_id, status, progress_value, rating, rating_provisional, loved, note, times_completed, status_changed_at, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			).run(id, workId, i % 2 ? "completed" : "in_progress", i, i % 2 ? 8 : null, 0, i % 3 === 0 ? 1 : 0, i === 1 ? "a note" : null, i % 2, NOW, NOW, NOW);
			for (const type of ["created", "status", "progress"]) {
				db.query("INSERT INTO events (id, entry_id, type, from_value, to_value, at) VALUES (?, ?, ?, NULL, '{}', ?)").run(ulid(), id, type, NOW);
			}
			return id;
		});
		db.query("INSERT INTO work_ids (work_id, source, source_id) VALUES (?, 'isbn13', '9780000000001'), (?, 'olid', 'OL1W')").run(ids[8]!, ids[8]!);
		db.query("INSERT INTO series (id, name, source, source_id) VALUES ('s1', 'A Series', NULL, NULL)").run();
		for (const [i, id] of ids.slice(3, 6).entries()) db.query("INSERT INTO series_members (series_id, work_id, position) VALUES ('s1', ?, ?)").run(id, i + 1);
		db.query("INSERT INTO work_links (from_work, to_work, relation) VALUES (?, ?, 'adaptation_of'), (?, ?, 'sequel_of')").run(ids[2]!, ids[3]!, ids[4]!, ids[3]!);
		db.query("INSERT INTO link_suggestions (work_id, relation, target_source, target_source_id, target_title) VALUES (?, 'sequel_of', 'kitsu', '99', 'Later')").run(ids[2]!);
		db.query("INSERT INTO import_sessions (id, origin, created_at) VALUES ('i1', 'compendium', ?)").run(NOW);
		db.query(
			"INSERT INTO import_items (id, session_id, line_no, raw_line, parsed, state, entry_id) VALUES ('ii1', 'i1', 1, '- x', '{}', 'resolved', ?), ('ii2', 'i1', 2, '- y', '{}', 'needs_review', NULL)",
		).run(entryIds[0]!);
		db.query("INSERT INTO api_cache (key, body, fetched_at, expires_at) VALUES ('k', '{}', ?, ?)").run(NOW, NOW);
		db.query("INSERT INTO img_cache (url, file, bytes, last_used_at) VALUES ('https://example.com/a.jpg', 'a.jpg', 10, ?)").run(NOW);
		db.query("INSERT INTO settings (key, value) VALUES ('profile_links', '{}')").run();
	});
}

/** Every user table's rows (FTS shadow tables included), each as sorted JSON, plus the works rowids. */
function dumpAll(db: Db) {
	const tables = (db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'schema_version' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
	const rows = Object.fromEntries(tables.map((t) => [t, (db.query(`SELECT * FROM "${t}"`).all() as unknown[]).map((r) => JSON.stringify(r)).sort()]));
	return { rows, workRowids: db.query("SELECT rowid, id FROM works ORDER BY rowid").all() };
}
const counts = (dump: ReturnType<typeof dumpAll>) => Object.fromEntries(Object.entries(dump.rows).map(([t, r]) => [t, r.length]));
const search = (db: Db, q: string) => (db.query("SELECT work_id FROM works_fts WHERE works_fts MATCH ? ORDER BY work_id").all(q) as { work_id: string }[]).map((r) => r.work_id);
const count = (db: Db, table: string) => (db.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

function withTempDb(fn: (path: string) => void) {
	const dir = mkdtempSync(join(tmpdir(), "compendium-004-"));
	try {
		fn(join(dir, "compendium.db"));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

describe("migration 004: works.kind loses its CHECK", () => {
	// macOS's SQLite defaults legacy_alter_table to ON; stock SQLite has it OFF. The rebuild must be right either way.
	test.each([1, 0])("a populated version-3 library keeps every row, its full-text search and its references (legacy_alter_table=%d)", (legacy) =>
		withTempDb((path) => {
			const db = openV3(path);
			db.exec(`PRAGMA legacy_alter_table = ${legacy}`);
			populate(db);
			expect(() => db.query("INSERT INTO works (id, kind, title, source, created_at, updated_at) VALUES ('x', 'podcast', 'X', 'manual', ?, ?)").run(NOW, NOW)).toThrow();
			const before = dumpAll(db);
			for (const [t, n] of Object.entries(counts(before))) if (!t.startsWith("works_fts_")) expect([t, n > 0]).toEqual([t, true]); // nothing vacuous
			const ftsBefore = { title: search(db, "Title manga"), alt: search(db, "別名3"), creator: search(db, "Creator5") };

			// Only 004 here: later migrations change other tables, and this compares every row.
			const later = MIGRATIONS.splice(4);
			try {
				expect(migrate(db)).toEqual({ from: 3, to: 4, applied: ["004_open_kinds"] });
			} finally {
				MIGRATIONS.push(...later);
			}

			// Same rows in every table, same content, same rowids (works' gap included).
			const after = dumpAll(db);
			expect(counts(after)).toEqual(counts(before));
			expect(after).toEqual(before);
			// Foreign keys are back on, nothing dangles, and the file is sound.
			expect((db.query("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys).toBe(1);
			expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
			expect(db.query("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
			// The index and the three full-text triggers are back, and search finds the old rows.
			const schema = (db.query("SELECT type, name FROM sqlite_master WHERE tbl_name = 'works' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
			expect(schema).toEqual(["works", "works_fts_ad", "works_fts_ai", "works_fts_au", "works_kind"]);
			expect({ title: search(db, "Title manga"), alt: search(db, "別名3"), creator: search(db, "Creator5") }).toEqual(ftsBefore);
			expect(ftsBefore.title).toHaveLength(1);

			// A custom kind can now be stored; the other CHECKs still hold.
			const sql = (db.query("SELECT sql FROM sqlite_master WHERE name = 'works'").get() as { sql: string }).sql;
			expect(sql).not.toContain("CHECK (kind");
			expect(sql).toContain("CHECK (unit IN");
			db.query("INSERT INTO works (id, kind, title, creators, source, created_at, updated_at) VALUES ('p1', 'podcast', 'Serial', '[{\"name\":\"Sarah Koenig\",\"role\":\"creator\"}]', 'manual', ?, ?)").run(NOW, NOW);
			expect(search(db, "Koenig")).toEqual(["p1"]); // the insert trigger works
			db.query("UPDATE works SET title = 'Serial Season Two' WHERE id = 'p1'").run();
			expect(search(db, "Season Two")).toEqual(["p1"]); // the update trigger works
			expect(() => db.query("INSERT INTO works (id, kind, title, unit, source, created_at, updated_at) VALUES ('p2', 'podcast', 'Y', 'parsec', 'manual', ?, ?)").run(NOW, NOW)).toThrow();

			// References point at the new table: deleting a work still cascades to its entry and history.
			const victim = (db.query("SELECT work_id, id FROM entries LIMIT 1").get() as { work_id: string; id: string });
			const events = count(db, "events");
			db.query("DELETE FROM works WHERE id = ?").run(victim.work_id);
			expect(db.query("SELECT 1 FROM entries WHERE id = ?").get(victim.id)).toBeNull();
			expect(count(db, "events")).toBe(events - 3);
			expect((db.query("SELECT COUNT(*) AS n FROM works_fts WHERE work_id = ?").get(victim.work_id) as { n: number }).n).toBe(0); // the delete trigger works
			db.close();
		}));

	test("a rebuild never runs inside an open transaction, where foreign keys can't be switched off", () =>
		withTempDb((path) => {
			const db = openV3(path);
			populate(db);
			const before = dumpAll(db);
			db.exec("BEGIN");
			expect(() => migrate(db)).toThrow("Couldn't switch foreign keys off");
			db.exec("ROLLBACK");
			expect(currentSchemaVersion(db)).toBe(3);
			expect(dumpAll(db)).toEqual(before);
			expect((db.query("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys).toBe(1);
			db.close();
		}));

	test("a rebuild that would leave broken references is rolled back", () =>
		withTempDb((path) => {
			const db = openDatabase(path);
			migrate(db);
			populate(db);
			const before = dumpAll(db);
			// A bad migration: with foreign keys off, dropping works rows would orphan their entries.
			MIGRATIONS.push({ version: 99, name: "099_bad", sql: "DELETE FROM works;", foreignKeysOff: true });
			try {
				expect(() => migrate(db)).toThrow("would break");
			} finally {
				MIGRATIONS.pop();
			}
			expect(currentSchemaVersion(db)).toBe(12);
			expect(dumpAll(db)).toEqual(before);
			expect((db.query("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys).toBe(1);
			db.close();
		}));
});

// --- the registry ---------------------------------------------------------------------------------

describe("kind registry", () => {
	test("built-ins: labels, nouns, verbs, units and shapes", () => {
		const k = createKindRegistry([]);
		expect(k.all.map((x) => x.id)).toEqual([...BUILTIN_KINDS]);
		expect(k.info("light_novel")).toMatchObject({ label: "Light Novel", noun: "light novel", nounPlural: "light novels", verb: "Read", again: "Reread", unit: "volume", role: "author", builtin: true });
		expect(k.info("anime")).toMatchObject({ nounPlural: "anime", verb: "Watched", rereadPhrase: "Started a rewatch", finishVerb: "Finished" });
		expect(k.info("movie").finishVerb).toBe("Watched");
		expect(k.info("album")).toMatchObject({ coverShape: "square", verb: "Listened to", finishVerb: "Listened", rereadPhrase: "Listening again" });
		expect(k.info("game")).toMatchObject({ again: "Replay", role: "developer" });
	});

	test("custom kinds follow from their few fields", () => {
		const k = createKindRegistry([PODCAST, BOARD_GAME, { ...PODCAST, id: "ttrpg", name: "TTRPG Campaign", plural: "TTRPG Campaigns", verb: "Attended" }]);
		expect(k.has("podcast")).toBe(true);
		expect(k.info("podcast")).toMatchObject({ label: "Podcast", nounPlural: "podcasts", unit: "episode", coverShape: "square", again: "Relisten", finishVerb: "Finished", role: "creator", builtin: false });
		expect(k.info("board_game")).toMatchObject({ noun: "board game", finishVerb: "Beat", again: "Replay" });
		expect(k.info("ttrpg")).toMatchObject({ noun: "TTRPG campaign", again: "Again", rereadPhrase: "Started again" });
		expect(k.all.map((x) => x.id).slice(-3)).toEqual(["podcast", "board_game", "ttrpg"]);
	});

	test("an unknown id never throws: it reads as plain words", () => {
		const k = createKindRegistry([]);
		expect(k.has("visual_novel")).toBe(false);
		expect(k.info("visual_novel")).toMatchObject({ label: "Visual Novel", nounPlural: "visual novels", verb: "Logged", unit: "none", coverShape: "portrait", builtin: false });
		expect(k.info("").label).toBe("Unknown");
	});

	test("the UI's registry always has the built-ins, plus whatever the core sent", () => {
		const k = registryFromList(createKindRegistry([PODCAST]).all.filter((x) => x.id === "podcast"));
		expect(k.has("manga")).toBe(true);
		expect(k.info("podcast").label).toBe("Podcast");
	});
});

// --- the core API -------------------------------------------------------------------------------

function makeCore() {
	const db = openDatabase(":memory:");
	migrate(db);
	const dataDir = mkdtempSync(join(tmpdir(), "compendium-kinds-"));
	const shell: Shell = {
		pickFolder: async () => null,
		pickImageFile: async () => null,
		pickImportFile: async () => null,
		reveal: () => {},
		openExternal: () => {},
	};
	const core = createCore({ db, secrets: { get: async () => null, set: async () => {}, delete: async () => {} } as never, shell, clock, app: { name: "Compendium", version: "0.1.0", channel: "test", dataDir, dbPath: ":memory:", snapshot: null } });
	return { db, core };
}

describe("custom kinds through the core API", () => {
	test("list, save and use a custom kind everywhere", async () => {
		const { db, core } = makeCore();
		const listed = await core.listKinds({});
		expect(listed.kinds).toHaveLength(12);
		expect(listed.custom).toEqual([]);

		expect(await core.saveCustomKinds({ kinds: [PODCAST, BOARD_GAME] })).toEqual({ ok: true });
		const after = await core.listKinds({});
		expect(after.custom).toEqual([PODCAST, BOARD_GAME]);
		expect(after.kinds.map((k) => k.id).slice(-2)).toEqual(["podcast", "board_game"]);

		// Added by hand, it lands in the trailing "Other" group until you place it.
		const added = await core.addManual({ work: { title: "Serial", kind: "podcast" }, status: "in_progress" });
		expect(added.ok).toBe(true);
		const workId = (added as { workId: string }).workId;
		const meta = await core.getLibraryMeta({});
		expect(meta.groups.at(-1)).toEqual({ id: "_other", name: "Other", kinds: ["podcast", "board_game"] });
		expect(meta.kinds.find((k) => k.id === "podcast")?.label).toBe("Podcast");
		expect(meta.prefixes.mg).toBe("manga");

		const work = await core.getWork({ workId });
		expect(work!.work).toMatchObject({ kind: "podcast", unit: "episode" }); // the kind's default unit
		const lib = await core.listLibrary({ status: "all", group: "_other", sort: "updated" });
		expect(lib.cards.map((c) => [c.title, c.groupId])).toEqual([["Serial", "_other"]]);

		// Progress and the diary use the kind's own words.
		const entryId = work!.entry!.id;
		const bumped = await core.bumpProgress({ entryId, delta: 1 });
		expect(bumped).toMatchObject({ ok: true, entry: { progressLabel: "Ep. 1" } });
		await core.updateEntry({ entryId, patch: { status: "completed", rating: 9 } });
		const home = await core.getHome({});
		expect(home.lately[0]!.cards[0]!.text).toContain("Listened to Ep. 1");
		expect(home.lately[0]!.cards[0]!.text).toContain("Finished");
		expect(home.lately[0]!.cards[0]!.short).toBe("Finished · ★★★★½");

		// Tiers and Stats keep it (in Other).
		const t = await core.tiers({ lovedOnly: false });
		expect(t.tiers.find((s) => s.rating === 9)!.groups.find((g) => g.id === "_other")!.cards.map((c) => c.title)).toEqual(["Serial"]);
		const stats = await core.getStats({ year: 2026, includeProvisional: false });
		expect(stats.yearCounts.find((y) => y.year === 2026)!.kinds).toEqual([{ kind: "podcast", n: 1 }]);

		// Moving a work there with the kind picker works too.
		const book = (await core.addManual({ work: { title: "Catan", kind: "book" }, status: "backlog" })) as { workId: string };
		expect(await core.updateWork({ workId: book.workId, patch: { kind: "board_game" } })).toEqual({ ok: true });
		expect(getKinds(db).has("board_game")).toBe(true);
	});

	test("a kind that isn't known is refused wherever a kind is written", async () => {
		const { db, core } = makeCore();
		expect(await core.addManual({ work: { title: "Serial", kind: "podcast" }, status: "backlog" })).toEqual({
			ok: false,
			error: '"podcast" isn\'t a kind Compendium knows. Add it as a custom kind first.',
		});
		const r = (await core.addManual({ work: { title: "Dune", kind: "book" }, status: "backlog" })) as { workId: string };
		expect(await core.updateWork({ workId: r.workId, patch: { kind: "podcast" } })).toMatchObject({ ok: false });
		expect(await core.addManual({ work: { title: "X", kind: "Not A Slug" }, status: "backlog" })).toMatchObject({ ok: false });
		expect(() => setSetting(db, "palette_prefixes", { p: "podcast" })).toThrow(UnknownKindError);
		expect(() => setSetting(db, "medium_groups", [{ id: "pods", name: "Podcasts", kinds: ["podcast"] }])).toThrow(UnknownKindError);
	});

	test("saving checks ids and names", async () => {
		const { core } = makeCore();
		const bad = async (kinds: CustomKind[]) => {
			const r = await core.saveCustomKinds({ kinds });
			expect(r.ok).toBe(false);
			return (r as { error: string }).error;
		};
		expect(await bad([{ ...PODCAST, id: "manga" }])).toContain("built-in");
		expect(await bad([{ ...PODCAST, id: "Pod Cast" }])).toContain("lowercase");
		expect(await bad([PODCAST, { ...BOARD_GAME, id: "podcast" }])).toContain("share the id");
		expect(await bad([{ ...PODCAST, name: "Manga" }])).toContain('already a kind called "Manga"');
		expect(await bad([{ ...PODCAST, verb: " " }])).toContain("verb");
		expect((await core.listKinds({})).custom).toEqual([]);
	});

	test("a kind your library still uses can't be removed; once it's free, it leaves the settings too", async () => {
		const { db, core } = makeCore();
		await core.saveCustomKinds({ kinds: [PODCAST, BOARD_GAME] });
		setSetting(db, "medium_groups", [...getSetting(db, "medium_groups"), { id: "audio", name: "Audio", kinds: ["podcast"] }, { id: "tabletop", name: "Tabletop", kinds: ["board_game", "game"] }]);
		setSetting(db, "palette_prefixes", { ...getSetting(db, "palette_prefixes"), p: "podcast", bg: "board_game" });
		const a = (await core.addManual({ work: { title: "Serial", kind: "podcast" }, status: "backlog" })) as { workId: string };
		await core.addManual({ work: { title: "This American Life", kind: "podcast" }, status: "backlog" });

		expect(await core.saveCustomKinds({ kinds: [BOARD_GAME] })).toEqual({
			ok: false,
			error: "Podcast is still used by 2 works in your library. Move them to another kind first.",
		});
		expect((await core.listKinds({})).works.podcast).toBe(2);

		// Renaming is always fine: works only store the id.
		expect(await core.saveCustomKinds({ kinds: [{ ...PODCAST, name: "Show (audio)", plural: "Shows (audio)" }, BOARD_GAME] })).toEqual({ ok: true });
		expect(getKinds(db).info("podcast").label).toBe("Show (audio)");

		// Removing an unused kind takes it out of groups and prefixes; an emptied group goes.
		expect(await core.saveCustomKinds({ kinds: [PODCAST] })).toEqual({ ok: true });
		const groups = getSetting(db, "medium_groups");
		expect(groups.find((g) => g.id === "tabletop")!.kinds).toEqual(["game"]);
		expect(getSetting(db, "palette_prefixes").bg).toBeUndefined();
		expect(getSetting(db, "palette_prefixes").p).toBe("podcast");

		await core.updateWork({ workId: a.workId, patch: { kind: "book" } });
		expect(await core.saveCustomKinds({ kinds: [] })).toMatchObject({ ok: false, error: expect.stringContaining("1 work in your library. Move it") });
	});

	test("a work whose kind is unknown (a removed custom kind) still shows everywhere", async () => {
		const { db, core } = makeCore();
		const workId = transaction(db, () => {
			const id = ulid();
			db.query("INSERT INTO works (id, kind, title, source, created_at, updated_at) VALUES (?, 'visual_novel', 'Steins;Gate VN', 'manual', ?, ?)").run(id, nowIso(), nowIso());
			entries.insertEntry({ db, clock }, id, { status: "completed", rating: 10, progress: { value: 3 } });
			return id;
		});
		const lib = await core.listLibrary({ status: "all", sort: "updated" });
		expect(lib.cards[0]).toMatchObject({ kind: "visual_novel", groupId: "_other" });
		expect((await core.getLibraryMeta({})).groups.at(-1)!.kinds).toEqual(["visual_novel"]);
		expect((await core.tiers({ lovedOnly: false })).tiers[0]!.groups.at(-1)!.cards).toHaveLength(1);
		expect((await core.getStats({ year: 2026, includeProvisional: true })).yearCounts.find((y) => y.year === 2026)!.kinds).toEqual([{ kind: "visual_novel", n: 1 }]);
		expect((await core.getHome({})).lately[0]!.cards[0]!.text).toContain("Finished");
		expect((await core.getWork({ workId }))!.work.kind).toBe("visual_novel");
		// Editing other fields is fine; moving to another unknown kind isn't.
		expect(await core.updateWork({ workId, patch: { title: "Steins;Gate", kind: "visual_novel" } })).toEqual({ ok: true });
		expect(await core.updateWork({ workId, patch: { kind: "other_thing" } })).toMatchObject({ ok: false });
	});
});

// --- export, import, backup -------------------------------------------------------------------------

function importService(db: Db) {
	const calls = { search: [] as string[] };
	const sources = {
		async searchForImport(q: string) {
			calls.search.push(q);
			return [];
		},
		async upsertWorkFromHit(ref: HitRef) {
			// What the sources service would store: the source's own kind.
			const id = ulid();
			db.query("INSERT INTO works (id, kind, title, source, source_id, created_at, updated_at) VALUES (?, ?, 'Fetched', ?, ?, ?, ?)").run(id, ref.kind, ref.source, ref.sourceId, nowIso(), nowIso());
			return id;
		},
		async rematchWork() {
			return { ok: true as const };
		},
	};
	const svc = createImportService({ db, sources: sources as unknown as SourceService, clock });
	const run = async (text: string) => {
		const r = await svc.startImport({ origin: "compendium", text });
		if (!r.ok) throw new Error(r.error);
		await svc.idle(r.sessionId);
		return svc.commitImport({ sessionId: r.sessionId });
	};
	return { svc, run, calls };
}

function libraryWithCustomKinds() {
	const db = openDatabase(":memory:");
	migrate(db);
	setSetting(db, "custom_kinds", [PODCAST, BOARD_GAME]);
	transaction(db, () => {
		const ctx = { db, clock, origin: "import" as const };
		entries.insertEntry(ctx, insertManualWork(db, { title: "Serial", kind: "podcast" }), { status: "in_progress", progress: { value: 4 }, rating: 8, provisional: true, note: "podcast" });
		entries.insertEntry(ctx, insertManualWork(db, { title: "Catan", kind: "board_game" }), { status: "completed", rating: 9, loved: true });
		entries.insertEntry(ctx, insertManualWork(db, { title: "Berserk", kind: "manga" }), { status: "completed", rating: 10 });
		// A sourced movie you filed under a custom kind.
		const id = ulid();
		db.query("INSERT INTO works (id, kind, title, overrides, source, source_id, created_at, updated_at) VALUES (?, 'podcast', 'Dune', '{\"kind\":true}', 'tmdb', 'movie:438631', ?, ?)").run(id, nowIso(), nowIso());
		entries.insertEntry(ctx, id, { status: "backlog" });
	});
	return db;
}

const kindsOf = (db: Db) => db.query("SELECT w.title, w.kind, e.status, e.progress_value, e.rating, e.loved, e.note FROM entries e JOIN works w ON w.id = e.work_id ORDER BY w.title").all();

describe("custom kinds in the COMPENDIUM file and backups", () => {
	test("the export says which custom kinds it uses and marks each line", () => {
		const md = renderCompendium(libraryWithCustomKinds());
		expect(md).toContain(`<!-- c-kinds:${JSON.stringify([PODCAST, BOARD_GAME])} -->`);
		expect(md).toContain("\nOther\n- Serial (podcast) — Ep. 4");
		expect(md).toMatch(/- Catan \(board game\) ♥ <!-- c:\{[^}]*"kind":"board_game"/);
		expect(md).toContain('"note":"podcast"'); // a note that reads like the kind's name travels in the comment
	});

	test("re-importing the export into the same library changes nothing", async () => {
		const db = libraryWithCustomKinds();
		const before = kindsOf(db);
		const { run, calls } = importService(db);
		expect(await run(renderCompendium(db))).toEqual({ ok: true, created: 0, updated: 4, skipped: 0, pending: 0 });
		expect(calls.search).toEqual([]);
		expect(kindsOf(db)).toEqual(before);
	});

	test("importing it into another library brings the custom kinds along", async () => {
		const md = renderCompendium(libraryWithCustomKinds());
		const db = openDatabase(":memory:");
		migrate(db);
		const { run } = importService(db);
		expect(await run(md)).toEqual({ ok: true, created: 4, updated: 0, skipped: 0, pending: 0 });
		expect(getSetting(db, "custom_kinds")).toEqual([PODCAST, BOARD_GAME]);
		const rows = kindsOf(db) as { title: string; kind: string }[];
		expect(rows.map((r) => [r.title, r.kind])).toEqual([["Berserk", "manga"], ["Catan", "board_game"], ["Fetched", "podcast"], ["Serial", "podcast"]]);
		expect(rows.find((r) => r.title === "Serial")).toMatchObject({ progress_value: 4, rating: 8, note: "podcast" });
	});

	test("a hand-written line under a custom kind's group becomes a hand-made work, no search", async () => {
		const db = openDatabase(":memory:");
		migrate(db);
		setSetting(db, "custom_kinds", [PODCAST]);
		setSetting(db, "medium_groups", [...getSetting(db, "medium_groups"), { id: "pods", name: "Podcasts", kinds: ["podcast"] }]);
		const { run, calls } = importService(db);
		expect(await run("IN PROGRESS\n\nPodcasts\n- Serial — Ep. 3\n\nBooks\n- Dune (podcast)")).toMatchObject({ ok: true, created: 2, pending: 0 });
		expect(calls.search).toEqual([]);
		expect((kindsOf(db) as { title: string; kind: string }[]).map((r) => [r.title, r.kind])).toEqual([["Dune", "podcast"], ["Serial", "podcast"]]);
	});

	test("backups keep custom kinds; a restore adopts any kind its works use but its settings don't define", async () => {
		const db = libraryWithCustomKinds();
		const backup = snapshot(db, "0.1.0-test");
		expect(backup.settings.find((s) => s.key === "custom_kinds")?.value).toBe(JSON.stringify([PODCAST, BOARD_GAME]));

		const dir = mkdtempSync(join(tmpdir(), "compendium-kinds-backup-"));
		try {
			const restoreInto = async (file: object) => {
				const target = openDatabase(":memory:");
				migrate(target);
				const path = join(dir, `compendium-backup-${ulid()}.json`);
				await Bun.write(path, JSON.stringify(file));
				setSetting(target, "backup_dir", dir);
				return { target, r: await createBackupService({ db: target, dataDir: dir, appVersion: "0.1.0-test", clock }).restoreBackup({ path }) };
			};

			const plain = await restoreInto(backup);
			expect(plain.r).toEqual({ ok: true });
			expect(kindsOf(plain.target)).toEqual(kindsOf(db));
			expect(getSetting(plain.target, "custom_kinds")).toEqual([PODCAST, BOARD_GAME]);

			// A hand-edited backup that lost its custom kinds: they come back as plain ones.
			const lost = await restoreInto({ ...backup, settings: backup.settings.filter((s) => s.key !== "custom_kinds") });
			expect(lost.r).toEqual({ ok: true });
			expect(getSetting(lost.target, "custom_kinds").map((k) => [k.id, k.name])).toEqual([["board_game", "Board Game"], ["podcast", "Podcast"]]);

			const broken = await restoreInto({ ...backup, settings: [...backup.settings.filter((s) => s.key !== "custom_kinds"), { key: "custom_kinds", value: '[{"id":"Bad"}]' }] });
			expect(broken.r).toEqual({ ok: false, error: "The backup's custom kinds are broken." });
			const nonsense = await restoreInto({ ...backup, works: backup.works.map((w, i) => (i === 0 ? { ...w, kind: "Not A Kind!" } : w)) });
			expect(nonsense.r).toMatchObject({ ok: false, error: expect.stringContaining("can't exist") });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
