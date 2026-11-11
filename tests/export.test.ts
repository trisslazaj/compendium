// "Export everything" and restoring from a file (docs/SPEC.md, "Export and backup"): what the ZIP
// holds, a full round trip into a fresh data folder, a JSON restore that downloads covers in the
// background, and every way a bad file must leave the library exactly as it was.
// Temp folders only; a fake fetch stands in for the network.
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, strToU8, zipSync } from "fflate";
import { createCore, type Shell } from "../src/core/app";
import { BACKUP_IN_ZIP, BACKUP_TABLES, createBackupService } from "../src/core/backup";
import { setCover } from "../src/core/covers";
import { openDatabase, transaction, type Db } from "../src/core/db/database";
import { currentSchemaVersion, migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { memoryStore } from "../src/core/secrets";
import { getSetting, setSetting } from "../src/core/settings";
import { insertManualWork } from "../src/core/works";
import { isSafeEntryName, openZip, ZipWriter } from "../src/core/zip";
import type { CoreApi } from "../src/shared/rpc";

// Nov 10 2026, 9:00 local.
const clock = () => new Date(2026, 10, 10, 9, 0);
const tmp = (name: string) => mkdtempSync(join(tmpdir(), `compendium-${name}-`));
const sha = (b: Uint8Array) => new Bun.CryptoHasher("sha256").update(b).digest("hex");

/** Every file under a folder, by relative path, with a hash of its bytes. Empty folders don't count. */
function filesIn(dir: string): Record<string, string> {
	const out: Record<string, string> = {};
	const walk = (d: string, rel: string) => {
		if (!existsSync(d)) return;
		for (const f of readdirSync(d, { withFileTypes: true })) {
			if (f.isDirectory()) walk(join(d, f.name), `${rel}${f.name}/`);
			else out[`${rel}${f.name}`] = sha(readFileSync(join(d, f.name)));
		}
	};
	walk(dir, "");
	return out;
}

async function waitFor(check: () => boolean, what: string, ms = 10_000) {
	for (const end = Date.now() + ms; !check(); await Bun.sleep(20)) if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
}

/** A real image made with sips (so thumbnails are real), as PNG or JPEG. `tint` makes each one different. */
function makeImage(w: number, h: number, format: "png" | "jpeg", tint = 0): Uint8Array<ArrayBuffer> {
	const rowSize = Math.ceil((w * 3) / 4) * 4;
	const bmp = new Uint8Array(54 + rowSize * h);
	const dv = new DataView(bmp.buffer);
	bmp.set([0x42, 0x4d]);
	dv.setUint32(2, bmp.length, true);
	dv.setUint32(10, 54, true);
	dv.setUint32(14, 40, true);
	dv.setInt32(18, w, true);
	dv.setInt32(22, h, true);
	dv.setUint16(26, 1, true);
	dv.setUint16(28, 24, true);
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) bmp.set([(x * 4 + tint * 40) & 255, (y * 3) & 255, (tint * 70) & 255], 54 + y * rowSize + x * 3);
	const dir = tmp("img");
	writeFileSync(join(dir, "in.bmp"), bmp);
	const out = join(dir, `out.${format}`);
	const r = Bun.spawnSync(["/usr/bin/sips", "-s", "format", format, join(dir, "in.bmp"), "--out", out]);
	if (r.exitCode !== 0) throw new Error(r.stderr.toString());
	return new Uint8Array(readFileSync(out));
}

const shell: Shell = { pickFolder: async () => null, pickImageFile: async () => null, pickImportFile: async () => null, reveal() {}, openExternal() {} };

interface Lib {
	db: Db;
	dataDir: string;
	backupDir: string;
	core: CoreApi;
	/** Every URL the fake network was asked for. */
	fetched: string[];
	/** Every "refetch these views" sent to the window. */
	invalidated: string[][];
}

