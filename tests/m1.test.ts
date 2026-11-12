import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore, type Shell } from "../src/core/app";
import { dominantColor, fitWithin, readBmp, setCover, sniffImage } from "../src/core/covers";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { mergeItems, normalizeTitle, parseCompendium } from "../src/core/import/compendium";
import { seedFromCompendium } from "../src/core/import/seed";
import { listLibrary, tiers } from "../src/core/library";
import { fetchUserImage, FetchError } from "../src/core/net/http";
import { isAllowedHost } from "../src/core/net/allowlist";
import { memoryStore } from "../src/core/secrets";
import { getSetting } from "../src/core/settings";
import { insertManualWork, updateWorkFields, getWorkRow } from "../src/core/works";
import type { Kind, Status } from "../src/shared/rpc";

// A clock we can move: Nov 6 2026, 9:00 local.
function makeClock(start = new Date(2026, 10, 6, 9, 0)) {
	let t = start.getTime();
	const clock = () => new Date(t);
	return Object.assign(clock, { advance: (ms: number) => (t += ms) });
}

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const clock = makeClock();
	const ctx = { db, clock, origin: "app" as const };
	const add = (title: string, kind: Kind, status: Status, extra: Partial<entries.EntryInit> = {}, work: object = {}) =>
		transaction(db, () => {
			const workId = insertManualWork(db, { title, kind, ...work }, clock);
			const entryId = entries.insertEntry(ctx, workId, { status, ...extra });
			return { workId, entryId };
		});
	const events = (entryId: string) => entries.listHistory(db, entryId).map((e) => e.type).reverse();
	return { db, clock, ctx, add, events };
}

describe("entries: creating", () => {
	test("in-app adds get automatic dates and a created event", () => {
		const { db, add, events } = setup();
		const a = add("Iron Gold", "book", "in_progress");
		const b = add("Morning Star", "book", "completed");
		const ea = entries.getEntryRow(db, a.entryId)!;
		const eb = entries.getEntryRow(db, b.entryId)!;
		expect(ea.started_on).toBe("2026-11-06");
		expect(ea.times_completed).toBe(0);
		expect(eb.finished_on).toBe("2026-11-06");
		expect(eb.times_completed).toBe(1);
		expect(events(a.entryId)).toEqual(["created"]);
	});

	test("imports never get automatic dates", () => {
		const { db, clock } = setup();
		const workId = insertManualWork(db, { title: "Berserk", kind: "manga" }, clock);
		const id = entries.insertEntry({ db, clock, origin: "import" }, workId, { status: "completed" });
		expect(entries.getEntryRow(db, id)!.finished_on).toBeNull();
	});

	test("one entry per work", () => {
		const { ctx, add } = setup();
		const { workId } = add("Berserk", "manga", "hiatus");
		expect(() => entries.insertEntry(ctx, workId, { status: "completed" })).toThrow();
	});

	test("a rating on something unfinished starts provisional; on something finished it's final", () => {
		const { db, add } = setup();
		expect(entries.getEntryRow(db, add("TBATE", "web_novel", "in_progress", { rating: 8 }).entryId)!.rating_provisional).toBe(1);
		expect(entries.getEntryRow(db, add("Morning Star", "book", "completed", { rating: 9 }).entryId)!.rating_provisional).toBe(0);
		expect(entries.getEntryRow(db, add("Boruto", "anime", "dropped", { rating: 4 }).entryId)!.rating_provisional).toBe(0);
	});
});

