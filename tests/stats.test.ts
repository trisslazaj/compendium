import { describe, expect, test } from "bun:test";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { getSetting, setSetting } from "../src/core/settings";
import { getStats, listWords } from "../src/core/stats";
import { insertManualWork } from "../src/core/works";
import type { Kind, Status } from "../src/shared/rpc";

// Nov 6 2026, 9:00 local, so "this year" is 2026 and the latest month is November.
const clock = () => new Date(2026, 10, 6, 9, 0);

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const add = (
		title: string,
		kind: Kind,
		status: Status,
		extra: Partial<entries.EntryInit> = {},
		genres: string[] = [],
		origin: entries.EventOrigin = "app",
	) =>
		transaction(db, () => {
			const workId = insertManualWork(db, { title, kind, genres }, clock);
			const entryId = entries.insertEntry({ db, clock, origin }, workId, { status, ...extra });
			return { workId, entryId };
		});
	return { db, add };
}

/** A small library with known answers. */
function seeded() {
	const s = setup();
	const { add } = s;
	const scifi = ["Science Fiction"];
	add("Red Rising", "book", "completed", { finishedOn: "2026-03-10", rating: 10, loved: true }, scifi);
	add("Golden Son", "book", "completed", { finishedOn: "2026-03-31", rating: 9 }, scifi);
	add("Morning Star", "book", "completed", { finishedOn: "2026-11-02", rating: 8 }, scifi);
	add("Hades", "game", "completed", { finishedOn: "2026-07-04", rating: 7, loved: true });
	add("Celeste", "game", "completed", { finishedOn: "2026-07-30", rating: 8 });
	add("Berserk", "manga", "completed", { finishedOn: "2025-05-01", rating: 10 });
	// Imported without dates: counts as undated, never in a month.
	add("Monster", "manga", "completed", {}, [], "import");
	const frieren = add("Frieren", "anime", "in_progress", { startedOn: "2026-10-01", rating: 4, provisional: true, loved: true });
	add("Vinland Saga", "manga", "dropped");
	add("Dune", "book", "backlog");
	// One in-app progress step this year.
	entries.bumpProgress({ db: s.db, clock, origin: "app" }, frieren.entryId, 1);
	return s;
}

