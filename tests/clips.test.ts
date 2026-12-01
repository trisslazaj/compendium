import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { createCore, type Shell } from "../src/core/app";
import { BACKUP_IN_ZIP, snapshot } from "../src/core/backup";
import { CLIPS_DIR, clipsForWork, createClip, createClipService, deleteClip, getClip, getClipMap, listClips, relateClips, restoreClip, unrelateClips, updateClip } from "../src/core/clips";
import { createCommands } from "../src/core/command";
import { excerptOf } from "../src/shared/excerpt";
import { openDatabase, transaction, type Db } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { readImageHeader } from "../src/core/imageHeader";
import { memoryStore } from "../src/core/secrets";
import { setSetting } from "../src/core/settings";
import { insertManualWork } from "../src/core/works";
import { openZip } from "../src/core/zip";
import type { CoreApi, Kind, Status, WorkInput } from "../src/shared/rpc";

// The Commonplace's notes (clips in the code): migration 006, pictures read from their bytes, making,
// changing, deleting and undoing notes, the wall with entry notes mixed in, a work's notes in reading
// order, notes related to each other (migration 007) and the map of them, the command bar's delete,
// and notes in backups and Export Everything.
// Temp folders only.

const dirs: string[] = [];
afterAll(() => {
	for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
const tmp = (name: string) => {
	const d = mkdtempSync(join(tmpdir(), `compendium-${name}-`));
	dirs.push(d);
	return d;
};
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const sha = (b: Uint8Array) => new Bun.CryptoHasher("sha256").update(b).digest("hex");

/** A real image made with sips from a small BMP, as PNG, JPEG or GIF. `tint` makes each one different. */
function makeImage(w: number, h: number, format: "png" | "jpeg" | "gif", tint = 0): Uint8Array {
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
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) bmp.set([(x * 9 + tint * 40) & 255, (y * 7) & 255, (tint * 70) & 255], 54 + y * rowSize + x * 3);
	const dir = tmp("img");
	writeFileSync(join(dir, "in.bmp"), bmp);
	const out = join(dir, `out.${format}`);
	const r = Bun.spawnSync(["/usr/bin/sips", "-s", "format", format, join(dir, "in.bmp"), "--out", out]);
	if (r.exitCode !== 0) throw new Error(r.stderr.toString());
	return new Uint8Array(readFileSync(out));
}

/** Just enough of a WebP file for its header: the RIFF wrapper and the first chunk. */
function webpHeader(chunk: "VP8 " | "VP8L" | "VP8X", w: number, h: number): Uint8Array {
	const b = new Uint8Array(30);
	const dv = new DataView(b.buffer);
	b.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
	dv.setUint32(4, 22, true);
	b.set([..."WEBP"].map((c) => c.charCodeAt(0)), 8);
	b.set([...chunk].map((c) => c.charCodeAt(0)), 12);
	dv.setUint32(16, 10, true);
	if (chunk === "VP8 ") {
		b.set([0x9d, 0x01, 0x2a], 23);
		dv.setUint16(26, w, true);
		dv.setUint16(28, h, true);
	} else if (chunk === "VP8L") {
		b[20] = 0x2f;
		dv.setUint32(21, ((w - 1) | ((h - 1) << 14)) >>> 0, true);
	} else {
		b.set([(w - 1) & 255, ((w - 1) >> 8) & 255, ((w - 1) >> 16) & 255], 24);
		b.set([(h - 1) & 255, ((h - 1) >> 8) & 255, ((h - 1) >> 16) & 255], 27);
	}
	return b;
}

/** A JPEG with an EXIF orientation tag spliced in after its first marker (as a phone camera writes it). */
function withOrientation(jpeg: Uint8Array, orientation: number, little: boolean): Uint8Array {
	const u16 = (v: number) => (little ? [v & 255, v >> 8] : [v >> 8, v & 255]);
	const u32 = (v: number) => (little ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
	const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u32(0)];
	const payload = [..."Exif"].map((c) => c.charCodeAt(0)).concat([0, 0], tiff);
	const app1 = [0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload];
	return new Uint8Array([...jpeg.slice(0, 2), ...app1, ...jpeg.slice(2)]);
}

// 11 Nov 2026, 9:00 local; advance() moves it on a minute.
function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	let t = new Date(2026, 10, 11, 9, 0).getTime();
	const clock = Object.assign(() => new Date(t), { advance: (ms = 60_000) => (t += ms) });
	const dataDir = tmp("clips-data");
	const ctx = { db, dataDir, clock };
	const entryCtx = { db, clock, origin: "app" as const };
	/** A work in your library. */
	const add = (title: string, kind: Kind, status: Status = "in_progress", extra: Partial<entries.EntryInit> = {}, work: Partial<WorkInput> = {}) =>
		transaction(db, () => {
			const workId = insertManualWork(db, { title, kind, ...work }, clock);
			return { workId, entryId: entries.insertEntry(entryCtx, workId, { status, ...extra }) };
		});
	/** A stored work that isn't in your library. */
	const stored = (title: string, kind: Kind) => transaction(db, () => insertManualWork(db, { title, kind }, clock));
	const make = (input: { body?: string; image?: Uint8Array; workIds?: string[] }) => {
		clock.advance();
		return createClip(ctx, { body: input.body ?? "", workIds: input.workIds ?? [], image: input.image ? { data: b64(input.image) } : undefined });
	};
	const stamps = (clipId: string) =>
		db.query("SELECT work_id, at_progress FROM clip_works WHERE clip_id = ? ORDER BY rowid").all(clipId) as { work_id: string; at_progress: string | null }[];
	const files = () => (existsSync(join(dataDir, CLIPS_DIR)) ? readdirSync(join(dataDir, CLIPS_DIR)).sort() : []);
	return { db, clock, dataDir, ctx, entryCtx, add, stored, make, stamps, files, service: createClipService(ctx) };
}