describe("entries: updating", () => {
	test("every changed field writes its own event, in the same transaction", () => {
		const { db, ctx, add, events } = setup();
		const { entryId } = add("Vagabond", "manga", "in_progress");
		entries.updateEntry(ctx, entryId, { rating: 10, loved: true, note: "indefinite", progress: { value: 328, unit: "chapter" } });
		expect(events(entryId)).toEqual(["created", "progress", "rating", "provisional", "loved", "note"]);
		const h = entries.listHistory(db, entryId);
		expect(h.find((e) => e.type === "rating")).toMatchObject({ from: null, to: 10, origin: "app" });
		expect(h.find((e) => e.type === "progress")!.to).toEqual({ season: null, value: 328, unit: "chapter", text: null });
	});

	test("a patch that changes nothing writes nothing", () => {
		const { ctx, add, events } = setup();
		const { entryId } = add("Monster", "manga", "backlog", { note: "x" });
		entries.updateEntry(ctx, entryId, { status: "backlog", note: "x", loved: false });
		expect(events(entryId)).toEqual(["created"]);
	});

	test("if anything in the patch is invalid, nothing is saved", () => {
		const { db, ctx, add, events } = setup();
		const { entryId } = add("Monster", "manga", "backlog");
		expect(() => entries.updateEntry(ctx, entryId, { note: "ok", rating: 1 })).toThrow();
		expect(entries.getEntryRow(db, entryId)!.note).toBeNull();
		expect(events(entryId)).toEqual(["created"]);
	});

	test("finishing sets finished_on, clears provisional and asks once about the rating", () => {
		const { db, ctx, add } = setup();
		const { entryId } = add("TBATE", "web_novel", "in_progress", { rating: 8 });
		const r = entries.updateEntry(ctx, entryId, { status: "completed" });
		expect(r.confirmRating).toBe(true);
		const row = entries.getEntryRow(db, entryId)!;
		expect(row.finished_on).toBe("2026-11-06");
		expect(row.rating_provisional).toBe(0);
		expect(row.times_completed).toBe(1);
	});

	test("finishing something with a final rating doesn't ask", () => {
		const { ctx, add } = setup();
		const { entryId } = add("Dororo", "manga", "in_progress", { rating: 8, provisional: false });
		expect(entries.updateEntry(ctx, entryId, { status: "completed" }).confirmRating).toBe(false);
	});

	test("starting sets started_on only if it's empty", () => {
		const { db, ctx, add } = setup();
		const { entryId } = add("Monster", "manga", "backlog");
		entries.updateEntry(ctx, entryId, { status: "in_progress" });
		expect(entries.getEntryRow(db, entryId)!.started_on).toBe("2026-11-06");
		entries.updateEntry(ctx, entryId, { status: "on_hold", startedOn: "2026-01-02" });
		entries.updateEntry(ctx, entryId, { status: "in_progress" });
		expect(entries.getEntryRow(db, entryId)!.started_on).toBe("2026-01-02");
	});

	test("clearing a rating clears provisional; ratings outside ★…★★★★★ are refused", () => {
		const { db, ctx, add } = setup();
		const { entryId } = add("TBATE", "web_novel", "in_progress", { rating: 8 });
		entries.updateEntry(ctx, entryId, { rating: null });
		expect(entries.getEntryRow(db, entryId)!.rating_provisional).toBe(0);
		for (const bad of [0, 1, 11, 7.5]) expect(() => entries.updateEntry(ctx, entryId, { rating: bad })).toThrow();
	});

	test("blank notes are stored as nothing", () => {
		const { db, ctx, add } = setup();
		const { entryId } = add("Monster", "manga", "backlog", { note: "something" });
		entries.updateEntry(ctx, entryId, { note: "   " });
		expect(entries.getEntryRow(db, entryId)!.note).toBeNull();
	});
});

describe("progress", () => {
	test("+1 writes a progress event (the M1 done-when check)", () => {
		const { db, ctx, add, events } = setup();
		const { entryId } = add("Berserk", "manga", "hiatus", { progress: { value: 371, unit: "chapter" } });
		const r = entries.bumpProgress(ctx, entryId, 1);
		expect(r.entry.progressLabel).toBe("Ch. 372");
		expect(events(entryId)).toEqual(["created", "progress"]);
		expect(entries.listHistory(db, entryId)[0]!.to).toEqual({ season: null, value: 372, unit: "chapter", text: null });
	});

	test("from nothing, +1 starts at 1 and replaces free text", () => {
		const { ctx, add } = setup();
		const { entryId } = add("The Mentalist", "show", "in_progress", { progress: { text: "progress on Stremio" } });
		const r = entries.bumpProgress(ctx, entryId, 1);
		expect(r.entry.progress).toEqual({ season: 1, value: 1, unit: null, text: null });
		expect(r.entry.progressLabel).toBe("S1 E1");
	});

	test("+0.5 for volumes and chapters only", () => {
		const { ctx, add } = setup();
		const ln = add("Slime", "light_novel", "in_progress", { progress: { value: 8 } });
		expect(entries.bumpProgress(ctx, ln.entryId, 0.5).entry.progressLabel).toBe("Vol. 8.5");
		const show = add("GoT", "show", "on_hold", { progress: { season: 4, value: 1 } });
		expect(() => entries.bumpProgress(ctx, show.entryId, 0.5)).toThrow("Half steps");
		const film = add("Blade Runner 2049", "movie", "backlog");
		expect(() => entries.bumpProgress(ctx, film.entryId, 1)).toThrow("doesn't track progress");
	});

	test("shows roll over to the next season, and say when the last episode is reached", () => {
		const { ctx, add } = setup();
		const { entryId } = add("Game of Thrones", "show", "on_hold", { progress: { season: 4, value: 9 } }, { seasonEpisodes: [10, 10, 10, 10] });
		expect(entries.bumpProgress(ctx, entryId, 1)).toMatchObject({ entry: { progressLabel: "S4 E10" }, reachedEnd: true });
		const next = add("Arcane", "show", "in_progress", { progress: { season: 1, value: 9 } }, { seasonEpisodes: [9, 9] });
		expect(entries.bumpProgress(ctx, next.entryId, 1)).toMatchObject({ entry: { progressLabel: "S2 E1" }, reachedEnd: false });
	});

	test("reaching total units offers completion", () => {
		const { ctx, add } = setup();
		const { entryId } = add("Vinland Saga", "manga", "in_progress", { progress: { value: 219 } }, { totalUnits: 220 });
		expect(entries.bumpProgress(ctx, entryId, 1).reachedEnd).toBe(true);
	});
});