/** A library with its own data and backup folders. The fake network answers with `fetch`, or 503 (offline). */
function makeLibrary(opts: { db?: Db; fetch?: (url: string) => Response; refillCoversAtStart?: boolean } = {}): Lib {
	const db = opts.db ?? openDatabase(":memory:");
	migrate(db);
	const dataDir = tmp("data");
	const backupDir = tmp("backups");
	setSetting(db, "backup_dir", backupDir);
	const fetched: string[] = [];
	const invalidated: string[][] = [];
	const core = createCore({
		db,
		secrets: memoryStore(),
		shell,
		clock,
		app: { name: "Compendium", version: "0.1.0-test", channel: "test", dataDir, dbPath: ":memory:", snapshot: null },
		fetch: (async (u: string | URL) => {
			fetched.push(String(u));
			return opts.fetch?.(String(u)) ?? new Response("offline", { status: 503 });
		}) as never,
		onInvalidate: (keys) => invalidated.push(keys),
		refillCoversAtStart: opts.refillCoversAtStart,
	});
	return { db, dataDir, backupDir, core, fetched, invalidated };
}

/** Rows in every backed-up table, minus what a backup leaves out on purpose: raw payloads and this Mac's own settings. */
const dump = (db: Db) =>
	Object.fromEntries(
		BACKUP_TABLES.map((t) => {
			const rows = db.query(`SELECT * FROM ${t} ORDER BY ${t === "settings" ? "key" : "rowid"}`).all() as Record<string, unknown>[];
			if (t === "works") return [t, rows.map((w) => ({ ...w, raw: null }))];
			if (t === "settings") return [t, rows.filter((s) => s.key !== "backup_dir" && !/token|secret|password|api_?key/i.test(String(s.key)))];
			return [t, rows];
		}),
	);

/**
 * A library touching every table: a hand-made comic and two source works with covers (a TMDB movie,
 * a square album), a show whose cover you removed (a URL but no file), partial dates, a private
 * setting, an API cache row and a search cover in the image cache.
 */
async function seed(lib: Lib) {
	const { db } = lib;
	const ids = transaction(db, () => {
		const ctx = { db, origin: "app" as const };
		const zine = insertManualWork(db, { title: "Zine", kind: "comic" });
		const dune = insertManualWork(db, { title: "Dune", kind: "movie", releaseDate: "2021" });
		const album = insertManualWork(db, { title: "Blue", kind: "album", releaseDate: "1971" });
		const show = insertManualWork(db, { title: "Severance", kind: "show" });
		const e1 = entries.insertEntry(ctx, zine, { status: "completed", note: "made by a friend" });
		entries.updateEntry(ctx, e1, { rating: 10, why: "It's mine." });
		const e2 = entries.insertEntry(ctx, dune, { status: "completed", rating: 8 });
		entries.setTierRank(db, e2, 1.5);
		entries.insertEntry(ctx, album, { status: "in_progress" });
		entries.insertEntry(ctx, show, { status: "backlog" });
		// A year, a month and a day.
		db.query("UPDATE entries SET started_on = '2019', finished_on = '2019-03' WHERE id = ?").run(e1);
		db.query("UPDATE entries SET finished_on = '2021-10-22' WHERE id = ?").run(e2);
		db.query("UPDATE works SET source = 'tmdb', source_id = 'movie:438631', cover_url = 'https://image.tmdb.org/t/p/original/dune.png', raw = '{\"big\":true}' WHERE id = ?").run(dune);
		db.query("UPDATE works SET source = 'musicbrainz', source_id = 'rg-blue', cover_url = 'https://coverartarchive.org/release-group/rg-blue/front' WHERE id = ?").run(album);
		db.query("UPDATE works SET source = 'tvmaze', source_id = '44933', cover_url = 'https://static.tvmaze.com/sev.jpg' WHERE id = ?").run(show);
		db.query("INSERT INTO work_ids (work_id, source, source_id) VALUES (?, 'imdb', 'tt1160419')").run(dune);
		db.query("INSERT INTO series (id, name, source, source_id) VALUES ('s1', 'Dune', NULL, NULL)").run();
		db.query("INSERT INTO series_members (series_id, work_id, position) VALUES ('s1', ?, 1)").run(dune);
		db.query("INSERT INTO work_links (from_work, to_work, relation) VALUES (?, ?, 'adaptation_of')").run(dune, zine);
		db.query("INSERT INTO link_suggestions (work_id, relation, target_source, target_source_id, target_title) VALUES (?, 'sequel_of', 'tmdb', 'movie:693134', 'Dune: Part Two')").run(dune);
		db.query("INSERT INTO settings (key, value) VALUES ('igdb_token_expires', '\"2026-12-01\"')").run();
		db.query("INSERT INTO api_cache (key, body, fetched_at, expires_at) VALUES ('k', '{\"cached\":true}', '2026-11-10T00:00:00.000Z', '2026-11-11T00:00:00.000Z')").run();
		return { zine, dune, album, show };
	});
	const dir = tmp("covers-in");
	const file = (name: string, bytes: Uint8Array) => {
		writeFileSync(join(dir, name), bytes);
		return { path: join(dir, name) };
	};
	const ctx = { db, dataDir: lib.dataDir, clock };
	await setCover(ctx, ids.zine, file("zine.png", makeImage(60, 90, "png", 0)));
	await setCover(ctx, ids.dune, file("dune.jpg", makeImage(600, 900, "jpeg", 1)));
	await setCover(ctx, ids.album, file("blue.png", makeImage(500, 500, "png", 2)));
	mkdirSync(join(lib.dataDir, "cache", "img"), { recursive: true });
	writeFileSync(join(lib.dataDir, "cache", "img", "search-cover.jpg"), makeImage(10, 15, "jpeg", 3));
	return ids;
}

