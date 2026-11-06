import { describe, expect, mock, test } from "bun:test";
import type { HistoryEvent, MediumGroup, Progress } from "../src/shared/rpc";

// The UI modules import the RPC client, which opens a connection when it loads. These tests only
// cover pure helpers, so the client is replaced before anything imports it.
mock.module("../src/ui/rpc", () => ({ api: {}, inApp: false, onMenu: () => () => {} }));
const { parsePaletteQuery, nextScope } = await import("../src/ui/components/Palette");
const { historyDiary, phrase, progressFraction, progressText, stepBack } = await import("../src/ui/routes/Work");
const { hitVtName } = await import("../src/ui/routes/Catalogue");

const GROUPS: MediumGroup[] = [
	{ id: "ma", name: "Manga & Anime", kinds: ["anime", "manga", "manhwa", "manhua"] },
	{ id: "bk", name: "Books", kinds: ["book", "comic"] },
];

describe("palette query", () => {
	test("a kind prefix narrows to one kind and is stripped from the text", () => {
		expect(parsePaletteQuery("mg: berserk", null)).toEqual({ text: "berserk", kinds: ["manga"], label: "Manga" });
		expect(parsePaletteQuery("m:dune", null)).toEqual({ text: "dune", kinds: ["movie"], label: "Movie" });
		expect(parsePaletteQuery("  AL:  ok computer ", null)).toEqual({ text: "ok computer", kinds: ["album"], label: "Album" });
		expect(parsePaletteQuery("b:", null)).toEqual({ text: "", kinds: ["book"], label: "Book" });
	});

	test("the longest prefix wins: mg: is manga, never m: plus g", () => {
		expect(parsePaletteQuery("mg: x", null).kinds).toEqual(["manga"]);
		expect(parsePaletteQuery("mh: x", null).kinds).toEqual(["manhwa"]);
		expect(parsePaletteQuery("mu: x", null).kinds).toEqual(["manhua"]);
		expect(parsePaletteQuery("co: x", null).kinds).toEqual(["comic"]);
	});

	test("unknown prefixes are just text", () => {
		expect(parsePaletteQuery("Re:Zero", null)).toEqual({ text: "Re:Zero", kinds: null, label: "All" });
		expect(parsePaletteQuery("xyz: hello", null).kinds).toBeNull();
	});

	test("the Tab scope applies without a prefix; a prefix beats it", () => {
		expect(parsePaletteQuery("monster", GROUPS[0]!)).toEqual({ text: "monster", kinds: GROUPS[0]!.kinds, label: "Manga & Anime" });
		expect(parsePaletteQuery("g: hades", GROUPS[0]!).kinds).toEqual(["game"]);
	});

	test("Tab cycles All, then each group; Shift+Tab goes back", () => {
		expect(nextScope(GROUPS, null)).toBe("ma");
		expect(nextScope(GROUPS, "ma")).toBe("bk");
		expect(nextScope(GROUPS, "bk")).toBeNull();
		expect(nextScope(GROUPS, null, true)).toBe("bk");
		expect(nextScope(GROUPS, "ma", true)).toBeNull();
		expect(nextScope([], null)).toBeNull();
	});
});

const prog = (p: Partial<Progress>): Progress => ({ season: null, value: null, unit: null, text: null, ...p });