describe("rereads", () => {
	test("one entry, one rating: start reread keeps the rating and counts passes", () => {
		const { db, ctx, add, events, clock } = setup();
		const { entryId } = add("Berserk", "manga", "completed", { rating: 10, progress: { value: 364 } });
		clock.advance(86_400_000 * 30);
		const e = entries.startReread(ctx, entryId);
		expect(e).toMatchObject({ status: "in_progress", rating: 10, provisional: false, progress: { value: null } });
		expect(e.startedOn).toBe("2026-12-06");
		expect(events(entryId)).toContain("reread");
		const done = entries.updateEntry(ctx, entryId, { status: "completed" });
		expect(done.confirmRating).toBe(true); // "keep or change?" after a reread
		expect(entries.getEntryRow(db, entryId)!.times_completed).toBe(2);
		expect(entries.getEntryRow(db, entryId)!.finished_on).toBe("2026-12-06");
	});

	test("a new rating during a reread is final, and only finished things can be reread", () => {
		const { ctx, add } = setup();
		const { entryId } = add("Berserk", "manga", "completed", { rating: 10 });
		entries.startReread(ctx, entryId);
		expect(entries.updateEntry(ctx, entryId, { rating: 9 }).entry.provisional).toBe(false);
		const other = add("Monster", "manga", "backlog");
		expect(() => entries.startReread(ctx, other.entryId)).toThrow("finished");
	});
});