const readBackupInZip = (path: string) => {
	const zip = openZip(path);
	try {
		return strFromU8(zip.read(zip.entries.find((e) => e.name === BACKUP_IN_ZIP)!, 1e9));
	} finally {
		zip.close();
	}
};

describe("what a JSON restore did before (and does now)", () => {
	test("into a fresh data folder: hand-made covers are copied back straight away, the rest download in the background", async () => {
		const src = makeLibrary();
		const ids = await seed(src);
		const { path } = (await src.core.backupNow({})) as { path: string };
		// Before this change the restore stopped here: hand-made covers back, every other work pointing at a
		// cover file that wasn't there (no thumbnail either), and nothing ever downloaded it again.
		const poster = makeImage(300, 450, "png", 4);
		const square = makeImage(500, 500, "png", 5);
		const image = (bytes: Uint8Array<ArrayBuffer>) => new Response(bytes, { headers: { "content-type": "image/png" } });
		const dst = makeLibrary({
			fetch: (url) => (url.includes("image.tmdb.org") ? image(poster) : url.includes("coverartarchive.org") ? image(square) : new Response("nope", { status: 404 })),
		});

		expect(await dst.core.restoreBackup({ path })).toEqual({ ok: true, coversDownloading: 2 });
		expect(dump(dst.db)).toEqual(dump(src.db));
		const full = (id: string, ext: string) => join(dst.dataDir, "covers", "full", `${id}.${ext}`);
		const thumb = (id: string) => join(dst.dataDir, "covers", "thumb", `${id}.jpg`);
		expect(existsSync(full(ids.zine, "png")) && existsSync(thumb(ids.zine))).toBe(true);

		const coverFile = (id: string) => (dst.db.query("SELECT cover_file FROM works WHERE id = ?").get(id) as { cover_file: string | null }).cover_file;
		await waitFor(() => existsSync(thumb(ids.dune)) && existsSync(thumb(ids.album)) && coverFile(ids.dune) === `${ids.dune}.png` && dst.invalidated.length > 0, "the covers");
		// Only works that had a cover file and a source URL: never the hand-made one, never the show whose cover you removed.
		expect(dst.fetched.sort()).toEqual(["https://coverartarchive.org/release-group/rg-blue/front", "https://image.tmdb.org/t/p/original/dune.png"]);
		expect(sha(readFileSync(full(ids.dune, "png")))).toBe(sha(poster));
		expect(coverFile(ids.show)).toBeNull();
		const dims = Bun.spawnSync(["/usr/bin/sips", "-g", "pixelWidth", "-g", "pixelHeight", thumb(ids.album)]).stdout.toString();
		expect(dims).toContain("pixelWidth: 300");
		expect(dims).toContain("pixelHeight: 300"); // albums get square thumbnails
		expect(dst.invalidated.at(-1)).toEqual(expect.arrayContaining(["library", "tiers", "work"]));
	});

	test("offline, the downloads fail quietly and run again at the next launch", async () => {
		const src = makeLibrary();
		const ids = await seed(src);
		const { path } = (await src.core.backupNow({})) as { path: string };
		const offline = makeLibrary();
		expect(await offline.core.restoreBackup({ path })).toEqual({ ok: true, coversDownloading: 2 });
		await waitFor(() => offline.invalidated.length > 0, "the pass to finish");
		expect(existsSync(join(offline.dataDir, "covers", "full", `${ids.dune}.jpg`))).toBe(false);

		// Next launch, online: the same database and data folder.
		const poster = makeImage(300, 450, "png", 6);
		const fetched: string[] = [];
		createCore({
			db: offline.db,
			secrets: memoryStore(),
			shell,
			clock,
			app: { name: "Compendium", version: "0", channel: "test", dataDir: offline.dataDir, dbPath: ":memory:", snapshot: null },
			fetch: (async (u: string | URL) => {
				fetched.push(String(u));
				return new Response(poster, { headers: { "content-type": "image/png" } });
			}) as never,
			refillCoversAtStart: true,
		});
		await waitFor(() => existsSync(join(offline.dataDir, "covers", "thumb", `${ids.dune}.jpg`)), "the cover at launch");
		expect(fetched).toContain("https://image.tmdb.org/t/p/original/dune.png");
	});
});

