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

	test("notes: top genre, ★ vs ♥ and drop rate", () => {
		const { db } = seeded();
		const off = getStats(db, { year: 2026, includeProvisional: false }, clock);
		expect(off.notes).toEqual([
			"In Books, Science Fiction averages 4.5 stars across 3.",
			"Loved more than rated (♥ with ★★★½ or less): Hades.",
			"Rated, not loved (★★★★½ or more, no ♥): Berserk and Golden Son.",
			"You've dropped 1 and finished 7: a 13% drop rate.",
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

	test("listWords", () => {
		expect(listWords([])).toBe("");
		expect(listWords(["a"])).toBe("a");
		expect(listWords(["a", "b"])).toBe("a and b");
		expect(listWords(["a", "b", "c"])).toBe("a, b and c");
	});
});
