import { describe, expect, mock, test } from "bun:test";
import type { HistoryEvent, Kind, Progress } from "../src/shared/rpc";

// The UI modules import the RPC client, which opens a connection when it loads. These tests only
// cover pure helpers, so the client is replaced before anything imports it.
mock.module("../src/ui/rpc", () => ({
	api: {},
	inApp: false,
	onMenu: () => () => {},
	// The work page now names itself in the toolbar, so it imports the Shell, which listens for these.
	onInvalidate: () => () => {},
	onQueue: () => () => {},
	onNavigate: () => () => {},
}));
const { parsePaletteQuery } = await import("../src/ui/components/palette/useSearch");
const { ALL_ACTIONS, matchActions } = await import("../src/ui/components/palette/actions");
const { amountSuggestions } = await import("../src/ui/components/palette/suggest");
const { commandText } = await import("../src/ui/components/palette/useCommand");
const { historyDiary, phrase, progressFraction, progressText, stepBack } = await import("../src/ui/routes/Work");
const { hitVtName } = await import("../src/ui/routes/Catalogue");
const { readCommand, splitActionWord } = await import("../src/shared/command");

/** The default prefixes (002_defaults.sql), as the core sends them. */
const PREFIXES: Record<string, Kind> = {
	m: "movie",
	s: "show",
	a: "anime",
	mg: "manga",
	mh: "manhwa",
	mu: "manhua",
	ln: "light_novel",
	wn: "web_novel",
	b: "book",
	co: "comic",
	g: "game",
	al: "album",
};

describe("palette search", () => {
	test("a kind prefix narrows to one kind and is stripped from the text", () => {
		expect(parsePaletteQuery("mg: berserk", PREFIXES)).toEqual({ text: "berserk", kinds: ["manga"], label: "Manga" });
		expect(parsePaletteQuery("m:dune", PREFIXES)).toEqual({ text: "dune", kinds: ["movie"], label: "Movie" });
		expect(parsePaletteQuery("  AL:  ok computer ", PREFIXES)).toEqual({ text: "ok computer", kinds: ["album"], label: "Album" });
		expect(parsePaletteQuery("b:", PREFIXES)).toEqual({ text: "", kinds: ["book"], label: "Book" });
	});

	test("the longest prefix wins: mg: is manga, never m: plus g", () => {
		expect(parsePaletteQuery("mg: x", PREFIXES).kinds).toEqual(["manga"]);
		expect(parsePaletteQuery("mh: x", PREFIXES).kinds).toEqual(["manhwa"]);
		expect(parsePaletteQuery("mu: x", PREFIXES).kinds).toEqual(["manhua"]);
		expect(parsePaletteQuery("co: x", PREFIXES).kinds).toEqual(["comic"]);
	});

	test("unknown prefixes are just text", () => {
		expect(parsePaletteQuery("Re:Zero", PREFIXES)).toEqual({ text: "Re:Zero", kinds: null, label: null });
		expect(parsePaletteQuery("xyz: hello", PREFIXES).kinds).toBeNull();
	});
});

describe("the bar's segments", () => {
	test("the actions a first word could be: one row per action, the common verb first", () => {
		expect(matchActions("r").map((r) => r.word)).toEqual(["read", "rate", "remove"]);
		expect(matchActions("fi").map((r) => [r.word, r.action])).toEqual([["finish", "finish"]]);
		expect(matchActions("wa")[0]).toMatchObject({ word: "watched", action: "log", example: "watched severance +3" });
		// A whole word typed is itself, first.
		expect(matchActions("Done")[0]).toMatchObject({ word: "Done", action: "finish" });
		expect(matchActions("d").map((r) => [r.word, r.action])).toEqual([
			["drop", "drop"],
			["done", "finish"],
			["delete", "delete"],
		]);
		// A finished word (a space after it) or no action: a search.
		expect(matchActions("watch ")).toEqual([]);
		expect(matchActions("dune")).toEqual([]);
		expect(matchActions("re:zero")).toEqual([]);
	});

	test("the full list has every action once, and every example reads as that action", () => {
		const actions = ALL_ACTIONS.map((r) => r.action);
		expect(new Set(actions).size).toBe(actions.length);
		expect(actions).toContain("delete");
		for (const r of ALL_ACTIONS) expect(readCommand(r.example)?.action).toBe(r.action);
		for (const w of ["watched", "played", "listened", "done", "pause", "remove"]) for (const r of matchActions(w)) expect(readCommand(r.example)?.action).toBe(r.action);
	});

	test("an action word and a space settle the chip; a prefix before it stays in front", () => {
		expect(splitActionWord("read tbate 250")).toEqual({ action: "log", word: "read", rest: "tbate 250" });
		expect(splitActionWord("Watched  ")).toEqual({ action: "log", word: "Watched", rest: "" });
		expect(splitActionWord("mg: read berserk", PREFIXES)).toEqual({ action: "log", word: "read", rest: "mg: berserk" });
		expect(splitActionWord("read")).toBeNull();
		expect(splitActionWord("dune messiah")).toBeNull();
	});

	test("the chips become the core's text, with where the title ends", () => {
		const read = { word: "read", action: "log" as const };
		expect(commandText(read, null, "tbate 250")).toEqual({ text: "read tbate 250", titleEnd: null });
		const chip = { title: "The Beginning After the End", shared: false, row: {} as never };
		expect(commandText(read, chip, "")).toEqual({ text: "read The Beginning After the End", titleEnd: 32 });
		expect(commandText(read, chip, " 250")).toEqual({ text: "read The Beginning After the End 250", titleEnd: 32 });
	});

	test("the amount's values: those that start like what's typed", () => {
		const next = { text: "250", label: "Ch. 250" };
		expect(amountSuggestions("log", "", { kind: "manga", next, rating: null }).map((s) => s.text)).toEqual(["250", "+3", "vol 10"]);
		expect(amountSuggestions("log", "", { kind: "show", next: null, rating: null }).map((s) => s.text)).toEqual(["+3", "s2e4"]);
		expect(amountSuggestions("rate", "4", { kind: "book", next: null, rating: 8 }).map((s) => [s.text, s.stars])).toEqual([["4.5", "★★★★½"]]);
		expect(amountSuggestions("rate", "", { kind: "book", next: null, rating: 8 }).find((s) => s.text === "4")?.label).toBe("its rating now");
		expect(amountSuggestions("finish", "ye", { kind: "book", next: null, rating: null }).map((s) => s.text)).toEqual(["yesterday"]);
		expect(amountSuggestions("add", "", { kind: "book", next: null, rating: null })).toEqual([]);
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
