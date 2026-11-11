import { afterAll, describe, expect, mock, test } from "bun:test";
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
// wall's columns, how a link reads, and which links a note may open (the core checks every one).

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