// --- the schema -----------------------------------------------------------------------------------

describe("migration 006: clips, clip_works, clips_fts", () => {
	const NOW = "2026-11-11T12:00:00.000Z";
	const insert = (db: Db, cols: string, values: unknown[]) =>
		db.query(`INSERT INTO clips (${cols}, created_at, updated_at) VALUES (${values.map(() => "?").join(", ")}, ?, ?)`).run(...(values as string[]), NOW, NOW);

	test("a clip needs words or a picture, and a picture needs its size", () => {
		const { db } = setup();
		expect(() => insert(db, "id", ["c0"])).toThrow("CHECK constraint failed");
		expect(() => insert(db, "id, image_file", ["c0", "A.png"])).toThrow("CHECK constraint failed");
		expect(() => insert(db, "id, image_file, image_w, image_h", ["c0", "A.png", 0, 10])).toThrow("CHECK constraint failed");
		insert(db, "id, body", ["c1", "words"]);
		insert(db, "id, image_file, image_w, image_h", ["c2", "A.png", 10, 20]);
		expect(db.query("SELECT COUNT(*) AS n FROM clips").get()).toEqual({ n: 2 });
	});

	test("deleting a work lets go of its links; the clip stays, unattached. Deleting a clip takes its links", () => {
		const s = setup();
		const a = s.stored("Berserk", "manga");
		const b = s.stored("Berserk", "anime");
		const id = s.make({ body: "Struggle", workIds: [a, b] });
		s.db.query("DELETE FROM works WHERE id = ?").run(a);
		expect(s.stamps(id).map((r) => r.work_id)).toEqual([b]);
		expect(getClip(s.db, id)?.body).toBe("Struggle");
		s.db.query("DELETE FROM clips WHERE id = ?").run(id);
		expect(s.db.query("SELECT COUNT(*) AS n FROM clip_works").get()).toEqual({ n: 0 });
		expect(s.db.query("PRAGMA foreign_key_check").all()).toEqual([]);
	});

	test("full-text search follows inserts, edits and deletes, accents folded", () => {
		const { db } = setup();
		const find = (q: string) => (db.query("SELECT clip_id FROM clips_fts WHERE clips_fts MATCH ?").all(`"${q}"`) as { clip_id: string }[]).map((r) => r.clip_id);
		insert(db, "id, body", ["c1", "A résumé of the essence"]);
		expect(find("essence")).toEqual(["c1"]);
		expect(find("RESUME")).toEqual(["c1"]);
		db.query("UPDATE clips SET body = 'Something else' WHERE id = 'c1'").run();
		expect(find("essence")).toEqual([]);
		expect(find("thing")).toEqual(["c1"]);
		db.query("DELETE FROM clips WHERE id = 'c1'").run();
		expect(find("thing")).toEqual([]);
	});
});

// --- pictures --------------------------------------------------------------------------------------