describe("library", () => {
	function seeded() {
		const s = setup();
		s.add("Berserk", "manga", "hiatus", { rating: 10, progress: { value: 371 } });
		s.add("Vinland Saga", "manga", "completed", { rating: 10 });
		s.add("Tokyo Ghoul", "anime", "completed", { rating: 6 });
		s.add("Golden Son", "book", "completed", { rating: 9, loved: true });
		s.add("Mr. Robot", "show", "backlog");
		s.add("The Beginning After the End", "web_novel", "in_progress");
		s.add("Unrated thing", "movie", "completed");
		return s;
	}

	test("counts per status and filtering by tab, group, kind and search", () => {
		const { db } = seeded();
		const all = listLibrary(db, { status: "all", sort: "title" });
		expect(all.counts).toMatchObject({ all: 7, completed: 4, hiatus: 1, backlog: 1, in_progress: 1, dropped: 0 });
		// A leading "The" doesn't count: The Beginning After the End files under B.
		expect(all.cards.map((c) => c.title)).toEqual([
			"The Beginning After the End",
			"Berserk",
			"Golden Son",
			"Mr. Robot",
			"Tokyo Ghoul",
			"Unrated thing",
			"Vinland Saga",
		]);
		expect(listLibrary(db, { status: "completed", sort: "title" }).cards.length).toBe(4);
		const manga = listLibrary(db, { status: "all", group: "manga_anime", sort: "title" });
		expect(manga.cards.map((c) => c.title)).toEqual(["Berserk", "Tokyo Ghoul", "Vinland Saga"]);
		expect(manga.counts.all).toBe(3);
		expect(listLibrary(db, { status: "all", group: "novels", sort: "title" }).cards.map((c) => c.groupId)).toEqual(["novels"]);
		expect(listLibrary(db, { status: "all", kind: "anime", sort: "title" }).cards.map((c) => c.title)).toEqual(["Tokyo Ghoul"]);
		expect(listLibrary(db, { status: "all", q: "erse", sort: "title" }).cards.map((c) => c.title)).toEqual(["Berserk"]);
		expect(listLibrary(db, { status: "all", q: "vi", sort: "title" }).cards.map((c) => c.title)).toEqual(["Vinland Saga"]);
		expect(listLibrary(db, { status: "all", q: '"; DROP TABLE works; --', sort: "title" }).cards).toEqual([]);
	});

	test("sorting by rating puts unrated last", () => {
		const { db } = seeded();
		const titles = listLibrary(db, { status: "all", sort: "rating" }).cards.map((c) => c.title);
		expect(titles.slice(0, 2)).toEqual(["Berserk", "Vinland Saga"]);
		expect(titles.slice(-3)).toEqual(["The Beginning After the End", "Mr. Robot", "Unrated thing"]);
	});

	test("rating ties follow your tier order, then ♥, then the title; reversing keeps the unrated last", () => {
		const { db, add } = setup();
		const ids = Object.fromEntries(
			(
				[
					["Zodiac", { rating: 8 }],
					["Alien", { rating: 8 }],
					["Heat", { rating: 8, loved: true }],
					["Ronin", { rating: 8 }],
					["Top", { rating: 10 }],
					["Low", { rating: 4 }],
					["Nothing", {}],
				] as const
			).map(([title, extra]) => [title, add(title, "movie", "completed", extra).entryId]),
		);
		// Ronin is ranked first and Zodiac second in the ★★★★ row on the Tiers page.
		entries.setTierRank(db, ids.Ronin!, 1);
		entries.setTierRank(db, ids.Zodiac!, 2);
		const titles = (reverse = false) => listLibrary(db, { status: "all", sort: "rating", reverse }).cards.map((c) => c.title);
		expect(titles()).toEqual(["Top", "Ronin", "Zodiac", "Heat", "Alien", "Low", "Nothing"]);
		expect(titles(true)).toEqual(["Low", "Alien", "Heat", "Zodiac", "Ronin", "Top", "Nothing"]);
	});

	test("titles skip a leading article and compare numbers as numbers", () => {
		const { db, add } = setup();
		for (const t of ["Resident Evil 10", "The Batman", "Resident Evil 2", "A Way Out", "An Inspector Calls", "Theodore", "Alien", "86"]) add(t, "game", "completed");
		const titles = (reverse = false) => listLibrary(db, { status: "all", sort: "title", reverse }).cards.map((c) => c.title);
		expect(titles()).toEqual(["86", "Alien", "The Batman", "An Inspector Calls", "Resident Evil 2", "Resident Evil 10", "Theodore", "A Way Out"]);
		expect(titles(true)).toEqual([...titles()].reverse());
	});

	test("year is the release year, newest first, unknown years last in both directions", () => {
		const { db, add } = setup();
		add("Old", "movie", "completed", {}, { releaseDate: "1979" });
		add("New", "movie", "completed", {}, { releaseDate: "2024" });
		add("Undated", "movie", "completed");
		add("Mid", "movie", "backlog", {}, { releaseDate: "2001" });
		const titles = (reverse = false) => listLibrary(db, { status: "all", sort: "year", reverse }).cards.map((c) => c.title);
		expect(titles()).toEqual(["New", "Mid", "Old", "Undated"]);
		expect(titles(true)).toEqual(["Old", "Mid", "New", "Undated"]);
	});

	test("updated is when you last changed the entry, not when its metadata was refreshed", () => {
		const { db, clock, ctx, add } = setup();
		const a = add("First", "movie", "completed");
		clock.advance(60_000);
		const b = add("Second", "movie", "completed");
		clock.advance(60_000);
		add("Third", "movie", "completed");
		clock.advance(60_000);
		// A metadata refresh touches the work, not the entry.
		updateWorkFields(db, b.workId, { title: "Second (refreshed)" }, clock);
		clock.advance(60_000);
		entries.updateEntry(ctx, a.entryId, { loved: true });
		const titles = (reverse = false) => listLibrary(db, { status: "all", sort: "updated", reverse }).cards.map((c) => c.title);
		expect(titles()).toEqual(["First", "Third", "Second (refreshed)"]);
		expect(titles(true)).toEqual(["Second (refreshed)", "Third", "First"]);
	});

	test("cards carry what the grid and Quick Look show", () => {
		const { db } = seeded();
		const berserk = listLibrary(db, { status: "hiatus", sort: "title" }).cards[0]!;
		expect(berserk).toMatchObject({ progressLabel: "Ch. 371", rating: 10, needsWhy: true, thumb: null, groupId: "manga_anime" });
	});

	test("tiers: every rated entry at any status, grouped by medium; completed-but-unrated last", () => {
		const { db } = seeded();
		const t = tiers(db, false);
		expect(t.tiers.map((s) => s.rating)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2]);
		const top = t.tiers[0]!;
		expect(top.label).toBe("changed something in me");
		expect(top.groups.find((g) => g.id === "manga_anime")!.cards.map((c) => c.title)).toEqual(["Berserk", "Vinland Saga"]);
		expect(t.tiers[1]!.groups.find((g) => g.id === "books")!.cards.map((c) => c.title)).toEqual(["Golden Son"]);
		expect(t.unrated.find((g) => g.id === "movies")!.cards.map((c) => c.title)).toEqual(["Unrated thing"]);
		const loved = tiers(db, true);
		expect(loved.tiers.flatMap((s) => s.groups.flatMap((g) => g.cards)).map((c) => c.title)).toEqual(["Golden Son"]);
	});
});