describe("Export everything", () => {
	test("one ZIP: the backup and every cover the library uses, full size and thumbnail; never secrets or caches", async () => {
		const src = makeLibrary();
		const ids = await seed(src);
		const folder = tmp("exports");
		const r = await src.core.exportEverything({ folder });
		expect(r).toEqual({ ok: true, path: join(folder, "compendium-export-2026-11-10.zip"), covers: 3, images: 0, missing: 0 });
		const path = (r as { path: string }).path;
		expect(readdirSync(folder)).toEqual(["compendium-export-2026-11-10.zip"]); // the temporary file was renamed
		expect(Bun.spawnSync(["/usr/bin/unzip", "-tq", path]).exitCode).toBe(0); // macOS's own unzip reads it

		const zip = openZip(path);
		try {
			const names = zip.entries.map((e) => e.name).sort();
			expect(names).toEqual(
				[
					BACKUP_IN_ZIP,
					`covers/full/${ids.zine}.png`,
					`covers/full/${ids.dune}.jpg`,
					`covers/full/${ids.album}.png`,
					`covers/thumb/${ids.zine}.jpg`,
					`covers/thumb/${ids.dune}.jpg`,
					`covers/thumb/${ids.album}.jpg`,
				].sort(),
			);
			// Covers go in as they are (they're compressed already); the backup is deflated.
			expect(zip.entries.filter((e) => e.name.startsWith("covers/")).every((e) => e.method === 0)).toBe(true);
			expect(zip.entries.find((e) => e.name === BACKUP_IN_ZIP)!.method).toBe(8);
		} finally {
			zip.close();
		}
		const text = readBackupInZip(path);
		const backup = JSON.parse(text);
		expect(backup).toMatchObject({ format_version: 1, schema_version: currentSchemaVersion(src.db), app_version: "0.1.0-test" });
		expect(backup.works).toHaveLength(4);
		expect(backup.works.every((w: object) => !("raw" in w))).toBe(true);
		expect(text).not.toContain("igdb_token_expires");
		expect(text).not.toContain('\\"cached\\":true');
		expect(Object.keys(backup)).not.toContain("api_cache");
		expect(Object.keys(backup)).not.toContain("img_cache");

		// A second export the same day gets its own name; a cover file that's gone is counted, not fatal.
		rmSync(join(src.dataDir, "covers", "full", `${ids.dune}.jpg`));
		expect(await src.core.exportEverything({ folder })).toEqual({ ok: true, path: join(folder, "compendium-export-2026-11-10-2.zip"), covers: 2, images: 0, missing: 1 });
		expect(await src.core.exportEverything({ folder: join(folder, "nope") })).toEqual({ ok: false, error: "Choose a folder to export to." });
	});

	test("round trip: export → restore into a fresh data folder gives identical tables and cover files, with no network", async () => {
		const src = makeLibrary();
		await seed(src);
		const { path } = (await src.core.exportEverything({ folder: tmp("exports") })) as { path: string };

		const dst = makeLibrary();
		expect(await dst.core.restoreBackup({ path })).toEqual({ ok: true });
		expect(dump(dst.db)).toEqual(dump(src.db));
		const covers = filesIn(join(dst.dataDir, "covers"));
		expect(covers).toEqual(filesIn(join(src.dataDir, "covers")));
		expect(Object.keys(covers)).toHaveLength(6);
		expect(dst.fetched).toEqual([]);
		// The staging folder is gone, and the search image cache never travelled.
		expect(filesIn(join(dst.dataDir, "tmp"))).toEqual({});
		expect(existsSync(join(dst.dataDir, "cache"))).toBe(false);
	});

	test("an export unzipped and zipped again by another tool still restores", async () => {
		const src = makeLibrary();
		await seed(src);
		const { path } = (await src.core.exportEverything({ folder: tmp("exports") })) as { path: string };
		const unpacked = tmp("unpacked");
		expect(Bun.spawnSync(["/usr/bin/ditto", "-x", "-k", path, unpacked]).exitCode).toBe(0);
		const rezipped = join(tmp("rezipped"), "again.zip");
		expect(Bun.spawnSync(["/usr/bin/zip", "-qr", rezipped, "."], { cwd: unpacked }).exitCode).toBe(0);

		const dst = makeLibrary();
		expect(await dst.core.restoreBackup({ path: rezipped })).toEqual({ ok: true });
		expect(dump(dst.db)).toEqual(dump(src.db));
		expect(filesIn(join(dst.dataDir, "covers"))).toEqual(filesIn(join(src.dataDir, "covers")));
	});
});

