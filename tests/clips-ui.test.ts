import { afterAll, describe, expect, mock, test } from "bun:test";
import { CARD_H, CARD_W, fold, layoutNoteMap, nearestInDirection, SHELF_COLUMNS, type NoteMapLayout } from "../src/ui/components/clips/map/layout";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore, type Shell } from "../src/core/app";
import { createClip, linkInClip } from "../src/core/clips";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { memoryStore } from "../src/core/secrets";
import { insertManualWork } from "../src/core/works";
import { findLinks, splitLinks } from "../src/shared/links";

// The Commonplace's screens, the parts that are plain functions: the @ that attaches a work, the
// wall's columns, how a link reads, which links a note may open (the core checks every one), and
// where the map puts every note.

// The UI modules import the RPC client, which opens a connection when it loads.
mock.module("../src/ui/rpc", () => ({ api: {}, inApp: false, onMenu: () => () => {} }));
const { estimateCardHeight, findAtQuery, isShortNote, layoutWall, pictureHeight, removeAtQuery, shortUrl } = await import("../src/ui/components/clips/layout");

const dirs: string[] = [];
afterAll(() => {
	for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe("@ attaches a work", () => {
	test("the query runs from the @ to the caret, spaces and all", () => {
		const text = "the duel in @berserk vol";
		expect(findAtQuery(text, text.length)).toEqual({ start: 12, query: "berserk vol" });
		expect(findAtQuery("@", 1)).toEqual({ start: 0, query: "" });
		expect(findAtQuery("(@dune", 6)).toEqual({ start: 1, query: "dune" });
		// Only what's before the caret counts.
		expect(findAtQuery("a @dune b", 4)).toEqual({ start: 2, query: "d" });
	});

	test("an email address, a new line, a leading or doubled space, or a long run is just text", () => {
		expect(findAtQuery("me@example.com", 14)).toBeNull();
		expect(findAtQuery("@dune\nnext", 10)).toBeNull();
		expect(findAtQuery("@ dune", 6)).toBeNull();
		expect(findAtQuery("@dune  ", 7)).toBeNull();
		expect(findAtQuery(`@${"x".repeat(41)}`, 42)).toBeNull();
		expect(findAtQuery("no at here", 10)).toBeNull();
	});

	test("picking takes the @query out and tidies the spaces", () => {
		const at = (text: string, caret: number) => removeAtQuery(text, findAtQuery(text, caret)!, caret);
		expect(at("a quote @berserk", 16)).toEqual({ text: "a quote", caret: 7 });
		expect(at("x @y z", 4)).toEqual({ text: "x z", caret: 2 });
		expect(at("@berserk", 8)).toEqual({ text: "", caret: 0 });
		expect(at("line one\n@ber", 13)).toEqual({ text: "line one\n", caret: 9 });
		expect(at("before @ber after", 11)).toEqual({ text: "before after", caret: 7 });
	});
});

describe("the wall's columns", () => {
	test("as many columns as fit, each card in the shortest so far", () => {
		const l = layoutWall([100, 50, 80, 30, 40], 1160, { minColumn: 250, gap: 18 });
		expect(l.columns).toBe(4);
		expect(l.columnWidth).toBe(276);
		// The first four along the top, left to right; the fifth under the shortest (30).
		expect(l.places.map((p) => p.x)).toEqual([0, 294, 588, 882, 882]);
		expect(l.places.map((p) => p.y)).toEqual([0, 0, 0, 0, 48]);
		expect(l.height).toBe(100);
	});

	test("a page added at the bottom never moves the cards above it", () => {
		const first = layoutWall([120, 60, 200, 90, 40, 75], 900);
		const more = layoutWall([120, 60, 200, 90, 40, 75, 300, 20, 60], 900);
		expect(more.places.slice(0, 6)).toEqual(first.places);
	});

	test("a narrow window has one column; nothing to place is an empty wall", () => {
		const one = layoutWall([10, 20], 200);
		expect(one.columns).toBe(1);
		expect(one.places).toEqual([
			{ x: 0, y: 0 },
			{ x: 0, y: 28 },
		]);
		expect(layoutWall([], 1000).height).toBe(0);
		expect(layoutWall([1, 2, 3], 4000).columns).toBe(6);
	});

	test("pictures keep their shape up to 1.6 times as tall as wide; a guess at a card's height is near enough", () => {
		expect(pictureHeight({ width: 400, height: 300 }, 200)).toBe(150);
		expect(pictureHeight({ width: 320, height: 1400 }, 200)).toBe(320);
		expect(isShortNote("Everything I love has a training arc.")).toBe(true);
		expect(isShortNote("a\nb\nc\nd")).toBe(false);
		expect(isShortNote("")).toBe(false);
		const plain = estimateCardHeight({ body: "x".repeat(300), image: null, works: [1] }, 276);
		expect(plain).toBeGreaterThan(100);
		expect(plain).toBeLessThan(320);
		expect(estimateCardHeight({ body: "", image: { width: 100, height: 100 }, works: [] }, 276)).toBe(276 + 36);
	});
});

describe("links in a note", () => {
	test("plain words and links, in order, giving the text back", () => {
		const text = "Read (https://en.wikipedia.org/wiki/Dune_(novel)) and https://example.com/a?b=c, then www.not-a-link.com.";
		const parts = splitLinks(text);
		expect(parts).toEqual([
			{ text: "Read (" },
			{ url: "https://en.wikipedia.org/wiki/Dune_(novel)" },
			{ text: ") and " },
			{ url: "https://example.com/a?b=c" },
			{ text: ", then www.not-a-link.com." },
		]);
		expect(parts.map((p) => ("url" in p ? p.url : p.text)).join("")).toBe(text);
		expect(findLinks("nothing here, http:// alone either")).toEqual([]);
		expect(findLinks("two\nhttps://a.example/x\nhttps://b.example/y.")).toEqual(["https://a.example/x", "https://b.example/y"]);
	});

	test("a link reads short: no scheme, no www, cut at 42 characters", () => {
		expect(shortUrl("https://www.example.com/")).toBe("example.com");
		expect(shortUrl("https://example.org/lists/hidden-gems")).toBe("example.org/lists/hidden-gems");
		const long = shortUrl("https://www.example.com/interviews/2024/the-beginning-after-the-end-turtleme");
		expect(long.length).toBe(42);
		expect(long.endsWith("…")).toBe(true);
	});
});

describe("opening a link from a note", () => {
	function setup() {
		const db = openDatabase(":memory:");
		migrate(db);
		const dataDir = mkdtempSync(join(tmpdir(), "compendium-cliplinks-"));
		dirs.push(dataDir);
		const clock = () => new Date(2026, 10, 11, 9, 0);
		const opened: string[] = [];
		const shell: Shell = { pickFolder: async () => null, pickImageFile: async () => null, pickImportFile: async () => null, reveal() {}, openExternal: (u) => void opened.push(u) };
		const core = createCore({
			db,
			secrets: memoryStore(),
			shell,
			clock,
			app: { name: "Compendium", version: "0.1.0-test", channel: "test", dataDir, dbPath: ":memory:", snapshot: null },
			fetch: (async () => new Response("offline", { status: 503 })) as never,
		});
		const { workId, entryId } = transaction(db, () => {
			const workId = insertManualWork(db, { title: "Dune", kind: "book" }, clock);
			return { workId, entryId: entries.insertEntry({ db, clock, origin: "app" }, workId, { status: "completed", note: "See https://dune.example/maps", why: "https://why.example" }) };
		});
		const clipId = createClip({ db, dataDir, clock }, { body: "Interview: https://example.com/a?b=c.", workIds: [workId] });
		return { db, core, opened, clipId, entryId };
	}

	test("only a link that's in that note's words, from a clip or an entry's note or why", async () => {
		const s = setup();
		expect(await s.core.openClipLink({ id: s.clipId, url: "https://example.com/a?b=c" })).toEqual({ ok: true });
		expect(await s.core.openClipLink({ id: `entry_note:${s.entryId}`, url: "https://dune.example/maps" })).toEqual({ ok: true });
		expect(await s.core.openClipLink({ id: `entry_why:${s.entryId}`, url: "https://why.example" })).toEqual({ ok: true });
		expect(s.opened).toEqual(["https://example.com/a?b=c", "https://dune.example/maps", "https://why.example"]);

		// Not in the words (the full stop isn't part of it), another note's link, not http(s), no such note.
		for (const [id, url] of [
			[s.clipId, "https://example.com/a?b=c."],
			[s.clipId, "https://dune.example/maps"],
			[`entry_why:${s.entryId}`, "https://dune.example/maps"],
			[s.clipId, "file:///etc/passwd"],
			["01NOSUCHCLIP0000000000000", "https://example.com/a?b=c"],
			["entry_note:nope", "https://dune.example/maps"],
		] as const) {
			expect(await s.core.openClipLink({ id, url })).toEqual({ ok: false, error: "That link isn't in the note any more." });
		}
		expect(s.opened.length).toBe(3);
		expect(linkInClip(s.db, s.clipId, "javascript:alert(1)")).toBeNull();
	});
});

// --- the map: where notes sit (src/ui/components/clips/map/layout.ts) -------------------------------

describe("the map's layout", () => {
	const GAP = 26;
	/** Whether any two cards come closer than the gap the layout promises. */
	const crowded = (l: NoteMapLayout) => {
		for (let i = 0; i < l.x.length; i++)
			for (let j = i + 1; j < l.x.length; j++) if (Math.abs(l.x[i]! - l.x[j]!) < CARD_W + GAP - 1 && Math.abs(l.y[i]! - l.y[j]!) < CARD_H + GAP - 1) return [i, j];
		return null;
	};
	/** Whether two relations' lines cross (lines that share a note don't count). */
	const crossings = (l: NoteMapLayout, pairs: [number, number][]) => {
		const side = (a: number, b: number, c: number) => Math.sign((l.x[b]! - l.x[a]!) * (l.y[c]! - l.y[a]!) - (l.y[b]! - l.y[a]!) * (l.x[c]! - l.x[a]!));
		let n = 0;
		for (let i = 0; i < pairs.length; i++)
			for (let j = i + 1; j < pairs.length; j++) {
				const [a, b] = pairs[i]!;
				const [c, d] = pairs[j]!;
				if (new Set([a, b, c, d]).size < 4) continue;
				if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) n++;
			}
		return n;
	};

	test("notes related to nothing are a grid six wide, in the wall's order, with no threads", () => {
		const l = layoutNoteMap(14, []);
		expect(l.threads).toEqual([]);
		expect(l.thread.every((t) => t === -1)).toBe(true);
		expect(l.shelf?.count).toBe(14);
		expect(SHELF_COLUMNS).toBe(6);
		// Rows of six, left to right, top to bottom.
		expect(l.y.slice(0, 6).every((y) => y === l.y[0])).toBe(true);
		expect(l.x[1]! - l.x[0]!).toBe(CARD_W + GAP);
		expect(l.x[6]).toBe(l.x[0]!);
		expect(l.y[6]! - l.y[0]!).toBe(CARD_H + GAP);
		expect(l.y[12]! - l.y[6]!).toBe(CARD_H + GAP);
		// Centred on x = 0, starting at y = 0.
		expect(l.bounds.minX).toBe(-l.bounds.maxX);
		expect(l.bounds.minY).toBe(0);
		expect(crowded(l)).toBeNull();
	});

	test("two related notes sit side by side, above the rest, which close up", () => {
		const l = layoutNoteMap(8, [[2, 5]]);
		expect(l.threads.map((t) => t.members)).toEqual([[2, 5]]);
		expect(l.thread).toEqual([-1, -1, 0, -1, -1, 0, -1, -1]);
		expect(l.y[2]).toBe(l.y[5]!);
		expect(Math.abs(l.x[5]! - l.x[2]!)).toBeGreaterThan(CARD_W + GAP);
		expect(l.shelf?.count).toBe(6);
		expect(l.threads[0]!.bounds.maxY).toBeLessThan(l.shelf!.bounds.minY);
		// The grid has no holes where they were: notes 0, 1, 3 are its first three.
		expect([l.x[1]! - l.x[0]!, l.x[3]! - l.x[1]!]).toEqual([CARD_W + GAP, CARD_W + GAP]);
		expect(crowded(l)).toBeNull();
	});

	test("threads are the groups relations join, the biggest first; a pair said twice, or with itself, is once or nothing", () => {
		const l = layoutNoteMap(10, [
			[8, 9],
			[0, 1],
			[1, 2],
			[2, 1],
			[3, 3],
			[4, 5],
			[5, 6],
			[6, 7],
		]);
		expect(l.threads.map((t) => t.members)).toEqual([
			[4, 5, 6, 7],
			[0, 1, 2],
			[8, 9],
		]);
		expect(l.shelf?.count).toBe(1);
		expect(l.thread[3]).toBe(-1);
		expect(crowded(l)).toBeNull();
	});

	test("a thread that's a tree is drawn with no line crossing another; nothing ever overlaps; the same input lands the same", () => {
		const trees: [number, number][][] = [
			// A chain, a star, and a tree with branches of branches.
			[[0, 1], [1, 2], [2, 3], [3, 4]],
			[[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6]],
			[[0, 1], [0, 2], [0, 3], [0, 4], [3, 5], [1, 6], [6, 7], [6, 8], [2, 9]],
		];
		for (const pairs of trees) {
			const l = layoutNoteMap(12, pairs);
			expect(crossings(l, pairs)).toBe(0);
			expect(crowded(l)).toBeNull();
			expect(layoutNoteMap(12, pairs)).toEqual(l);
		}
		// A chain of three is a row.
		const row = layoutNoteMap(3, [[0, 1], [1, 2]]);
		expect(new Set(row.y).size).toBe(1);
		// Loops and a crowd: still nothing overlapping.
		const pairs: [number, number][] = [];
		for (let i = 0; i < 120; i++) pairs.push([(i * 37) % 200, (i * 101 + 7) % 200]);
		expect(crowded(layoutNoteMap(200, pairs))).toBeNull();
	});

	test("the arrows hop to the nearest note that way, a related one counting as nearer", () => {
		const xs = [0, 300, 0, 320, -300];
		const ys = [0, 0, 200, 40, 0];
		expect(nearestInDirection(xs, ys, 0, "right")).toBe(1);
		expect(nearestInDirection(xs, ys, 0, "right", new Set([3]))).toBe(3);
		expect(nearestInDirection(xs, ys, 0, "down")).toBe(2);
		expect(nearestInDirection(xs, ys, 0, "left")).toBe(4);
		expect(nearestInDirection(xs, ys, 0, "up")).toBe(-1);
	});

	test("matching what's typed ignores case and accents", () => {
		expect(fold("Résumé of the ÉCLIPSE")).toBe("resume of the eclipse");
	});
});