describe("works", () => {
	test("release dates set the year; bad dates are refused", () => {
		const { db, clock } = setup();
		const id = insertManualWork(db, { title: "Vinland Saga", kind: "manga", releaseDate: "2005-04-13" }, clock);
		expect(getWorkRow(db, id)!.year).toBe(2005);
		expect(() => insertManualWork(db, { title: "X", kind: "manga", releaseDate: "13/04/2005" }, clock)).toThrow();
		updateWorkFields(db, id, { releaseDate: "2006" }, clock);
		expect(getWorkRow(db, id)!.year).toBe(2006);
	});

	test("edits to sourced works are remembered as overrides", () => {
		const { db, clock } = setup();
		const id = insertManualWork(db, { title: "Frieren", kind: "manga" }, clock);
		db.query("UPDATE works SET source = 'tmdb', source_id = 'tv:1' WHERE id = ?").run(id);
		updateWorkFields(db, id, { kind: "anime" }, clock);
		expect(JSON.parse(getWorkRow(db, id)!.overrides)).toEqual({ kind: true });
	});

	test("media-specific details are validated", () => {
		const { db, clock } = setup();
		const id = insertManualWork(
			db,
			{ title: "House M.D.", kind: "show", details: { cast: [{ name: "Hugh Laurie", character: "Gregory House" }], network: "FOX" } },
			clock,
		);
		expect(JSON.parse(getWorkRow(db, id)!.details).cast[0].name).toBe("Hugh Laurie");
		expect(() => insertManualWork(db, { title: "x", kind: "show", details: { nonsense: 1 } as never }, clock)).toThrow();
	});
});