describe("a picture's type and size, from its first bytes", () => {
	test("PNG, JPEG and GIF made by sips", () => {
		expect(readImageHeader(makeImage(40, 20, "png"))).toEqual({ type: "png", width: 40, height: 20 });
		expect(readImageHeader(makeImage(33, 51, "jpeg"))).toEqual({ type: "jpg", width: 33, height: 51 });
		expect(readImageHeader(makeImage(7, 5, "gif"))).toEqual({ type: "gif", width: 7, height: 5 });
	});

	test("WebP, all three encodings", () => {
		expect(readImageHeader(webpHeader("VP8 ", 640, 480))).toEqual({ type: "webp", width: 640, height: 480 });
		expect(readImageHeader(webpHeader("VP8L", 1000, 3000))).toEqual({ type: "webp", width: 1000, height: 3000 });
		expect(readImageHeader(webpHeader("VP8X", 4000, 70000))).toEqual({ type: "webp", width: 4000, height: 70000 });
	});

	test("a JPEG turned a quarter by its EXIF orientation is as tall as it shows", () => {
		const jpeg = makeImage(40, 20, "jpeg");
		for (const little of [false, true]) {
			expect(readImageHeader(withOrientation(jpeg, 6, little))).toEqual({ type: "jpg", width: 20, height: 40 });
			expect(readImageHeader(withOrientation(jpeg, 8, little))).toEqual({ type: "jpg", width: 20, height: 40 });
			expect(readImageHeader(withOrientation(jpeg, 3, little))).toEqual({ type: "jpg", width: 40, height: 20 });
		}
	});

	test("anything else is no picture: HEIC, TIFF, BMP, text, a cut-off file", () => {
		const heic = new Uint8Array([0, 0, 0, 24, ...[..."ftypheic"].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
		expect(readImageHeader(heic)).toBeNull();
		expect(readImageHeader(new Uint8Array([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]))).toBeNull();
		expect(readImageHeader(new Uint8Array([0x42, 0x4d, 1, 2, 3, 4]))).toBeNull();
		expect(readImageHeader(strToU8("just some words, not a picture at all"))).toBeNull();
		expect(readImageHeader(makeImage(40, 20, "png").slice(0, 20))).toBeNull();
		expect(readImageHeader(makeImage(40, 20, "jpeg").slice(0, 30))).toBeNull();
		expect(readImageHeader(new Uint8Array())).toBeNull();
	});
});

// --- making, changing, deleting ---------------------------------------------------------------------

describe("making and changing notes", () => {
	test("words only: kept as typed (a URL stays plain text), ends trimmed", async () => {
		const s = setup();
		const r = await s.service.createClip({ body: "  Read this later: https://example.com/a?b=c  \r\n", workIds: [] });
		if (!r.ok) throw new Error(r.error);
		expect(r.clip).toEqual({
			id: expect.any(String),
			source: "clip",
			body: "Read this later: https://example.com/a?b=c",
			image: null,
			works: [],
			entryId: null,
			related: [],
			createdAt: new Date(2026, 10, 11, 9, 0).toISOString(),
			updatedAt: new Date(2026, 10, 11, 9, 0).toISOString(),
		});
		expect(s.files()).toEqual([]);
	});

	test("a picture: stored in clips/ under a name made here, its type from the bytes, its size on the view", async () => {
		const s = setup();
		const png = makeImage(40, 60, "png", 1);
		// The declared type says JPEG; the bytes say PNG, and the bytes win.
		const r = await s.service.createClip({ body: "", workIds: [], image: { data: `data:image/jpeg;base64,${b64(png)}` } });
		if (!r.ok) throw new Error(r.error);
		const [name] = s.files();
		expect(name).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}\.png$/);
		expect(sha(readFileSync(join(s.dataDir, CLIPS_DIR, name!)))).toBe(sha(png));
		expect(r.clip.image).toEqual({ url: `appdata://clips/${name}`, width: 40, height: 60 });
		expect(r.clip.body).toBe("");
		// Nothing left behind in tmp/.
		expect(readdirSync(join(s.dataDir, "tmp"))).toEqual([]);
	});

	test("refused, with nothing written: no words and no picture, not a picture, over 15 MB, a work that isn't stored", async () => {
		const s = setup();
		const fail = async (p: Parameters<CoreApi["createClip"]>[0]) => {
			const r = await s.service.createClip(p);
			expect(r.ok).toBe(false);
			return (r as { error: string }).error;
		};
		expect(await fail({ body: " \n\t ", workIds: [] })).toBe("A note needs some words or a picture.");
		expect(await fail({ body: "x", workIds: [], image: { data: b64(strToU8("<svg xmlns='http://www.w3.org/2000/svg'/>")) } })).toBe(
			"A note can keep a PNG, JPEG, WebP or GIF picture, and that isn't one.",
		);
		const big = new Uint8Array(15 * 1024 * 1024 + 1);
		big.set(makeImage(4, 4, "png"));
		expect(await fail({ body: "x", workIds: [], image: { data: b64(big) } })).toBe("That picture is over 15 MB.");
		expect(await fail({ body: "x", workIds: [], image: { data: "not base64!" } })).toBe("That picture didn't arrive in one piece.");
		expect(await fail({ body: "x", workIds: ["no-such-work"], image: { data: b64(makeImage(4, 4, "png")) } })).toBe(
			"One of those works isn't in Compendium any more.",
		);
		expect(s.db.query("SELECT COUNT(*) AS n FROM clips").get()).toEqual({ n: 0 });
		expect(s.files()).toEqual([]);
	});

	test("attaching stamps where each work's entry is: a chapter, a season and episode, nothing without progress or an entry", () => {
		const s = setup();
		const tbate = s.add("The Beginning After the End", "manhwa", "in_progress", { progress: { value: 249 } });
		const severance = s.add("Severance", "show", "in_progress", { progress: { season: 2, value: 4 } });
		const dune = s.add("Dune", "book", "backlog");
		const browsed = s.stored("Vagabond", "manga");
		const id = s.make({ body: "Arthur's choice", workIds: [tbate.workId, severance.workId, dune.workId, browsed, tbate.workId] });
		expect(s.stamps(id)).toEqual([
			{ work_id: tbate.workId, at_progress: '{"season":null,"value":249,"unit":"chapter","text":null}' },
			{ work_id: severance.workId, at_progress: '{"season":2,"value":4,"unit":"episode","text":null}' },
			{ work_id: dune.workId, at_progress: null },
			{ work_id: browsed, at_progress: null },
		]);
		const view = getClip(s.db, id)!;
		expect(view.works.map((w) => [w.title, w.kind, w.positionText, w.thumb])).toEqual([
			["The Beginning After the End", "manhwa", "Ch. 249", null],
			["Severance", "show", "S2 E4", null],
			["Dune", "book", null, null],
			["Vagabond", "manga", null, null],
		]);
	});

	test("re-saving keeps the stamps; a newly attached work is stamped now; a work left out is let go", () => {
		const s = setup();
		const tbate = s.add("TBATE", "manhwa", "in_progress", { progress: { value: 249 } });
		const novel = s.add("TBATE", "web_novel", "in_progress", { progress: { value: 7, unit: "volume" } });
		const id = s.make({ body: "first", workIds: [tbate.workId] });
		entries.updateEntry(s.entryCtx, tbate.entryId, { progress: { value: 300 } });
		entries.updateEntry(s.entryCtx, novel.entryId, { progress: { value: 8 } });

		s.clock.advance();
		updateClip(s.ctx, { id, body: "second", workIds: [tbate.workId, novel.workId] });
		expect(getClip(s.db, id)!.works.map((w) => w.positionText)).toEqual(["Ch. 249", "Vol. 8"]);

		s.clock.advance();
		updateClip(s.ctx, { id, workIds: [novel.workId] });
		expect(getClip(s.db, id)!.works.map((w) => [w.workId, w.positionText])).toEqual([[novel.workId, "Vol. 8"]]);
		// Attached again later: stamped again, at where it is then.
		updateClip(s.ctx, { id, workIds: [novel.workId, tbate.workId] });
		expect(getClip(s.db, id)!.works.map((w) => w.positionText)).toEqual(["Vol. 8", "Ch. 300"]);
	});

	test("updated_at moves only when something changed", () => {
		const s = setup();
		const w = s.add("Dune", "book");
		const id = s.make({ body: "spice", workIds: [w.workId] });
		const created = getClip(s.db, id)!;
		s.clock.advance();
		updateClip(s.ctx, { id, body: " spice ", workIds: [w.workId] });
		expect(getClip(s.db, id)).toEqual(created);
		s.clock.advance();
		updateClip(s.ctx, { id, body: "the spice" });
		const edited = getClip(s.db, id)!;
		expect(edited.updatedAt > created.updatedAt).toBe(true);
		expect(edited.createdAt).toBe(created.createdAt);
	});

	test("a picture replaced or removed takes its old file with it; removing the last thing a note has is refused", async () => {
		const s = setup();
		const id = s.make({ body: "", image: makeImage(10, 10, "png", 1) });
		const [first] = s.files();
		updateClip(s.ctx, { id, image: { data: b64(makeImage(30, 20, "gif", 2)) } });
		const [second] = s.files();
		expect(second).not.toBe(first);
		expect(second).toEndWith(".gif");
		expect(getClip(s.db, id)!.image).toMatchObject({ width: 30, height: 20 });
		const r = await s.service.updateClip({ id, removeImage: true });
		expect(r).toEqual({ ok: false, error: "A note needs some words or a picture." });
		expect(s.files()).toEqual([second!]);
		updateClip(s.ctx, { id, body: "now with words", removeImage: true });
		expect(s.files()).toEqual([]);
		expect(getClip(s.db, id)!.image).toBeNull();
		expect(await s.service.updateClip({ id: "nope", body: "x" })).toEqual({ ok: false, error: "That note no longer exists." });
	});
});

