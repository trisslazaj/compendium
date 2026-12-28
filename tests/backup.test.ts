import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKUP_TABLES, createBackupService, pruneBackups, snapshot } from "../src/core/backup";
import { openDatabase, transaction, type Db } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { changeIntent } from "../src/core/intent";
import { setSetting } from "../src/core/settings";
import { insertManualWork } from "../src/core/works";

// A clock we can move: Nov 6 2026, 9:00 local.
function makeClock(start = new Date(2026, 10, 6, 9, 0)) {
	let t = start.getTime();
	return Object.assign(() => new Date(t), { advance: (ms: number) => (t += ms) });
}
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const clock = makeClock();
	const dataDir = mkdtempSync(join(tmpdir(), "compendium-data-"));
	const backupDir = mkdtempSync(join(tmpdir(), "compendium-backups-"));
	setSetting(db, "backup_dir", backupDir);
	const svc = createBackupService({ db, dataDir, appVersion: "0.1.0-test", clock });
	return { db, clock, dataDir, backupDir, svc };
}

/** A small library touching every backed-up table. */
function seed(db: Db) {
	transaction(db, () => {
		const ctx = { db, origin: "app" as const };
		const berserk = insertManualWork(db, { title: "Berserk", kind: "manga", altTitles: ["ベルセルク"], releaseDate: "1989" });
		const anime = insertManualWork(db, { title: "Berserk", kind: "anime", releaseDate: "1997" });
		const e1 = entries.insertEntry(ctx, berserk, { status: "hiatus", progress: { value: 371 }, note: "RIP Miura" });
		entries.updateEntry(ctx, e1, { rating: 10, why: "Guts." });
		const e2 = entries.insertEntry(ctx, anime, { status: "completed", rating: 8 });
		entries.setTierRank(db, e2, 2.5); // dragged into place on the Tiers screen
		db.query("UPDATE works SET raw = '{\"big\":true}', cover_url = 'https://example.com/b.jpg', season_episodes = '[25]' WHERE id = ?").run(anime);
		db.query("INSERT INTO work_ids (work_id, source, source_id) VALUES (?, 'isbn13', '9781593070205')").run(berserk);
		db.query("INSERT INTO series (id, name, source, source_id) VALUES ('s1', 'Berserk', NULL, NULL)").run();
		db.query("INSERT INTO series_members (series_id, work_id, position) VALUES ('s1', ?, 1)").run(berserk);
		db.query("INSERT INTO work_links (from_work, to_work, relation) VALUES (?, ?, 'adaptation_of')").run(anime, berserk);
		db.query("INSERT INTO link_suggestions (work_id, relation, target_source, target_source_id, target_title) VALUES (?, 'sequel_of', 'kitsu', '99', 'Berserk 2016')").run(anime);
		db.query("INSERT INTO settings (key, value) VALUES ('igdb_token_expires', '\"2026-12-01\"')").run();
	});
}

const dump = (db: Db) => Object.fromEntries(BACKUP_TABLES.map((t) => [t, db.query(`SELECT * FROM ${t} ORDER BY ${t === "settings" ? "key" : "rowid"}`).all()]));