describe("COMPENDIUM parser", () => {
	const aliases = { TBATE: "The Beginning After the End", JJBA: "JoJo's Bizarre Adventure", "Slime Tensei": "That Time I Got Reincarnated as a Slime" };
	const parse = (text: string) => parseCompendium(text, { aliases }).items;
	const one = (section: string, header: string | null, line: string) =>
		parse([section, header, line].filter(Boolean).join("\n"))[0]!;

	test("the spec's worked examples", () => {
		expect(one("CAUGHT UP (waiting)", null, "- Chained Soldier — Ch. 173 (yes it's slop)")).toMatchObject({
			title: "Chained Soldier",
			kind: "manga",
			status: "caught_up",
			progress: { value: 173, unit: "chapter" },
			note: "yes it's slop",
		});
		expect(one("On hold", null, "- Game of Thrones — S4 E1 (FUCK TV)")).toMatchObject({
			kind: "show",
			status: "on_hold",
			progress: { season: 4, value: 1, unit: "episode" },
			note: "FUCK TV",
		});
		expect(one("Author hiatus", null, "- Berserk — Ch. 371 (RIP Miura ❤️‍🩹)")).toMatchObject({ status: "hiatus", note: "RIP Miura ❤️‍🩹" });
		expect(one("IN PROGRESS", "Manga & web novels", "- The Beginning After the End WN")).toMatchObject({
			kind: "web_novel",
			progress: null,
		});
		expect(one("RATINGS\n★★★★★ — changed something in me", "Manga & Anime", "- Tokyo Ghoul (manga)")).toMatchObject({
			kind: "manga",
			status: "completed",
			rating: 10,
		});
		expect(one("BACKLOG", "Books", "- Sun Eater (own book 1)")).toMatchObject({ kind: "book", owned: true, note: "own book 1" });
		expect(one("IN PROGRESS", "Anime & TV", "- The Mentalist — progress on Stremio")).toMatchObject({
			progress: { text: "progress on Stremio", value: null },
		});
	});

	test("two values on one line become two entries", () => {
		const items = parse("Dropped\n- Boruto — Ep. 183 / Ch. 61");
		expect(items.map((i) => [i.kind, i.progress?.unit, i.progress?.value])).toEqual([
			["anime", "episode", 183],
			["manga", "chapter", 61],
		]);
	});

	test("tier arithmetic: 2 × ★, plus 1 for ½", () => {
		const rating = (h: string) => parse(`RATINGS\n${h}\nManga & Anime\n- X`)[0]!.rating;
		expect(rating("★★★★★ — changed something in me")).toBe(10);
		expect(rating("★★★★½ — great work")).toBe(9);
		expect(rating("★★½ - passable")).toBe(5);
		expect(rating("★½ - slop")).toBe(3);
		expect(rating("★ - disgrace to media")).toBe(2);
	});

	test("lines from the real note that need care", () => {
		expect(one("On hold", null, "- Frieren - Ep. 4")).toMatchObject({ title: "Frieren", kind: "anime", progress: { value: 4 } });
		expect(one("CAUGHT UP", null, "- The Beginning After the End (web comic) — Ch. 249")).toMatchObject({
			title: "The Beginning After the End",
			kind: "manhwa",
		});
		expect(one("IN PROGRESS", "Manga & web novels", "- Slime Tensei LN ")).toMatchObject({
			title: "That Time I Got Reincarnated as a Slime",
			writtenTitle: "Slime Tensei",
			kind: "light_novel",
		});
		expect(one("BACKLOG", "Books", "- Mistborn trilogy (own it) / more Sanderson")).toMatchObject({ owned: true });
		expect(one("BACKLOG", "Manga & web novels / Anime", "- JJBA Part 7 and 8").warnings[0]).toContain("more than one title");
		expect(one("BACKLOG", "Manga & web novels / Anime", "- Hunter x Hunter (2011)").title).toBe("Hunter x Hunter (2011)");
		expect(one("BACKLOG", "Manga & web novels / Anime", "- Re:Zero - Starting Life in Another World").title).toBe(
			"Re:Zero - Starting Life in Another World",
		);
		expect(one("BACKLOG", "Shows", "- Cyberpunk S2").title).toBe("Cyberpunk S2");
		expect(one("BACKLOG", "Manga & web novels", "- slowed down manga (slowed down)").owned).toBe(false);
	});

	test("headers, legend, links and dividers", () => {
		const r = parseCompendium(
			"COMPENDIUM\nLetterboxd: https://letterboxd.com/x/ \n★ = how good it is   ♥ = how much I loved it\n" +
				"—".repeat(40) + "\n\n## IN PROGRESS\n**Books**\n- Iron Gold\nsomething odd\n",
		);
		expect(r.links.letterboxd).toBe("https://letterboxd.com/x/");
		expect(r.items.map((i) => [i.title, i.kind, i.status])).toEqual([["Iron Gold", "book", "in_progress"]]);
		expect(r.skipped).toEqual([{ lineNo: 9, text: "something odd", reason: "Not a header or a list item" }]);
	});

	test("Apple Notes list markers and Markdown export", () => {
		const items = parse("IN PROGRESS\nBooks\n• Iron Gold\n\t–\tGolden Son\n* Red Rising\n1. Morning Star\n- \\- Escaped");
		expect(items.map((i) => i.title)).toEqual(["Iron Gold", "Golden Son", "Red Rising", "Morning Star", "- Escaped"]);
	});

	test("markers for a lossless export: ♥, inline provisional rating, ×N, why", () => {
		const [i] = parse("IN PROGRESS\nLight & Web Novels\n- The Beginning After the End WN — Vol. 8.5 ~★★★★ ♥\n> what it changed: everything");
		expect(i).toMatchObject({ loved: true, rating: 8, provisional: true, progress: { value: 8.5, unit: "volume" }, why: "everything" });
		expect(parse("RATINGS\n★★★★★ — x\nManga & Anime\n- Berserk ×2")[0]).toMatchObject({ title: "Berserk", timesCompleted: 2 });
	});

	test("merging: a title under a status section and under RATINGS is one entry with both", () => {
		const text = [
			"Author hiatus",
			"- Berserk — Ch. 371 (RIP Miura)",
			"Revisit",
			"- Chainsaw Man Part 2 — Ch. 1",
			"RATINGS",
			"★★★★★ — changed something in me",
			"Manga & Anime",
			"- Berserk",
			"★★★★ — excellent",
			"Manga & Anime",
			"- Chainsaw Man",
			"- Tokyo Ghoul (manga)",
			"★★★ — fine",
			"Manga & Anime",
			"- Tokyo Ghoul (anime)",
		].join("\n");
		const merged = mergeItems(parseCompendium(text).items);
		expect(merged.map((m) => [m.title, m.kind, m.status, m.rating, m.provisional, m.note])).toEqual([
			["Berserk", "manga", "hiatus", 10, false, "RIP Miura"],
			["Chainsaw Man", "manga", "revisit", 8, false, "Part 2"],
			["Tokyo Ghoul", "manga", "completed", 8, false, null],
			["Tokyo Ghoul", "anime", "completed", 6, false, null],
		]);
		expect(merged[0]!.progress).toMatchObject({ value: 371 });
	});

	test("normalizeTitle", () => {
		expect(normalizeTitle("Chainsaw Man Part 2")).toBe("chainsaw man");
		expect(normalizeTitle("Pokémon: Adventures!")).toBe("pokemon adventures");
	});

	test("the committed sample seeds without crashing and keeps every line", async () => {
		const db = openDatabase(":memory:");
		migrate(db);
		const r = seedFromCompendium(db, await Bun.file(join(import.meta.dir, "../fixtures/sample-compendium.txt")).text());
		expect(r.skipped).toEqual([]);
		expect(r.items).toBeGreaterThan(25);
		const top = tiers(db, false).tiers[0]!.groups.find((g) => g.id === "manga_anime")!.cards.map((c) => c.title);
		expect(top).toEqual(["Berserk", "Tokyo Ghoul", "Vinland Saga"]);
		const berserk = listLibrary(db, { status: "hiatus", sort: "title" }).cards.find((c) => c.title === "Berserk")!;
		expect(berserk).toMatchObject({ rating: 10, provisional: false, progressLabel: "Ch. 371" });
		expect(getSetting(db, "theme")).toBe("dark");
	});
});