describe("deleting a note, and Undo", () => {
	test("Undo puts back the row, its rowid and times, its links and stamps, and the picture byte for byte", async () => {
		const s = setup();
		const a = s.add("Berserk", "manga", "in_progress", { progress: { value: 300 } });
		const b = s.stored("Berserk", "anime");
		const png = makeImage(20, 30, "png", 3);
		s.make({ body: "an earlier note" });
		const id = s.make({ body: "The Eclipse", image: png, workIds: [a.workId, b] });
		s.make({ body: "a later note" });
		const clipRow = () => s.db.query("SELECT rowid AS _rowid, * FROM clips WHERE id = ?").get(id);
		const linkRows = () => s.db.query("SELECT rowid AS _rowid, * FROM clip_works WHERE clip_id = ? ORDER BY rowid").all(id);
		const before = { clip: JSON.stringify(clipRow()), links: JSON.stringify(linkRows()), files: s.files() };

		const del = await s.service.deleteClip({ id });
		if (!del.ok) throw new Error(del.error);
		expect(clipRow()).toBeNull();
		expect(linkRows()).toEqual([]);
		expect(s.files().length).toBe(before.files.length - 1);
		expect(listClips(s.db, { query: "eclipse" }).items).toEqual([]);

		expect(await s.service.undoDeleteClip({ token: "wrong" })).toEqual({ ok: false, error: "Only the last deleted note can come back." });
		const back = await s.service.undoDeleteClip({ token: del.undo });
		if (!back.ok) throw new Error(back.error);
		expect(JSON.stringify(clipRow())).toBe(before.clip);
		expect(JSON.stringify(linkRows())).toBe(before.links);
		expect(s.files()).toEqual(before.files);
		expect(sha(readFileSync(join(s.dataDir, CLIPS_DIR, back.clip.image!.url.split("/").pop()!)))).toBe(sha(png));
		expect(listClips(s.db, { query: "eclipse" }).items.map((i) => i.id)).toEqual([id]);
		// The token is spent.
		expect((await s.service.undoDeleteClip({ token: del.undo })).ok).toBe(false);
	});

	test("a work gone in the meantime is left out; a note that's back already isn't doubled", () => {
		const s = setup();
		const a = s.stored("A", "book");
		const b = s.stored("B", "book");
		const id = s.make({ body: "both", workIds: [a, b] });
		const snap = deleteClip(s.ctx, id)!;
		s.db.query("DELETE FROM works WHERE id = ?").run(a);
		restoreClip(s.ctx, snap);
		expect(getClip(s.db, id)!.works.map((w) => w.workId)).toEqual([b]);
		expect(() => restoreClip(s.ctx, snap)).toThrow("That note is already back.");
		expect(deleteClip(s.ctx, "nope")).toBeNull();
	});
});

// --- the wall --------------------------------------------------------------------------------------