describe("progress on the work page", () => {
	test("−1 steps back, across a season boundary on shows", () => {
		expect(stepBack(prog({ value: 42 }), false, null)).toEqual({ value: 41 });
		expect(stepBack(prog({ value: 8.5 }), false, null)).toEqual({ value: 7.5 });
		expect(stepBack(prog({ value: 1 }), false, null)).toEqual({ value: null });
		expect(stepBack(prog({ value: 0.5 }), false, null)).toEqual({ value: null });
		expect(stepBack(prog({ season: 2, value: 1 }), true, [10, 8])).toEqual({ season: 1, value: 10 });
		expect(stepBack(prog({ season: 1, value: 1 }), true, [10, 8])).toEqual({ value: null, season: null });
		expect(stepBack(prog({ season: 3, value: 1 }), true, null)).toBeUndefined();
		expect(stepBack(prog({}), false, null)).toBeUndefined();
		expect(stepBack(prog({ text: "on Stremio", value: 3 }), false, null)).toBeUndefined();
	});

	test("the bar fills by units, or by episodes across seasons for shows", () => {
		const show = { kind: "show" as const, totalUnits: 18, seasonEpisodes: [10, 8] };
		expect(progressFraction(prog({ season: 2, value: 4 }), show)).toBeCloseTo(14 / 18);
		expect(progressFraction(prog({}), show)).toBe(0);
		const manga = { kind: "manga" as const, totalUnits: 120, seasonEpisodes: null };
		expect(progressFraction(prog({ value: 30 }), manga)).toBe(0.25);
		expect(progressFraction(prog({ value: 200 }), manga)).toBe(1);
		expect(progressFraction(prog({ value: 3 }), { kind: "manga", totalUnits: null, seasonEpisodes: null })).toBeNull();
		expect(progressFraction(prog({ text: "halfway" }), manga)).toBeNull();
	});

	test("the stepper reads like the card chip, with the total", () => {
		const manga = { kind: "manga" as const, totalUnits: 120, seasonEpisodes: null };
		expect(progressText({ progress: prog({ value: 42 }), progressLabel: "Ch. 42" }, manga)).toBe("Ch. 42 of 120");
		expect(progressText({ progress: prog({}), progressLabel: null }, manga)).toBe("Not started");
		expect(progressText({ progress: prog({ text: "on Stremio" }), progressLabel: "on Stremio" }, manga)).toBe("on Stremio");
		const show = { kind: "show" as const, totalUnits: 18, seasonEpisodes: [10, 8] };
		expect(progressText({ progress: prog({ season: 2, value: 4 }), progressLabel: "S2 E4" }, show)).toBe("S2 E4 of 8");
	});
});

describe("history as a diary", () => {
	const at = (d: number, h: number, month = 10, year = 2026) => new Date(year, month, d, h).toISOString();
	let n = 0;
	const ev = (type: string, from: unknown, to: unknown, when: string): HistoryEvent => ({ id: String(++n), type, from, to, at: when, origin: "app" });
	const now = new Date(2026, 10, 6, 18);

	test("same-day events merge in order; repeated progress keeps only the last", () => {
		const events = [
			// newest first, as the core returns them
			ev("loved", false, true, at(6, 12)),
			ev("progress", prog({ value: 41 }), prog({ value: 42 }), at(6, 11)),
			ev("progress", prog({ value: 40 }), prog({ value: 41 }), at(6, 10)),
			ev("rating", null, 9, at(5, 20)),
			ev("status", "backlog", "in_progress", at(2, 9)),
			ev("created", null, { status: "backlog" }, at(30, 9, 11, 2025)),
		];
		const rows = historyDiary(events, "manga", "chapter", now);
		expect(rows.map((r) => r.label)).toEqual(["Today", "Yesterday", "Nov 2", "Dec 30, 2025"]);
		expect(rows[0]!.text).toBe("Read Ch. 42 · Loved");
		expect(rows[1]!.text).toBe("Rated ★★★★½");
		expect(rows[2]!.text).toBe("Started");
		expect(rows[3]!.text).toBe("Added as Backlog");
	});

	test("verbs follow the kind, and shows count seasons", () => {
		const e = ev("progress", null, prog({ season: 2, value: 4, unit: "episode" }), at(6, 9));
		expect(phrase(e, "show", "episode")).toBe("Watched S2 E4");
		expect(phrase(ev("progress", null, prog({ value: 3 }), at(6, 9)), "album", "track")).toBe("Listened to Track 3");
		expect(phrase(ev("status", "in_progress", "completed", at(6, 9)), "game", "none")).toBe("Finished");
		expect(phrase(ev("note", null, "a".repeat(80), at(6, 9)), "book", "none")).toMatch(/^Note: “a+…”$/);
	});
});

test("hit cover transition names are valid CSS identifiers", () => {
	expect(hitVtName("tmdb", "movie:603")).toBe("cv-tmdb-movie-603");
	expect(hitVtName("openlibrary", "/works/OL45883W")).toBe("cv-openlibrary--works-OL45883W");
});