describe("covers", () => {
	/** A 60×90 BMP with a vivid orange band, so the dominant colour is predictable. */
	function makeBmp(w = 60, h = 90): Uint8Array {
		const rowSize = Math.ceil((w * 3) / 4) * 4;
		const size = 54 + rowSize * h;
		const b = new Uint8Array(size);
		const dv = new DataView(b.buffer);
		b[0] = 0x42;
		b[1] = 0x4d;
		dv.setUint32(2, size, true);
		dv.setUint32(10, 54, true);
		dv.setUint32(14, 40, true);
		dv.setInt32(18, w, true);
		dv.setInt32(22, h, true);
		dv.setUint16(26, 1, true);
		dv.setUint16(28, 24, true);
		for (let y = 0; y < h; y++)
			for (let x = 0; x < w; x++) {
				const i = 54 + y * rowSize + x * 3;
				const orange = y < h / 3;
				b[i] = orange ? 0x20 : 0x30; // B
				b[i + 1] = orange ? 0x70 : 0x30; // G
				b[i + 2] = orange ? 0xf0 : 0x30; // R
			}
		return b;
	}

	test("sniffing, fitting and colour", () => {
		expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
		expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))?.ext).toBe("png");
		expect(sniffImage(new TextEncoder().encode("<html>"))).toBeNull();
		expect(fitWithin(600, 900, 300, 450)).toEqual({ width: 300, height: 450 });
		expect(fitWithin(264, 374, 300, 450)).toEqual({ width: 264, height: 374 }); // never upscaled
		expect(fitWithin(1000, 500, 300, 300)).toEqual({ width: 300, height: 150 });
		const bmp = readBmp(makeBmp(4, 6));
		expect(bmp.pixels.length).toBe(24);
		expect(dominantColor(readBmp(makeBmp()).pixels)).toBe("#f07020");
		expect(dominantColor([[40, 40, 40], [60, 60, 60]])).toBe("#323232"); // grey covers get their average
	});

	test("setCover from a file makes a full copy, a JPEG thumbnail and a colour", async () => {
		const dir = mkdtempSync(join(tmpdir(), "compendium-cover-"));
		try {
			const { db, clock } = setup();
			const id = insertManualWork(db, { title: "Berserk", kind: "manga" }, clock);
			const src = join(dir, "in.bmp");
			await Bun.write(src, makeBmp(600, 900));
			// BMP isn't in the sniff list on purpose; convert with sips to PNG first, like a real cover file.
			Bun.spawnSync(["/usr/bin/sips", "-s", "format", "png", src, "--out", join(dir, "in.png")]);
			await setCover({ db, dataDir: dir, clock }, id, { path: join(dir, "in.png") });
			const row = getWorkRow(db, id)!;
			expect(row.cover_file).toBe(`${id}.png`);
			// Resizing to 16×16 blends the band edges a little, so check it's clearly that orange.
			const [r, g, b] = [1, 3, 5].map((i) => parseInt(row.cover_color!.slice(i, i + 2), 16)) as [number, number, number];
			expect(r).toBeGreaterThan(200);
			expect(g).toBeGreaterThan(80);
			expect(g).toBeLessThan(140);
			expect(b).toBeLessThan(60);
			expect(existsSync(join(dir, "covers/full", `${id}.png`))).toBe(true);
			const thumb = new Uint8Array(await Bun.file(join(dir, "covers/thumb", `${id}.jpg`)).arrayBuffer());
			expect(sniffImage(thumb)?.ext).toBe("jpg");
			const dims = Bun.spawnSync(["/usr/bin/sips", "-g", "pixelWidth", "-g", "pixelHeight", join(dir, "covers/thumb", `${id}.jpg`)]).stdout.toString();
			expect(dims).toContain("pixelWidth: 300");
			expect(dims).toContain("pixelHeight: 450");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a non-image is refused and nothing is written", async () => {
		const dir = mkdtempSync(join(tmpdir(), "compendium-cover-"));
		try {
			const { db, clock } = setup();
			const id = insertManualWork(db, { title: "X", kind: "manga" }, clock);
			await Bun.write(join(dir, "fake.jpg"), "<html>not an image</html>");
			await expect(setCover({ db, dataDir: dir, clock }, id, { path: join(dir, "fake.jpg") })).rejects.toThrow("isn't an image");
			expect(getWorkRow(db, id)!.cover_file).toBeNull();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("fetchUserImage (pasted cover URLs)", () => {
	const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
	const respond = (status: number, headers: Record<string, string>, body: BodyInit | null = null) => new Response(body, { status, headers });

	test("follows https redirects and returns the image", async () => {
		const seen: string[] = [];
		const fake = async (u: string | URL) => {
			seen.push(String(u));
			if (String(u).includes("a.example")) return respond(302, { location: "https://b.example/img.png" });
			return respond(200, { "content-type": "image/png" }, png);
		};
		const r = await fetchUserImage("https://a.example/cover", { fetch: fake as never });
		expect(r.finalUrl).toBe("https://b.example/img.png");
		expect(r.bytes.length).toBe(png.length);
		expect(seen).toEqual(["https://a.example/cover", "https://b.example/img.png"]);
	});

	test("refuses http, http redirects, non-images, and oversize images", async () => {
		const ok = async () => respond(200, { "content-type": "image/png" }, png);
		await expect(fetchUserImage("http://a.example/x.png", { fetch: ok as never })).rejects.toThrow(FetchError);
		await expect(fetchUserImage("not a url", { fetch: ok as never })).rejects.toThrow("doesn't look like a link");
		const toHttp = async () => respond(301, { location: "http://evil.example/x.png" });
		await expect(fetchUserImage("https://a.example/x", { fetch: toHttp as never })).rejects.toThrow("https");
		const html = async () => respond(200, { "content-type": "text/html" }, "<html>");
		await expect(fetchUserImage("https://a.example/x", { fetch: html as never })).rejects.toThrow("isn't an image");
		const big = async () => respond(200, { "content-type": "image/png", "content-length": String(11 * 1024 * 1024) }, png);
		await expect(fetchUserImage("https://a.example/x", { fetch: big as never })).rejects.toThrow("10 MB");
		const loop = async () => respond(302, { location: "https://a.example/again" });
		await expect(fetchUserImage("https://a.example/x", { fetch: loop as never })).rejects.toThrow("redirects");
	});

	test("allowlist matches hosts and subdomains, not lookalikes", () => {
		expect(isAllowedHost("archive.org")).toBe(true);
		expect(isAllowedHost("dn710308.ca.archive.org")).toBe(true);
		expect(isAllowedHost("evilarchive.org")).toBe(false);
		expect(isAllowedHost("api.themoviedb.org.evil.com")).toBe(false);
	});
});

describe("core API (what the UI calls)", () => {
	function core() {
		const db = openDatabase(":memory:");
		migrate(db);
		const shell: Shell = { pickFolder: async () => null, pickImageFile: async () => null, pickImportFile: async () => null, reveal() {}, openExternal() {} };
		return createCore({
			db,
			secrets: memoryStore(),
			shell,
			clock: makeClock(),
			app: { name: "C", version: "0", channel: "test", dataDir: mkdtempSync(join(tmpdir(), "compendium-api-")), dbPath: ":memory:", snapshot: null },
			fetch: (async () => new Response("nope", { status: 404 })) as never,
		});
	}

	test("the M1 done-when check: add Berserk by hand, rate it ★★★★★, see it in the top tier", async () => {
		const api = core();
		const added = await api.addManual({
			work: { title: "Berserk", kind: "manga", creators: [{ name: "Kentaro Miura", role: "author" }], releaseDate: "1989" },
			status: "hiatus",
			cover: { url: "https://example.com/berserk.jpg" }, // the fake network says 404
		});
		expect(added).toMatchObject({ ok: true, coverError: "The server answered 404." });
		const workId = (added as { workId: string }).workId;
		const view = (await api.getWork({ workId }))!;
		const rated = await api.updateEntry({ entryId: view.entry!.id, patch: { rating: 10, why: "Guts." } });
		expect(rated).toMatchObject({ ok: true, entry: { rating: 10, provisional: true } }); // hiatus = unfinished
		const top = (await api.tiers({ lovedOnly: false })).tiers[0]!;
		expect(top.groups.find((g) => g.name === "Manga & Anime")!.cards.map((c) => c.title)).toEqual(["Berserk"]);
		const bump = await api.bumpProgress({ entryId: view.entry!.id, delta: 1 });
		expect(bump).toMatchObject({ ok: true, entry: { progressLabel: "Ch. 1" } });
		const history = (await api.getWork({ workId }))!.history.map((h) => h.type);
		expect(history).toContain("progress");
	});

	test("bad input comes back as a readable error", async () => {
		const api = core();
		expect(await api.addManual({ work: { title: "  ", kind: "manga" }, status: "backlog" })).toEqual({ ok: false, error: "A title is needed" });
		const ok = (await api.addManual({ work: { title: "Monster", kind: "manga" }, status: "backlog" })) as { workId: string };
		const entryId = (await api.getWork({ workId: ok.workId }))!.entry!.id;
		expect(await api.updateEntry({ entryId, patch: { rating: 1 } })).toMatchObject({ ok: false, error: expect.stringContaining("lowest") });
		expect(await api.bumpProgress({ entryId: "nope", delta: 1 })).toEqual({ ok: false, error: "That entry no longer exists." });
		expect(await api.getWork({ workId: "nope" })).toBeNull();
	});
});