describe("the wall", () => {
	/** Notes and entries at known times: a note made at import (no note event), then edits in the app. */
	function wall() {
		const s = setup();
		const imported = s.add("Berserk", "manga", "hiatus", { progress: { value: 371 }, note: "RIP Miura" }); // 09:00
		s.clock.advance();
		const dune = s.add("Dune", "book", "completed"); // 09:01
		const c1 = s.make({ body: "Fear is the mind-killer.", workIds: [dune.workId] }); // 09:02
		s.clock.advance();
		entries.updateEntry(s.entryCtx, dune.entryId, { rating: 10, why: "It taught me patience" }); // 09:03
		const c2 = s.make({ body: "", image: makeImage(8, 12, "png"), workIds: [imported.workId] }); // 09:04
		s.clock.advance();
		entries.updateEntry(s.entryCtx, dune.entryId, { note: "Reread every few years" }); // 09:05
		const c3 = s.make({ body: "A thought about nothing in particular" }); // 09:06
		return { ...s, imported, dune, c1, c2, c3 };
	}

	test("newest first: your notes, and every entry's note and “what it changed”, read live", () => {
		const w = wall();
		const page = listClips(w.db, {});
		expect(page.next).toBeNull();
		const at = (minute: number) => new Date(2026, 10, 11, 9, minute).toISOString();
		expect(page.items.map((i) => [i.source, i.body, i.createdAt])).toEqual([
			["clip", "A thought about nothing in particular", at(6)],
			["entry_note", "Reread every few years", at(5)], // the time of its note event
			["clip", "", at(4)],
			["entry_why", "It taught me patience", at(3)],
			["clip", "Fear is the mind-killer.", at(2)],
			["entry_note", "RIP Miura", at(0)], // written with the entry, so no note event: the entry's updated_at
		]);
		const note = page.items[1]!;
		expect(note).toMatchObject({ id: `entry_note:${w.dune.entryId}`, entryId: w.dune.entryId, image: null });
		expect(note.works).toEqual([{ workId: w.dune.workId, title: "Dune", kind: "book", thumb: null, coverColor: null, positionText: null }]);
		expect(page.items[2]!.works.map((x) => x.positionText)).toEqual(["Ch. 371"]);
	});

	test("pages: every item exactly once, in order", () => {
		const w = wall();
		const all = listClips(w.db, {}).items.map((i) => i.id);
		const seen: string[] = [];
		let before: string | null = null;
		do {
			const page = listClips(w.db, { before, limit: 2 });
			expect(page.items.length).toBeLessThanOrEqual(2);
			seen.push(...page.items.map((i) => i.id));
			before = page.next;
		} while (before);
		expect(seen).toEqual(all);
	});

	test("one work's items; and search: clips by full-text (or LIKE under 3 letters), entry texts by LIKE", () => {
		const w = wall();
		const ids = (p: Parameters<typeof listClips>[1]) => listClips(w.db, p).items.map((i) => i.id);
		expect(ids({ workId: w.dune.workId })).toEqual([`entry_note:${w.dune.entryId}`, `entry_why:${w.dune.entryId}`, w.c1]);
		expect(ids({ workId: w.imported.workId })).toEqual([w.c2, `entry_note:${w.imported.entryId}`]);
		expect(ids({ query: "mind-kill" })).toEqual([w.c1]);
		expect(ids({ query: "PATIENCE" })).toEqual([`entry_why:${w.dune.entryId}`]);
		expect(ids({ query: "ri" })).toEqual([`entry_note:${w.imported.entryId}`]);
		expect(ids({ query: "ar" })).toEqual([w.c3, `entry_note:${w.dune.entryId}`, w.c1]);
		expect(ids({ query: "100%" })).toEqual([]);
		expect(ids({ query: "fear", workId: w.imported.workId })).toEqual([]);
	});

	test("an entry's note cleared, or the entry removed, leaves the wall with it", () => {
		const w = wall();
		entries.updateEntry(w.entryCtx, w.dune.entryId, { note: null });
		expect(listClips(w.db, { workId: w.dune.workId }).items.map((i) => i.source)).toEqual(["entry_why", "clip"]);
		entries.deleteEntry(w.db, w.imported.entryId);
		expect(listClips(w.db, { workId: w.imported.workId }).items.map((i) => i.id)).toEqual([w.c2]);
	});
});