describe("restoring keeps what was there", () => {
	test("the library before is kept twice: a backup listed under Restore, and the database file set aside", async () => {
		const lib = makeLibrary();
		transaction(lib.db, () => entries.insertEntry({ db: lib.db }, insertManualWork(lib.db, { title: "Berserk", kind: "manga" }), { status: "hiatus" }));
		const { path } = (await lib.core.backupNow({})) as { path: string };
		transaction(lib.db, () => entries.insertEntry({ db: lib.db }, insertManualWork(lib.db, { title: "Monster", kind: "manga" }), { status: "backlog" }));
		lib.db.query("INSERT INTO import_sessions (id, origin, created_at) VALUES ('imp1', 'letterboxd', '2026-11-10T00:00:00.000Z')").run();

		expect(await lib.core.restoreBackup({ path })).toEqual({ ok: true });
		expect(lib.db.query("SELECT title FROM works").all()).toEqual([{ title: "Berserk" }]);
		// Like a fresh database: imports from the library that was replaced are gone with it.
		expect(lib.db.query("SELECT COUNT(*) AS n FROM import_sessions").get()).toEqual({ n: 0 });
		const bak = readdirSync(lib.dataDir).filter((f) => f.startsWith("compendium.db.bak-"));
		expect(bak).toEqual(["compendium.db.bak-2026-11-10-0900"]);
		const old = new Database(join(lib.dataDir, bak[0]!), { readonly: true });
		try {
			expect(old.query("SELECT title FROM works ORDER BY title").all()).toEqual([{ title: "Berserk" }, { title: "Monster" }]);
			expect(old.query("SELECT id FROM import_sessions").all()).toEqual([{ id: "imp1" }]);
		} finally {
			old.close();
		}
		expect((await lib.core.listBackups({})).some((b) => b.path.includes("compendium-before-restore-2026-11-10-0900"))).toBe(true);
	});

	test("the backup folder is this Mac's own choice, never the restored file's", async () => {
		const src = makeLibrary(); // has a backup_dir of its own
		const { path } = (await src.core.backupNow({})) as { path: string };
		expect(JSON.parse(readFileSync(path, "utf8")).settings.map((s: { key: string }) => s.key)).toContain("backup_dir");
		const db = openDatabase(":memory:");
		migrate(db);
		const dataDir = tmp("data");
		expect(await createBackupService({ db, dataDir, appVersion: "0", clock }).restoreBackup({ path })).toEqual({ ok: true });
		expect(getSetting(db, "backup_dir")).toBeNull();
	});
});