describe("stats: a year in covers", () => {
	test("years: dated finishes plus the current year, newest first", () => {
		const { db } = seeded();
		const v = getStats(db, { year: null, includeProvisional: false }, clock);
		expect(v.year).toBe(2026);
		expect(v.years).toEqual([2026, 2025]);
	});

	test("months run from now back to January, newest first, bucketed by local finish date", () => {
		const { db } = seeded();
		const v = getStats(db, { year: 2026, includeProvisional: false }, clock);
		expect(v.months.map((m) => m.label)).toEqual([
			"November",
			"October",
			"September",
			"August",
			"July",
			"June",
			"May",
			"April",
			"March",
			"February",
			"January",
		]);
		const titles = (month: string) => v.months.find((m) => m.month === month)!.cards.map((c) => c.title);
		expect(titles("2026-11")).toEqual(["Morning Star"]);
		expect(titles("2026-07")).toEqual(["Hades", "Celeste"]);
		// The 31st stays in March: finish dates are local calendar dates, never shifted.
		expect(titles("2026-03")).toEqual(["Red Rising", "Golden Son"]);
		expect(titles("2026-10")).toEqual([]);
		const card = v.months[0]!.cards[0]!;
		expect(card.groupId).toBe("books");
		expect(card.status).toBe("completed");
	});

	test("a past year shows all twelve months", () => {
		const { db } = seeded();
		const v = getStats(db, { year: 2025, includeProvisional: false }, clock);
		expect(v.months).toHaveLength(12);
		expect(v.months[0]!.label).toBe("December");
		expect(v.months.find((m) => m.month === "2025-05")!.cards.map((c) => c.title)).toEqual(["Berserk"]);
		expect(v.lede).toBe("You finished 1 manga in 2025. Berserk got five stars.");
	});

	test("the lede reads like a sentence", () => {
		const { db } = seeded();
		const v = getStats(db, { year: 2026, includeProvisional: false }, clock);
		expect(v.lede).toBe(
			"You finished 5 things in 2026: 3 books and 2 games. Red Rising got five stars. You loved 2 of them. " +
				"You also started 1 thing you haven't finished yet. Along the way you logged 1 step of progress.",
		);
	});

	test("undated finishes are counted, not placed", () => {
		const { db } = seeded();
		const v = getStats(db, { year: 2026, includeProvisional: false }, clock);
		expect(v.undated).toBe(1);
		const placed = v.months.flatMap((m) => m.cards.map((c) => c.title));
		expect(placed).not.toContain("Monster");
	});

	test("all-time line, with and without provisional ratings", () => {
		const { db } = seeded();
		const off = getStats(db, { year: 2026, includeProvisional: false }, clock);
		// 10, 9, 8, 7, 8, 10 → 52 / 6 half-stars → 4.3 stars.
		expect(off.allTime).toBe("10 entries: 7 finished, 1 in progress and 1 waiting in the backlog. 6 rated, averaging 4.3 stars; 3 loved.");
		const on = getStats(db, { year: 2026, includeProvisional: true }, clock);
		// Frieren's provisional 4 joins: 56 / 7 → 4.0 stars.
		expect(on.allTime).toContain("7 rated, averaging 4.0 stars");
	});

	test("notes: top genre, ★ vs ♥, drop rate and backlog", () => {
		const { db } = seeded();
		const off = getStats(db, { year: 2026, includeProvisional: false }, clock);
		expect(off.notes).toEqual([
			"In Books, Science Fiction averages 4.5 stars across 3.",
			"Loved more than rated (♥ with ★★★½ or less): Hades.",
			"Rated, not loved (★★★★½ or more, no ♥): Berserk and Golden Son.",
			"You've dropped 1 and finished 7: a 13% drop rate.",
			"The backlog holds 1 book: Dune, waiting since November 2026.",
		]);
		// Provisional ratings only join the ★ vs ♥ lists when asked.
		const on = getStats(db, { year: 2026, includeProvisional: true }, clock);
		expect(on.notes).toContain("Loved more than rated (♥ with ★★★½ or less): Hades and Frieren.");
	});

	test("genre notes need three rated entries and follow the medium_groups setting", () => {
		const { db, add } = setup();
		add("A", "game", "completed", { finishedOn: "2026-01-01", rating: 10 }, ["Roguelike"]);
		add("B", "game", "completed", { finishedOn: "2026-01-02", rating: 8 }, ["Roguelike"]);
		expect(getStats(db, { year: 2026, includeProvisional: false }, clock).notes.some((n) => n.includes("Roguelike"))).toBe(false);
		add("C", "game", "completed", { finishedOn: "2026-01-03", rating: 6 }, ["roguelike", "Platformer"]);
		add("D", "game", "completed", { finishedOn: "2026-01-04", rating: 4 }, ["Platformer"]);
		add("E", "game", "completed", { finishedOn: "2026-01-05", rating: 2 }, ["Platformer"]);
		const groups = getSetting(db, "medium_groups").map((g) => (g.id === "games" ? { ...g, name: "Video Games" } : g));
		setSetting(db, "medium_groups", groups);
		const v = getStats(db, { year: 2026, includeProvisional: false }, clock);
		// Genre names group case-insensitively; Roguelike (10, 8, 6) beats Platformer (6, 4, 2).
		expect(v.notes[0]).toBe("In Video Games, Roguelike rates highest: 4.0 stars on average across 3.");
		expect(v.months.at(-1)!.cards[0]!.groupId).toBe("games");
	});

	test("rated-not-loved stays quiet until you use ♥", () => {
		const { db, add } = setup();
		add("A", "movie", "completed", { finishedOn: "2026-02-01", rating: 10 });
		const v = getStats(db, { year: 2026, includeProvisional: false }, clock);
		expect(v.notes.some((n) => n.startsWith("Rated, not loved"))).toBe(false);
	});

	test("an empty library", () => {
		const { db } = setup();
		const v = getStats(db, { year: null, includeProvisional: false }, clock);
		expect(v.years).toEqual([2026]);
		expect(v.lede).toBe("Nothing finished in 2026 yet.");
		expect(v.allTime).toBe("Nothing in your library yet.");
		expect(v.notes).toEqual([]);
		expect(v.undated).toBe(0);
		expect(v.months).toHaveLength(11);
		expect(v.months.every((m) => m.cards.length === 0)).toBe(true);
	});

	test("rereads still count the first finish", () => {
		const { db, add } = setup();
		const { entryId } = add("Mob Psycho 100", "anime", "completed", { finishedOn: "2026-04-12", rating: 9 });
		entries.startReread({ db, clock, origin: "app" }, entryId);
		const v = getStats(db, { year: 2026, includeProvisional: false }, clock);
		expect(v.months.find((m) => m.month === "2026-04")!.cards.map((c) => c.title)).toEqual(["Mob Psycho 100"]);
	});

	test("creators: most rated and highest rated, at least 2 rated each, publishers left out", () => {
		const { db } = setup();
		const add = (title: string, rating: number | null, creators: { name: string; role: string }[], extra: Partial<entries.EntryInit> = {}) =>
			transaction(db, () => entries.insertEntry({ db, clock }, insertManualWork(db, { title, kind: "book", creators }, clock), { status: "completed", rating, ...extra }));
		const brown = { name: "Pierce Brown", role: "author" };
		const tor = { name: "Tor", role: "publisher" };
		add("Red Rising", 10, [brown, tor]);
		add("Golden Son", 8, [brown, tor]);
		add("Morning Star", 8, [brown, tor]);
		// Credited twice on one work (author and artist): still one rated entry for Miura.
		add("Berserk", 10, [{ name: "Kentaro Miura", role: "author" }, { name: "Kentaro Miura", role: "artist" }]);
		add("Berserk Deluxe", 10, [{ name: "kentaro miura ", role: "author" }]);
		add("Lone Book", 10, [{ name: "One Hit", role: "author" }]); // only one rated: never named
		add("Unrated", null, [brown]); // unrated entries don't count

		const v = getStats(db, { year: 2026, includeProvisional: false }, clock);
		expect(v.notes.filter((n) => n.includes("creator"))).toEqual([
			"Most rated creator: Pierce Brown, 3 rated, averaging 4.3 stars.",
			"Highest rated creator: Kentaro Miura, 5.0 stars on average across 2.",
		]);
		expect(v.notes.join(" ")).not.toContain("Tor");

		// The same creator both ways reads as one note; provisional ratings follow the toggle.
		const s2 = setup();
		const add2 = (title: string, rating: number, provisional: boolean) =>
			transaction(s2.db, () =>
				entries.insertEntry({ db: s2.db, clock }, insertManualWork(s2.db, { title, kind: "game", creators: [{ name: "Supergiant", role: "developer" }] }, clock), {
					status: "in_progress",
					rating,
					provisional,
				}),
			);
		add2("Hades", 9, false);
		add2("Hades II", 8, true);
		expect(getStats(s2.db, { year: 2026, includeProvisional: false }, clock).notes.some((n) => n.includes("creator"))).toBe(false);
		expect(getStats(s2.db, { year: 2026, includeProvisional: true }, clock).notes).toContain(
			"Most rated and highest rated creator: Supergiant, 2 rated, averaging 4.3 stars.",
		);
	});

	test("creators: a tie at the top isn't called most rated", () => {
		const { db } = setup();
		const add = (title: string, rating: number, name: string) =>
			transaction(db, () => entries.insertEntry({ db, clock }, insertManualWork(db, { title, kind: "movie", creators: [{ name, role: "director" }] }, clock), { status: "completed", rating }));
		add("A", 6, "Villeneuve");
		add("B", 8, "Villeneuve");
		add("C", 10, "Miyazaki");
		add("D", 10, "Miyazaki");
		const notes = getStats(db, { year: 2026, includeProvisional: false }, clock).notes.filter((n) => n.includes("creator"));
		expect(notes).toEqual(["Highest rated creator: Miyazaki, 5.0 stars on average across 2."]);
	});

	test("backlog: its size by kind and what has waited longest, by date added", () => {
		const { db } = setup();
		const add = (title: string, kind: Kind, added: Date, status: Status = "backlog") =>
			transaction(db, () => entries.insertEntry({ db, clock: () => added }, insertManualWork(db, { title, kind }, clock), { status }));
		add("Dune", "book", new Date(2026, 4, 2));
		add("Blood Meridian", "book", new Date(2024, 2, 15));
		add("Elden Ring", "game", new Date(2025, 0, 9));
		add("Heat", "movie", new Date(2026, 8, 1));
		add("Sun Eater", "book", new Date(2025, 6, 20));
		add("Started Already", "book", new Date(2023, 0, 1), "in_progress"); // not in the backlog
		const backlog = (d = db) => getStats(d, { year: 2026, includeProvisional: false }, clock).notes.filter((n) => n.includes("backlog") || n.startsWith("Waiting"));
		expect(backlog()).toEqual([
			"The backlog holds 5: 3 books, 1 movie and 1 game.",
			"Waiting longest: Blood Meridian (since March 2024), Elden Ring and Sun Eater.",
		]);

		// One kind only, and more kinds than fit in a sentence.
		const one = setup();
		for (const [i, t] of ["A", "B"].entries()) transaction(one.db, () => entries.insertEntry({ db: one.db, clock: () => new Date(2026, i, 1) }, insertManualWork(one.db, { title: t, kind: "album" }, clock), { status: "backlog" }));
		expect(backlog(one.db)).toEqual(["The backlog holds 2 albums.", "Waiting longest: A (since January 2026) and B."]);
		for (const [i, k] of (["anime", "show", "comic"] as Kind[]).entries()) add(`More ${i}`, k, new Date(2026, 9, i + 1));
		expect(backlog()[0]).toBe("The backlog holds 8: 3 books, 1 anime, 1 comic and 3 more.");
	});

	test("listWords", () => {
		expect(listWords([])).toBe("");
		expect(listWords(["a"])).toBe("a");
		expect(listWords(["a", "b"])).toBe("a and b");
		expect(listWords(["a", "b", "c"])).toBe("a, b and c");
	});
});