describe("notes related to each other", () => {
	/** Two works with entries, Dune's with a note and a why, and three notes of your own. */
	function related() {
		const s = setup();
		const dune = s.add("Dune", "book", "completed", { note: "Reread every few years", why: "It taught me patience" });
		const rising = s.add("Red Rising", "book");
		const fear = s.make({ body: "Fear is the mind-killer.", workIds: [dune.workId] });
		const chains = s.make({ body: "Break the chains.", workIds: [rising.workId] });
		const loose = s.make({ body: "A thought about nothing in particular" });
		const take = `entry_note:${dune.entryId}`;
		const why = `entry_why:${dune.entryId}`;
		const relatedOf = (id: string) => (listClips(s.db, {}).items.find((i) => i.id === id)?.related ?? []).map((r) => r.id);
		const pairs = () => s.db.query("SELECT a, b FROM clip_relations ORDER BY rowid").all() as { a: string; b: string }[];
		return { ...s, dune, rising, fear, chains, loose, take, why, relatedOf, pairs };
	}

	test("a relation has no direction: each note lists the other, with enough to tell it apart", () => {
		const r = related();
		relateClips(r.ctx, r.fear, r.chains);
		expect(getClip(r.db, r.fear)!.related).toEqual([{ id: r.chains, source: "clip", excerpt: "Break the chains.", image: null, workTitle: "Red Rising" }]);
		expect(getClip(r.db, r.chains)!.related).toEqual([{ id: r.fear, source: "clip", excerpt: "Fear is the mind-killer.", image: null, workTitle: "Dune" }]);
		expect(getClip(r.db, r.loose)!.related).toEqual([]);
		// The work page's notes carry them too.
		expect(clipsForWork(r.db, r.dune.workId).map((c) => c.related.map((x) => x.id))).toEqual([[r.chains]]);
	});

	test("twice is once, either way round; a note isn't related to itself, nor to one that isn't there", async () => {
		const r = related();
		relateClips(r.ctx, r.fear, r.chains);
		relateClips(r.ctx, r.chains, r.fear);
		expect(r.pairs()).toHaveLength(1);
		expect(() => r.db.query("INSERT INTO clip_relations (a, b, created_at) VALUES ('z', 'a', 'now')").run()).toThrow("CHECK constraint failed");
		expect(await r.service.relateClips({ a: r.fear, b: r.fear })).toEqual({ ok: false, error: "A note can't be related to itself." });
		expect(await r.service.relateClips({ a: r.fear, b: "01JNOPE" })).toEqual({ ok: false, error: "One of those notes no longer exists." });
		expect(await r.service.relateClips({ a: r.fear, b: "entry_note:nope" })).toEqual({ ok: false, error: "One of those notes no longer exists." });
		// A work with an entry but no "what it changed" has no such note to relate.
		expect(await r.service.relateClips({ a: r.fear, b: `entry_why:${r.rising.entryId}` })).toEqual({ ok: false, error: "One of those notes no longer exists." });
		expect(await r.service.unrelateClips({ a: r.chains, b: r.fear })).toEqual({ ok: true });
		expect(r.pairs()).toEqual([]);
		expect(await r.service.unrelateClips({ a: r.chains, b: r.fear })).toEqual({ ok: true });
	});

	test("an entry's note and “what it changed” relate like any note, to yours and to each other", () => {
		const r = related();
		relateClips(r.ctx, r.take, r.chains);
		relateClips(r.ctx, r.why, r.take);
		expect(r.relatedOf(r.take)).toEqual([r.chains, r.why]);
		expect(r.relatedOf(r.why)).toEqual([r.take]);
		expect(getClip(r.db, r.chains)!.related).toEqual([{ id: r.take, source: "entry_note", excerpt: "Reread every few years", image: null, workTitle: "Dune" }]);
	});

	test("an emptied entry text hides its relations, and they're back with the text; a removed entry takes them", () => {
		const r = related();
		relateClips(r.ctx, r.take, r.chains);
		relateClips(r.ctx, r.why, r.fear);
		entries.updateEntry(r.entryCtx, r.dune.entryId, { note: null });
		expect(r.relatedOf(r.chains)).toEqual([]);
		expect(getClipMap(r.db).relations).toHaveLength(1);
		expect(r.pairs()).toHaveLength(2);
		entries.updateEntry(r.entryCtx, r.dune.entryId, { note: "Reread it again" });
		expect(r.relatedOf(r.chains)).toEqual([r.take]);
		entries.deleteEntry(r.db, r.dune.entryId);
		expect(r.pairs()).toEqual([]);
		expect(r.relatedOf(r.chains)).toEqual([]);
		expect(r.relatedOf(r.fear)).toEqual([]);
	});

	test("the optional field: a note is made with relations, and saving it with a new list adds and takes away", () => {
		const r = related();
		const id = createClip(r.ctx, { body: "Both are about breaking free", workIds: [], relatedIds: [r.fear, r.chains, r.fear] });
		expect(getClip(r.db, id)!.related.map((x) => x.id)).toEqual([r.fear, r.chains]);
		const before = getClip(r.db, id)!.updatedAt;
		r.clock.advance();
		updateClip(r.ctx, { id, relatedIds: [r.chains, r.take, id] });
		expect(getClip(r.db, id)!.related.map((x) => x.id)).toEqual([r.chains, r.take]);
		expect(getClip(r.db, r.fear)!.related).toEqual([]);
		// A relation is between two notes: it isn't a change to either.
		expect(getClip(r.db, id)!.updatedAt).toBe(before);
		// Saving without the field leaves them alone.
		updateClip(r.ctx, { id, body: "Both are about breaking free." });
		expect(getClip(r.db, id)!.related.map((x) => x.id)).toEqual([r.chains, r.take]);
		// One that's hidden just now wasn't in the list the window showed, so saving that list keeps it.
		entries.updateEntry(r.entryCtx, r.dune.entryId, { note: null });
		updateClip(r.ctx, { id, relatedIds: getClip(r.db, id)!.related.map((x) => x.id) });
		entries.updateEntry(r.entryCtx, r.dune.entryId, { note: "Back" });
		expect(getClip(r.db, id)!.related.map((x) => x.id)).toEqual([r.chains, r.take]);
		expect(() => createClip(r.ctx, { body: "x", workIds: [], relatedIds: ["01JNOPE"] })).toThrow("One of those notes no longer exists.");
		expect(r.db.query("SELECT COUNT(*) AS n FROM clips WHERE body = 'x'").get()).toEqual({ n: 0 });
	});

	test("a deleted note takes its relations; Undo brings them back, but not one to a note gone since", () => {
		const r = related();
		relateClips(r.ctx, r.fear, r.chains);
		relateClips(r.ctx, r.fear, r.take);
		relateClips(r.ctx, r.loose, r.fear);
		const before = r.pairs();
		const snap = deleteClip(r.ctx, r.fear)!;
		expect(snap.relations).toHaveLength(3);
		expect(r.pairs()).toEqual([]);
		expect(getClip(r.db, r.chains)!.related).toEqual([]);
		restoreClip(r.ctx, snap);
		expect(r.pairs()).toEqual(before);

		const again = deleteClip(r.ctx, r.fear)!;
		deleteClip(r.ctx, r.loose);
		restoreClip(r.ctx, again);
		expect(getClip(r.db, r.fear)!.related.map((x) => x.id)).toEqual([r.chains, r.take]);
	});

	test("the map is every note on the wall, newest first, and each relation once", () => {
		const r = related();
		expect(getClipMap(r.db).relations).toEqual([]);
		relateClips(r.ctx, r.fear, r.chains);
		relateClips(r.ctx, r.take, r.chains);
		const map = getClipMap(r.db);
		expect(map.notes.map((n) => n.id)).toEqual(listClips(r.db, {}).items.map((n) => n.id));
		expect(map.notes).toHaveLength(5);
		expect(map.relations.map(([a, b]) => [a, b].sort().join(" ")).sort()).toEqual([[r.fear, r.chains].sort().join(" "), [r.take, r.chains].sort().join(" ")].sort());
		for (const [a, b] of map.relations) expect(a < b).toBe(true);
		unrelateClips(r.db, r.chains, r.fear);
		expect(getClipMap(r.db).relations).toHaveLength(1);
	});

	test("an excerpt is the first words on one line, cut at a word", () => {
		expect(excerptOf("  Short\n\nand  sweet ")).toBe("Short and sweet");
		const long = excerptOf("The mystery of life isn't a problem to solve, but a reality to experience. A process that cannot be understood by stopping it.");
		expect(long.length).toBeLessThanOrEqual(91);
		expect(long.endsWith("…")).toBe(true);
		expect(long).toBe("The mystery of life isn't a problem to solve, but a reality to experience. A process that…");
		expect(excerptOf("")).toBe("");
	});
});