describe("a bad file leaves the library exactly as it was", () => {
	test("a truncated ZIP, no backup inside, a newer schema, unsafe names, a corrupt cover, broken JSON, not a ZIP", async () => {
		const lib = makeLibrary();
		await seed(lib);
		const { path: good } = (await lib.core.exportEverything({ folder: tmp("exports") })) as { path: string };
		const bytes = new Uint8Array(readFileSync(good));
		const json = readBackupInZip(good);
		const backup = JSON.parse(json);

		// Flip a byte in the middle of the first cover's data, so its checksum fails.
		const zip = openZip(good);
		const cover = zip.entries.find((e) => e.name.startsWith("covers/full/"))!;
		zip.close();
		const corrupt = bytes.slice();
		const dataStart = cover.offset + 30 + (bytes[cover.offset + 26]! | (bytes[cover.offset + 27]! << 8)) + (bytes[cover.offset + 28]! | (bytes[cover.offset + 29]! << 8));
		corrupt[dataStart + Math.floor(cover.compressedSize / 2)]! ^= 0xff;

		const dir = tmp("bad");
		const write = (name: string, data: Uint8Array) => {
			writeFileSync(join(dir, name), data);
			return join(dir, name);
		};
		const cases: [string, string][] = [
			[write("cut.zip", bytes.slice(0, Math.floor(bytes.length / 2))), "That ZIP is damaged or incomplete."],
			[write("covers-only.zip", zipSync({ [`covers/full/${cover.name.split("/")[2]}`]: makeImage(10, 10, "png") })), "That ZIP has no Compendium backup in it."],
			[write("newer.zip", zipSync({ [BACKUP_IN_ZIP]: strToU8(JSON.stringify({ ...backup, schema_version: 99 })) })), "made by a newer version"],
			[write("escape.zip", zipSync({ [BACKUP_IN_ZIP]: strToU8(json), "../x": strToU8("hi") })), "“../x” that points outside it"],
			[write("deep-escape.zip", zipSync({ [BACKUP_IN_ZIP]: strToU8(json), "covers/full/../../../x": strToU8("hi") })), "points outside it"],
			[write("absolute.zip", zipSync({ [BACKUP_IN_ZIP]: strToU8(json), "/tmp/x": strToU8("hi") })), "points outside it"],
			[write("corrupt.zip", corrupt), "That ZIP is damaged or incomplete."],
			[write("broken-json.zip", zipSync({ [BACKUP_IN_ZIP]: strToU8("{ nope") })), "The backup in that ZIP isn't valid JSON."],
			[write("text.zip", strToU8("not a zip at all")), "That ZIP is damaged or incomplete."],
			[write("notes.txt", strToU8("hello")), "Choose a .json backup or an export .zip."],
		];

		const before = { rows: dump(lib.db), data: filesIn(lib.dataDir), backups: filesIn(lib.backupDir) };
		for (const [path, error] of cases) {
			const r = await lib.core.restoreBackup({ path });
			expect({ file: path.split("/").pop(), r }).toEqual({ file: path.split("/").pop(), r: { ok: false, error: expect.stringContaining(error) } });
		}
		expect(dump(lib.db)).toEqual(before.rows);
		expect(filesIn(lib.dataDir)).toEqual(before.data); // no covers touched, no staging left, no database set aside
		expect(filesIn(lib.backupDir)).toEqual(before.backups);
		expect(lib.fetched).toEqual([]);
	});

	test("entry dates may be a year, a month or a day; anything else, or an unsafe id, is refused", async () => {
		const lib = makeLibrary();
		transaction(lib.db, () => entries.insertEntry({ db: lib.db }, insertManualWork(lib.db, { title: "Berserk", kind: "manga" }), { status: "completed" }));
		lib.db.query("UPDATE entries SET started_on = '1997', finished_on = '2019-03'").run();
		const { path } = (await lib.core.backupNow({})) as { path: string };
		const good = JSON.parse(readFileSync(path, "utf8"));
		expect(good.entries[0]).toMatchObject({ started_on: "1997", finished_on: "2019-03" });

		const dir = tmp("dates");
		const restore = async (name: string, change: (b: typeof good) => void) => {
			const b = structuredClone(good);
			change(b);
			writeFileSync(join(dir, name), JSON.stringify(b));
			return lib.core.restoreBackup({ path: join(dir, name) });
		};
		expect(await restore("day.json", (b) => (b.entries[0].finished_on = "2019-03-04"))).toEqual({ ok: true });
		expect(lib.db.query("SELECT started_on, finished_on FROM entries").get()).toEqual({ started_on: "1997", finished_on: "2019-03-04" });
		const before = dump(lib.db);
		for (const bad of ["2019-13", "March 2019", "2019-02-30", "19"]) {
			expect(await restore("bad.json", (b) => (b.entries[0].finished_on = bad))).toEqual({ ok: false, error: `The backup has an entry with a date that isn't one ("${bad}").` });
		}
		expect(await restore("id.json", (b) => (b.works[0].id = "../../escape"))).toEqual({ ok: false, error: "The backup has a work with a broken id or cover file name." });
		expect(await restore("file.json", (b) => (b.works[0].cover_file = "../x.jpg"))).toEqual({ ok: false, error: "The backup has a work with a broken id or cover file name." });
		expect(dump(lib.db)).toEqual(before);
	});

	test("a backup from schema 2 (before work details and tier ranks) still restores", async () => {
		const lib = makeLibrary();
		transaction(lib.db, () => entries.insertEntry({ db: lib.db }, insertManualWork(lib.db, { title: "Berserk", kind: "manga", releaseDate: "1989" }), { status: "hiatus", rating: 10 }));
		const { path } = (await lib.core.backupNow({})) as { path: string };
		const old = JSON.parse(readFileSync(path, "utf8"));
		old.schema_version = 2;
		for (const w of old.works) {
			delete w.release_date;
			delete w.details;
		}
		for (const e of old.entries) delete e.tier_rank;
		const oldPath = join(tmp("old"), "compendium-backup-2026-01-01-0900.json");
		writeFileSync(oldPath, JSON.stringify(old));
		const dst = makeLibrary();
		expect(await dst.core.restoreBackup({ path: oldPath })).toEqual({ ok: true });
		expect(dst.db.query("SELECT title, release_date, details FROM works").get()).toEqual({ title: "Berserk", release_date: null, details: "{}" });
		expect(dst.db.query("SELECT rating, tier_rank FROM entries").get()).toEqual({ rating: 10, tier_rank: null });
	});
});