describe("JSON backups", () => {
	test("a backup holds every table, never raw payloads or secrets", async () => {
		const s = setup();
		seed(s.db);
		const r = await s.svc.backupNow({});
		expect(r).toEqual({ ok: true, path: join(s.backupDir, "compendium-backup-2026-11-06-0900.json") });
		const file = JSON.parse(readFileSync((r as { path: string }).path, "utf8"));
		expect(file).toMatchObject({ format_version: 1, schema_version: 13, app_version: "0.1.0-test", exported_at: "2026-11-06T" + file.exported_at.slice(11) });
		// Your order inside a tier travels with the entry.
		expect(file.entries.map((e: { rating: number; tier_rank: number | null }) => [e.rating, e.tier_rank])).toEqual([
			[10, null],
			[8, 2.5],
		]);
		for (const t of BACKUP_TABLES) expect(Array.isArray(file[t])).toBe(true);
		expect(file.works).toHaveLength(2);
		expect(file.works.every((w: object) => !("raw" in w))).toBe(true);
		expect(file.works.find((w: { kind: string }) => w.kind === "anime")).toMatchObject({ cover_url: "https://example.com/b.jpg", season_episodes: "[25]" });
		expect(file.events.length).toBeGreaterThan(2);
		expect(file.settings.map((x: { key: string }) => x.key)).not.toContain("igdb_token_expires");
		expect(file.settings.map((x: { key: string }) => x.key)).toContain("tiers");
	});

	test("backup → change things → restore gives identical rows", async () => {
		const s = setup();
		seed(s.db);
		const workId = insertManualWork(s.db, { title: "Drive", kind: "movie" });
		transaction(s.db, () => entries.insertEntry({ db: s.db }, workId, { status: "backlog" }));
		expect(changeIntent(s, { action: "plan", workId, on: true }).ok).toBe(true);
		const reason = changeIntent(s, { action: "reason", workId, body: "Soundtrack" });
		if (!reason.ok || !reason.noteId) throw Error("Missing reason");
		expect(changeIntent(s, { action: "reply", from: reason.noteId, body: "Worth it" }).ok).toBe(true);
		const before = dump(s.db);
		const { path } = (await s.svc.backupNow({})) as { path: string };

		// Make a mess: delete an entry, add a work, change a setting.
		const entry = s.db.query("SELECT id FROM entries LIMIT 1").get() as { id: string };
		entries.deleteEntry(s.db, entry.id);
		transaction(s.db, () => entries.insertEntry({ db: s.db }, insertManualWork(s.db, { title: "Monster", kind: "manga" }), { status: "backlog" }));
		setSetting(s.db, "theme", "light");
		s.clock.advance(HOUR);

		expect(await s.svc.restoreBackup({ path })).toEqual({ ok: true });
		const after = dump(s.db);
		const strip = (d: Record<string, unknown[]>) => ({ ...d, works: d.works!.map((w) => ({ ...(w as object), raw: null })) });
		expect(strip(after)).toEqual(strip(before));
		// Private settings stay on this Mac, and the search index follows the restored works.
		expect(s.db.query("SELECT value FROM settings WHERE key = 'igdb_token_expires'").get()).toEqual({ value: '"2026-12-01"' });
		expect((s.db.query("SELECT COUNT(*) AS n FROM works_fts WHERE works_fts MATCH 'Monster'").get() as { n: number }).n).toBe(0);
		expect((s.db.query("SELECT COUNT(*) AS n FROM works_fts WHERE works_fts MATCH 'Berserk'").get() as { n: number }).n).toBe(2);
		// The library as it was just before is kept, in case the restore was a mistake.
		expect(readdirSync(s.backupDir).some((f) => f.startsWith("compendium-before-restore-"))).toBe(true);
	});

	test("a backup from before tier ranks restores with every entry unranked", async () => {
		const s = setup();
		seed(s.db);
		const { path } = (await s.svc.backupNow({})) as { path: string };
		const old = JSON.parse(readFileSync(path, "utf8"));
		old.schema_version = 4;
		for (const e of old.entries) delete e.tier_rank;
		const oldPath = join(s.backupDir, "old.json");
		writeFileSync(oldPath, JSON.stringify(old));
		expect(await s.svc.restoreBackup({ path: oldPath })).toEqual({ ok: true });
		expect(s.db.query("SELECT rating, tier_rank FROM entries ORDER BY rowid").all()).toEqual([
			{ rating: 10, tier_rank: null },
			{ rating: 8, tier_rank: null },
		]);
	});

	test("a backup from before the board restores its Up next onto it", async () => {
		const s = setup();
		seed(s.db);
		const add = (title: string) => transaction(s.db, () => entries.insertEntry({ db: s.db }, insertManualWork(s.db, { title, kind: "movie" }), { status: "backlog" }));
		const [drive, roma] = [add("Drive"), add("Roma")];
		const { path } = (await s.svc.backupNow({})) as { path: string };
		const old = JSON.parse(readFileSync(path, "utf8"));
		old.schema_version = 9;
		for (const t of ["board_nodes", "board_lines", "board_bits"]) delete old[t];
		for (const e of old.entries) Object.assign(e, { queue_rank: e.id === drive ? 1 : e.id === roma ? 2 : null, queue_path: null });
		const oldPath = join(s.backupDir, "old.json");
		writeFileSync(oldPath, JSON.stringify(old));
		expect(await s.svc.restoreBackup({ path: oldPath })).toEqual({ ok: true });
		expect(s.db.query("SELECT entry_id FROM board_nodes ORDER BY y").all()).toEqual([{ entry_id: drive }, { entry_id: roma }]);
		expect(s.db.query("SELECT COUNT(*) AS n FROM board_lines").get()).toEqual({ n: 1 });
	});

	test("a bad file is refused and nothing changes", async () => {
		const s = setup();
		seed(s.db);
		const before = dump(s.db);
		const bad = join(s.backupDir, "bad.json");
		writeFileSync(bad, "{ nope");
		expect(await s.svc.restoreBackup({ path: bad })).toEqual({ ok: false, error: "That file isn't valid JSON." });
		writeFileSync(bad, JSON.stringify({ hello: 1 }));
		expect(await s.svc.restoreBackup({ path: bad })).toEqual({ ok: false, error: "That isn't a Compendium backup." });
		writeFileSync(bad, JSON.stringify({ format_version: 1, schema_version: 99, works: [], entries: [] }));
		expect((await s.svc.restoreBackup({ path: bad })) as { error: string }).toMatchObject({ ok: false, error: expect.stringContaining("newer version") });
		// An entry pointing at a work that isn't there: the transaction rolls back.
		const { path } = (await s.svc.backupNow({})) as { path: string };
		const broken = JSON.parse(readFileSync(path, "utf8"));
		broken.entries[0].work_id = "missing";
		writeFileSync(bad, JSON.stringify(broken));
		expect((await s.svc.restoreBackup({ path: bad })) as { error: string }).toMatchObject({ ok: false, error: expect.stringContaining("nothing changed") });
		expect(dump(s.db)).toEqual(before);
	});

	test("daily backups: once a day, newest per day, 30 days kept", async () => {
		const s = setup();
		seed(s.db);
		await s.svc.maybeDailyBackup();
		s.clock.advance(2 * HOUR);
		await s.svc.maybeDailyBackup(); // already one today
		expect(readdirSync(s.backupDir).filter((f) => f.endsWith(".json"))).toEqual(["compendium-backup-2026-11-06-0900.json"]);
		await s.svc.backupOnQuit(); // the quit backup replaces the morning one
		expect(readdirSync(s.backupDir).filter((f) => f.endsWith(".json"))).toEqual(["compendium-backup-2026-11-06-1100.json"]);

		for (let i = 0; i < 34; i++) {
			s.clock.advance(DAY);
			await s.svc.maybeDailyBackup();
		}
		const files = readdirSync(s.backupDir).filter((f) => f.startsWith("compendium-backup-")).sort();
		expect(files).toHaveLength(30);
		expect(files[0]).toBe("compendium-backup-2026-11-11-1100.json");
		expect(files.at(-1)).toBe("compendium-backup-2026-12-10-1100.json");
		const listed = await s.svc.listBackups({});
		expect(listed[0]!.path).toBe(join(s.backupDir, files.at(-1)!));
		expect(listed[0]!.bytes).toBeGreaterThan(100);
	});

	test("pruning ignores files that aren't backups", () => {
		const dir = mkdtempSync(join(tmpdir(), "compendium-prune-"));
		for (const f of ["compendium-backup-2026-11-06-0900.json", "compendium-backup-2026-11-06-1800.json", "notes.txt", "compendium-before-restore-2026-01-01-0000.json"]) {
			writeFileSync(join(dir, f), "{}");
		}
		expect(pruneBackups(dir, makeClock())).toEqual(["compendium-backup-2026-11-06-0900.json"]);
		expect(readdirSync(dir).sort()).toEqual(["compendium-backup-2026-11-06-1800.json", "compendium-before-restore-2026-01-01-0000.json", "notes.txt"]);
	});

	test("without a chosen folder, backups go to the data folder; manual covers are copied beside them", async () => {
		const db = openDatabase(":memory:");
		migrate(db);
		const dataDir = mkdtempSync(join(tmpdir(), "compendium-data-"));
		const id = transaction(db, () => insertManualWork(db, { title: "Zine", kind: "comic" }));
		mkdirSync(join(dataDir, "covers", "full"), { recursive: true });
		writeFileSync(join(dataDir, "covers", "full", `${id}.jpg`), "jpeg");
		db.query("UPDATE works SET cover_file = ? WHERE id = ?").run(`${id}.jpg`, id);
		const svc = createBackupService({ db, dataDir, appVersion: "0", clock: makeClock() });
		const r = (await svc.backupNow({})) as { path: string };
		expect(r.path.startsWith(join(dataDir, "backups"))).toBe(true);
		expect(existsSync(join(dataDir, "backups", "covers-manual", "full", `${id}.jpg`))).toBe(true);
		expect(snapshot(db, "0").works).toHaveLength(1);
	});

	test("Export COMPENDIUM.md writes into the data folder", async () => {
		const s = setup();
		seed(s.db);
		const r = await s.svc.exportCompendium({});
		expect(r).toEqual({ ok: true, path: join(s.dataDir, "exports", "COMPENDIUM.md") });
		const md = readFileSync(join(s.dataDir, "exports", "COMPENDIUM.md"), "utf8");
		expect(md).toContain("Berserk (manga) — Ch. 371 (RIP Miura) ~★★★★★");
		expect(readFileSync(join(s.dataDir, "exports", "entries.csv"), "utf8").split("\r\n")[0]).toStartWith("title,kind,year");
	});
});