describe("a work's notes in reading order", () => {
	test("no position first, then by season and place, then by date", () => {
		const s = setup();
		const show = s.add("Severance", "show", "backlog");
		const at = (progress: { season?: number; value: number }) => entries.updateEntry(s.entryCtx, show.entryId, { status: "in_progress", progress });
		const early = s.make({ body: "before starting", workIds: [show.workId] });
		at({ season: 2, value: 1 });
		const s2e1 = s.make({ body: "s2e1", workIds: [show.workId] });
		at({ season: 1, value: 9 });
		const s1e9 = s.make({ body: "s1e9", workIds: [show.workId] });
		const s1e9b = s.make({ body: "s1e9 again", workIds: [show.workId] });
		at({ season: 1, value: 3 });
		const s1e3 = s.make({ body: "s1e3", workIds: [show.workId] });
		s.make({ body: "elsewhere" });
		expect(clipsForWork(s.db, show.workId).map((c) => c.id)).toEqual([early, s1e3, s1e9, s1e9b, s2e1]);
		expect(clipsForWork(s.db, show.workId).map((c) => c.works[0]!.positionText)).toEqual([null, "S1 E3", "S1 E9", "S1 E9", "S2 E1"]);
	});
});

// --- the command bar's delete ----------------------------------------------------------------------

describe("the command bar's delete leaves notes alone", () => {
	test("removing an entry keeps the work, so its notes keep their links and stamps; Undo brings its note back to the wall", async () => {
		const s = setup();
		const m = s.add("Monster", "manga", "in_progress", { progress: { value: 80 }, note: "Johan" });
		const id = s.make({ body: "The nameless monster", workIds: [m.workId] });
		const links = () => JSON.stringify(s.db.query("SELECT rowid AS _rowid, * FROM clip_works ORDER BY rowid").all());
		const before = { links: links(), wall: listClips(s.db, {}) };
		const commands = createCommands({ db: s.db, clock: s.clock, addFromHit: async () => ({ ok: false, error: "offline" }) });

		const text = "delete monster";
		const plan = commands.plan({ text, kinds: null });
		const r = await commands.run({ text, kinds: null, expect: plan.preview! });
		if (!r.ok) throw new Error(r.error);
		expect(entries.getEntryRow(s.db, m.entryId)).toBeNull();
		expect(links()).toBe(before.links);
		expect(clipsForWork(s.db, m.workId).map((c) => [c.id, c.works[0]!.positionText])).toEqual([[id, "Ch. 80"]]);
		// The entry's note went with the entry.
		expect(listClips(s.db, {}).items.map((i) => i.source)).toEqual(["clip"]);

		expect(commands.undo({ token: r.undo! })).toEqual({ ok: true });
		expect(links()).toBe(before.links);
		expect(listClips(s.db, {})).toEqual(before.wall);
	});
});

// --- backups and Export Everything -------------------------------------------------------------------

