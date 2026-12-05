import { afterAll, describe, expect, mock, test } from "bun:test";
import { CARD_WIDTHS, distanceToThread, edgePoint, fold, guessHeight, guessMini, hang, layoutNoteMap, MINI_HEIGHT, MINI_MAX_WIDTH, nearestInDirection, noteShape, threadBetween, type NoteMapLayout, type Size } from "../src/ui/components/clips/map/layout";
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
// list's sections, how a link reads, which links a note may open (the core checks every one), and
// where the map puts every note.

// The UI modules import the RPC client, which opens a connection when it loads.
mock.module("../src/ui/rpc", () => ({ api: {}, inApp: false, onMenu: () => () => {} }));
const { findAtQuery, groupRuns, removeAtQuery, shortUrl } = await import("../src/ui/components/clips/layout");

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

describe("the list's sections", () => {
	test("neighbours that share a date share a section, in the order they came", () => {
		const notes = [
			{ id: "a", when: "Today" },
			{ id: "b", when: "Today" },
			{ id: "c", when: "3 days ago" },
			{ id: "d", when: "Last week" },
			{ id: "e", when: "Last week" },
			{ id: "f", when: "Last week" },
		];
		const runs = groupRuns(notes, (n) => n.when);
		expect(runs.map((r) => [r.label, r.items.map((n) => n.id).join("")])).toEqual([
			["Today", "ab"],
			["3 days ago", "c"],
			["Last week", "def"],
		]);
		expect(runs.map((r) => r.key)).toEqual(["Today", "3 days ago", "Last week"]);
		expect(groupRuns([], () => "x")).toEqual([]);
	});

	test("a section keeps its key when a note joins it; a date that comes round again is a section of its own", () => {
		const before = groupRuns(["b", "c"], () => "Today");
		const after = groupRuns(["a", "b", "c"], () => "Today");
		expect(after[0]!.key).toBe(before[0]!.key);
		// Not in date order (it shouldn't happen, but nothing breaks): the second "Today" is another section.
		const odd = groupRuns(["Today", "Nov 12", "Today", "Today"], (label) => label);
		expect(odd.map((r) => [r.key, r.items.length])).toEqual([
			["Today", 1],
			["Nov 12", 1],
			["Today#1", 2],
		]);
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
	const GAP = 24;
	const same = (n: number): Size[] => Array.from({ length: n }, () => ({ w: 204, h: 112 }));
	/** Cards of every width, and heights from a couple of words to a long note. */
	const mixed = (n: number): Size[] => Array.from({ length: n }, (_, i) => ({ w: CARD_WIDTHS[i % 4]!, h: 64 + ((i * 53) % 170) }));
	/** Whether any two cards come closer than the gap the layout promises. */
	const crowded = (l: NoteMapLayout) => {
		for (let i = 0; i < l.x.length; i++)
			for (let j = i + 1; j < l.x.length; j++)
				if (Math.abs(l.x[i]! - l.x[j]!) < (l.w[i]! + l.w[j]!) / 2 + GAP - 1 && Math.abs(l.y[i]! - l.y[j]!) < (l.h[i]! + l.h[j]!) / 2 + GAP - 1) return [i, j];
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
	/** Notes on their own whose card a relation's line (centre to centre) runs through. */
	const underALine = (l: NoteMapLayout, pairs: [number, number][]) => {
		const hit: number[] = [];
		for (let i = 0; i < l.x.length; i++) {
			if (l.thread[i] !== -1) continue;
			for (const [a, b] of pairs)
				for (let s = 0; s <= 40; s++) {
					const x = l.x[a]! + ((l.x[b]! - l.x[a]!) * s) / 40;
					const y = l.y[a]! + ((l.y[b]! - l.y[a]!) * s) / 40;
					if (Math.abs(x - l.x[i]!) < l.w[i]! / 2 && Math.abs(y - l.y[i]!) < l.h[i]! / 2) hit.push(i);
				}
		}
		return [...new Set(hit)];
	};

	test("a card is as wide as what its note says: four widths, a few words set larger, a picture at its own shape", () => {
		expect(noteShape({ body: "own it", image: null })).toEqual({ width: 168, big: true, picture: 0, lines: 3 });
		expect(noteShape({ body: "x".repeat(80), image: null })).toMatchObject({ width: 204, big: false });
		expect(noteShape({ body: "x".repeat(200), image: null }).width).toBe(240);
		expect(noteShape({ body: "x".repeat(900), image: null })).toMatchObject({ width: 276, lines: 11 });
		// A short list isn't a few words: each line break counts as most of a line.
		expect(noteShape({ body: "one\ntwo\nthree", image: null })).toMatchObject({ width: 204, big: false });
		// A picture keeps its shape, within reason; with words under it the card is a little wider.
		expect(noteShape({ body: "", image: { width: 800, height: 600 } })).toMatchObject({ width: 204, picture: 153 });
		expect(noteShape({ body: "a caption", image: { width: 400, height: 4000 } })).toMatchObject({ width: 240, picture: 276, lines: 3 });
		expect(noteShape({ body: "", image: { width: 4000, height: 400 } }).picture).toBe(102);
		// The guess at a height grows with the words and stops at the lines the card shows.
		const long = noteShape({ body: "x".repeat(900), image: null });
		const short = noteShape({ body: "own it", image: null });
		expect(guessHeight({ body: "own it" }, short)).toBeLessThan(guessHeight({ body: "x".repeat(300) }, long));
		expect(guessHeight({ body: "x".repeat(900) }, long)).toBe(guessHeight({ body: "x".repeat(9000) }, long));
	});

	test("notes related to nothing gather round the middle in the list's order, the newest nearest, wider than tall", () => {
		const l = layoutNoteMap(mixed(40), []);
		expect(l.threads).toEqual([]);
		expect(l.thread.every((t) => t === -1)).toBe(true);
		expect(l.loose).toBe(40);
		expect([l.x[0], l.y[0]]).toEqual([0, 0]);
		const far = (i: number) => Math.hypot(l.x[i]! / 1.55, l.y[i]!);
		const mean = (from: number, to: number) => l.x.slice(from, to).reduce((sum, _, k) => sum + far(from + k), 0) / (to - from);
		expect(mean(0, 10)).toBeLessThan(mean(30, 40));
		expect(l.bounds.maxX - l.bounds.minX).toBeGreaterThan(l.bounds.maxY - l.bounds.minY);
		expect([l.w, l.h]).toEqual([mixed(40).map((s) => s.w), mixed(40).map((s) => s.h)]);
		expect(crowded(l)).toBeNull();
		expect(layoutNoteMap([], []).bounds).toEqual({ minX: -300, minY: -200, maxX: 300, maxY: 200 });
	});

	test("two related notes sit side by side in the middle with room for their thread; the rest keep clear of it", () => {
		const l = layoutNoteMap(mixed(12), [[2, 5]]);
		expect(l.threads.map((t) => t.members)).toEqual([[2, 5]]);
		expect(l.thread).toEqual([-1, -1, 0, -1, -1, 0, -1, -1, -1, -1, -1, -1]);
		expect(l.loose).toBe(10);
		expect(l.y[2]).toBe(l.y[5]!);
		expect(l.x[5]! - l.w[5]! / 2 - (l.x[2]! + l.w[2]! / 2)).toBe(58);
		// The thread is what the middle is: its box straddles (0, 0).
		const b = l.threads[0]!.bounds;
		expect(b.minX < 0 && b.maxX > 0 && b.minY < 0 && b.maxY > 0).toBe(true);
		// A note on its own stays further from a thread's cards than from another note on its own.
		for (let i = 0; i < 12; i++) {
			if (l.thread[i] !== -1) continue;
			for (const m of [2, 5]) expect(Math.abs(l.x[i]! - l.x[m]!) >= (l.w[i]! + l.w[m]!) / 2 + 50 || Math.abs(l.y[i]! - l.y[m]!) >= (l.h[i]! + l.h[m]!) / 2 + 50).toBe(true);
		}
		expect(underALine(l, [[2, 5]])).toEqual([]);
		expect(crowded(l)).toBeNull();
	});

	test("threads are the groups relations join, the biggest first; a pair said twice, or with itself, is once or nothing", () => {
		const l = layoutNoteMap(same(10), [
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
		expect(l.loose).toBe(1);
		expect(l.thread[3]).toBe(-1);
		expect(crowded(l)).toBeNull();
	});

	test("a thread that's a tree is drawn with no line crossing another; nothing ever overlaps or sits on a line; the same input lands the same", () => {
		const trees: [number, number][][] = [
			// A chain, a star, and a tree with branches of branches.
			[[0, 1], [1, 2], [2, 3], [3, 4]],
			[[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6]],
			[[0, 1], [0, 2], [0, 3], [0, 4], [3, 5], [1, 6], [6, 7], [6, 8], [2, 9]],
		];
		for (const sizes of [same(16), mixed(16)])
			for (const pairs of trees) {
				const l = layoutNoteMap(sizes, pairs);
				expect(crossings(l, pairs)).toBe(0);
				expect(crowded(l)).toBeNull();
				expect(underALine(l, pairs)).toEqual([]);
				expect(layoutNoteMap(sizes, pairs)).toEqual(l);
			}
		// A chain of three is a row.
		const row = layoutNoteMap(same(3), [[0, 1], [1, 2]]);
		expect(new Set(row.y).size).toBe(1);
		// Loops and a crowd: still nothing overlapping.
		const pairs: [number, number][] = [];
		for (let i = 0; i < 120; i++) pairs.push([(i * 37) % 200, (i * 101 + 7) % 200]);
		expect(crowded(layoutNoteMap(mixed(200), pairs))).toBeNull();
	});

	test("collapsed, a card is one line as long as its first words up to a point, and the same map is laid out closer", () => {
		expect(guessMini({ body: "own it" })).toEqual({ w: 81, h: MINI_HEIGHT });
		expect(guessMini({ body: "x".repeat(400) })).toEqual({ w: MINI_MAX_WIDTH, h: MINI_HEIGHT });
		// Only the first line counts: the rest isn't shown.
		expect(guessMini({ body: "short\n" + "x".repeat(400) }).w).toBe(75);
		expect(guessMini({ body: "" }).w).toBeGreaterThan(60);

		const pairs: [number, number][] = [[0, 1], [0, 2], [0, 3], [3, 4], [6, 7]];
		const full = layoutNoteMap(mixed(40), pairs);
		const minis: Size[] = mixed(40).map((_, i) => ({ w: 90 + ((i * 37) % 134), h: MINI_HEIGHT }));
		const small = layoutNoteMap(minis, pairs, 0.6);
		// The same threads, the same notes on their own, in a fraction of the room.
		expect(small.threads.map((t) => t.members)).toEqual(full.threads.map((t) => t.members));
		expect(small.loose).toBe(full.loose);
		const area = (l: NoteMapLayout) => (l.bounds.maxX - l.bounds.minX) * (l.bounds.maxY - l.bounds.minY);
		expect(area(small)).toBeLessThan(area(full) / 3);
		// Nothing overlaps, at the closer gap (60% of 24), and nothing sits on a line.
		for (let i = 0; i < 40; i++)
			for (let j = i + 1; j < 40; j++)
				expect(Math.abs(small.x[i]! - small.x[j]!) >= (small.w[i]! + small.w[j]!) / 2 + 13 || Math.abs(small.y[i]! - small.y[j]!) >= (small.h[i]! + small.h[j]!) / 2 + 13).toBe(true);
		expect(underALine(small, pairs)).toEqual([]);
		expect(crossings(small, pairs)).toBe(0);
		// Spacing 1 is the default.
		expect(layoutNoteMap(mixed(12), pairs, 1)).toEqual(layoutNoteMap(mixed(12), pairs));
	});

	test("a thread runs from the edge of one card to the edge of the other, hanging more the further across it goes", () => {
		const a = { x: 0, y: 0, w: 200, h: 100 };
		// Straight out of the middle of a side; out through a corner when the other card is that way.
		expect(edgePoint(a, 500, 0)).toEqual([100, 0]);
		expect(edgePoint(a, 0, -400)).toEqual([0, -50]);
		expect(edgePoint(a, 400, 200)).toEqual([100, 50]);
		expect(edgePoint(a, 500, 0, 10)).toEqual([110, 0]);
		// A point inside the card is where the line stops; the centre itself goes nowhere.
		expect(edgePoint(a, 20, 10)).toEqual([20, 10]);
		expect(edgePoint(a, 0, 0)).toEqual([0, 0]);

		const across = threadBetween(a, { x: 500, y: 0, w: 200, h: 100 });
		expect([across.x1, across.y1, across.x2, across.y2]).toEqual([100, 0, 400, 0]);
		expect(across.cy).toBe(26); // 11% of 300 across, never more than 26
		expect([across.mx, across.my]).toEqual([250, 13]);
		expect(across.d).toBe("M100 0Q250 26 400 0");
		const near = hang(0, 0, 100, 0);
		expect(near.cy).toBeCloseTo(11);
		// One card over the other: the thread is plumb.
		const down = threadBetween(a, { x: 0, y: 400, w: 200, h: 100 });
		expect([down.x1, down.y1, down.x2, down.y2, down.cx, down.cy]).toEqual([0, 50, 0, 350, 0, 200]);

		// How far the pointer is from one: nothing at its middle and its ends, the plain distance beside it.
		expect(distanceToThread(across, across.mx, across.my)).toBeLessThan(0.5);
		expect(distanceToThread(across, 100, 0)).toBe(0);
		expect(distanceToThread(across, 250, 113)).toBeCloseTo(100, 0);
		expect(distanceToThread(across, 600, 0)).toBe(200);
		expect(distanceToThread(down, 30, 200)).toBe(30);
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