describe("zip.ts", () => {
	test("names that would land outside the folder are unsafe", () => {
		for (const ok of [BACKUP_IN_ZIP, "covers/full/01ABC.jpg", "covers/", "__MACOSX/._x"]) expect(isSafeEntryName(ok)).toBe(true);
		for (const bad of ["../x", "covers/../../x", "/etc/passwd", "C:/x", "a\\b", "a//b", "./x", "", "x/.."]) expect(isSafeEntryName(bad)).toBe(false);
	});

	test("written one file at a time, read back by its table of contents, checked by size and CRC", () => {
		const path = join(tmp("zip"), "t.zip");
		const fd = openSync(path, "w");
		const zip = new ZipWriter(fd);
		const big = new Uint8Array(200_000).map((_, i) => i % 251);
		zip.add("a.txt", strToU8("hello ".repeat(1000)), true);
		zip.add("dir/b.bin", big, false);
		zip.end();
		closeSync(fd);
		const read = openZip(path);
		try {
			expect(read.entries.map((e) => [e.name, e.method, e.size])).toEqual([
				["a.txt", 8, 6000],
				["dir/b.bin", 0, 200_000],
			]);
			expect(strFromU8(read.read(read.entries[0]!, 10_000))).toBe("hello ".repeat(1000));
			expect(sha(read.read(read.entries[1]!, 1e6))).toBe(sha(big));
			expect(() => read.read(read.entries[1]!, 1000)).toThrow("too big");
		} finally {
			read.close();
		}
	});
});