describe("notes in backups and Export Everything", () => {
	const shell: Shell = { pickFolder: async () => null, pickImageFile: async () => null, pickImportFile: async () => null, reveal() {}, openExternal() {} };
	const clock = () => new Date(2026, 10, 11, 9, 0);

	function library() {
		const db = openDatabase(":memory:");
		migrate(db);
		const dataDir = tmp("data");
		const backupDir = tmp("backups");
		setSetting(db, "backup_dir", backupDir);
		const core = createCore({
			db,
			secrets: memoryStore(),
			shell,
			clock,
			app: { name: "Compendium", version: "0.1.0-test", channel: "test", dataDir, dbPath: ":memory:", snapshot: null },
			fetch: (async () => new Response("offline", { status: 503 })) as never,
		});
		return { db, dataDir, backupDir, core };
	}

	/** Two works, an entry with a note, a note on both works with a picture, and a note on nothing, related to it. */
	async function seed(lib: ReturnType<typeof library>) {
		const ids = transaction(lib.db, () => {
			const manga = insertManualWork(lib.db, { title: "Berserk", kind: "manga" });
			const anime = insertManualWork(lib.db, { title: "Berserk", kind: "anime" });
			entries.insertEntry({ db: lib.db, origin: "app" }, manga, { status: "hiatus", progress: { value: 371 }, note: "RIP Miura" });
			return { manga, anime };
		});
		const png = makeImage(24, 36, "png", 5);
		const withPicture = await lib.core.createClip({ body: "The Eclipse", workIds: [ids.manga, ids.anime], image: { data: b64(png) } });
		const plain = await lib.core.createClip({ body: "Struggle", workIds: [] });
		if (!withPicture.ok || !plain.ok) throw new Error("seed");
if (!(await lib.core.relateClips({ a: plain.clip.id, b: withPicture.clip.id })).ok) throw new Error("seed");
		return { ...ids, png, picture: withPicture.clip.image!.url.split("/").pop()! };
	}

	const rows = (db: Db) => ({
		clips: db.query("SELECT * FROM clips ORDER BY rowid").all(),
		clip_works: db.query("SELECT * FROM clip_works ORDER BY rowid").all(),
clip_relations: db.query("SELECT * FROM clip_relations ORDER BY rowid").all(),
	});

	test("a JSON backup holds the notes and copies their pictures beside it; restoring brings both back", async () => {
		const src = library();
		const seeded = await seed(src);
		const r = await src.core.backupNow({});
		if (!r.ok) throw new Error(r.error);
		const file = JSON.parse(readFileSync(r.path, "utf8"));
		expect(file.clips.map((c: { body: string }) => c.body)).toEqual(["The Eclipse", "Struggle"]);
		expect(file.clip_works).toHaveLength(2);
		expect(file.clip_works[0].at_progress).toBe('{"season":null,"value":371,"unit":"chapter","text":null}');
expect(file.clip_relations).toHaveLength(1);
		expect(readdirSync(join(src.backupDir, CLIPS_DIR))).toEqual([seeded.picture]);

		const dst = library();
		expect(await dst.core.restoreBackup({ path: r.path })).toEqual({ ok: true });
		expect(rows(dst.db)).toEqual(rows(src.db));
		expect(sha(readFileSync(join(dst.dataDir, CLIPS_DIR, seeded.picture)))).toBe(sha(seeded.png));
		expect(await dst.core.listClips({})).toEqual(await src.core.listClips({}));
	});

	test("Export Everything carries every picture; restoring the ZIP into a fresh data folder brings it all back", async () => {
		const src = library();
		const seeded = await seed(src);
		const folder = tmp("exports");
		const r = await src.core.exportEverything({ folder });
		if (!r.ok) throw new Error(r.error);
		expect(r).toMatchObject({ covers: 0, images: 1, missing: 0 });
		const zip = openZip(r.path);
		try {
			expect(zip.entries.map((e) => e.name).sort()).toEqual([BACKUP_IN_ZIP, `clips/${seeded.picture}`].sort());
		} finally {
			zip.close();
		}

		const dst = library();
		const theirs = await dst.core.createClip({ body: "replaced by the restore", workIds: [] });
		expect(theirs.ok).toBe(true);
		expect(await dst.core.restoreBackup({ path: r.path })).toEqual({ ok: true });
		expect(rows(dst.db)).toEqual(rows(src.db));
		expect(sha(readFileSync(join(dst.dataDir, CLIPS_DIR, seeded.picture)))).toBe(sha(seeded.png));
		expect(await dst.core.clipsForWork({ workId: seeded.manga })).toEqual(await src.core.clipsForWork({ workId: seeded.manga }));
		// A picture missing on disk is left out and counted.
		rmSync(join(src.dataDir, CLIPS_DIR, seeded.picture));
		expect(await src.core.exportEverything({ folder })).toMatchObject({ ok: true, images: 0, missing: 1 });
	});

	test("an export from before notes existed still restores (the library it replaces loses its notes, as with any restore)", async () => {
		const old = library();
		transaction(old.db, () => entries.insertEntry({ db: old.db, origin: "app" }, insertManualWork(old.db, { title: "Dune", kind: "book" }), { status: "completed" }));
		const backup = snapshot(old.db, "0.1.0") as unknown as Record<string, unknown>;
		delete backup.clips;
		delete backup.clip_works;
		backup.schema_version = 5;
		const path = join(tmp("old-export"), "compendium-export-2026-11-01.zip");
		writeFileSync(path, zipSync({ [BACKUP_IN_ZIP]: strToU8(JSON.stringify(backup)) }));

		const dst = library();
		await seed(dst);
		expect(await dst.core.restoreBackup({ path })).toEqual({ ok: true });
		expect(rows(dst.db)).toEqual({ clips: [], clip_works: [], clip_relations: [] });
		expect((await dst.core.listClips({})).items).toEqual([]);
		expect(dst.db.query("SELECT title FROM works").all()).toEqual([{ title: "Dune" }]);
	});

	test("a backup with a picture name that could point elsewhere, or an empty note, is refused and nothing changes", async () => {
		const src = library();
		await seed(src);
		const good = snapshot(src.db, "0.1.0") as unknown as { clips: Record<string, unknown>[] };
		for (const [change, error] of [
			[(c: Record<string, unknown>) => (c.image_file = "../../evil.png"), "The backup has a note with a broken id or picture name."],
			[(c: Record<string, unknown>) => ((c.image_file = null), (c.body = "")), "The backup has a note with neither words nor a picture."],
		] as const) {
			const bad = structuredClone(good);
			change(bad.clips[0]!);
			const path = join(tmp("bad"), "compendium-backup-2026-11-11-0900.json");
			writeFileSync(path, JSON.stringify(bad));
			const dst = library();
			await seed(dst);
			const before = rows(dst.db);
			expect(await dst.core.restoreBackup({ path })).toEqual({ ok: false, error: error });
			expect(rows(dst.db)).toEqual(before);
		}
	});
});
