import { describe, expect, test } from "bun:test";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { getSetting, setSetting } from "../src/core/settings";
import { getStats } from "../src/core/stats";
import { countryName } from "../src/core/statsSections";
import { count, listWords, num, starsWords } from "../src/core/statsWords";
import { insertManualWork } from "../src/core/works";
import type { Creator, Kind, StatsSection, StatsSectionId, Status } from "../src/shared/rpc";

// Nov 6 2026, 9:00 local, so "this year" is 2026 and the latest month is November.
const clock = () => new Date(2026, 10, 6, 9, 0);

interface Extra extends Partial<entries.EntryInit> {
	genres?: string[];
	creators?: Creator[];
	released?: string;
	country?: string;
}

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const add = (title: string, kind: Kind, status: Status, extra: Extra = {}, origin: entries.EventOrigin = "app") =>
		transaction(db, () => {
			const { genres, creators, released, country, ...init } = extra;
			const workId = insertManualWork(db, { title, kind, genres, creators, releaseDate: released }, clock);
			if (country) db.query("UPDATE works SET country = ? WHERE id = ?").run(country, workId);
			const entryId = entries.insertEntry({ db, clock, origin }, workId, { status, ...init });
			return { workId, entryId };
		});
	const stats = (o: { year?: number | null; prov?: boolean } = {}) => getStats(db, { year: o.year ?? null, includeProvisional: o.prov ?? false }, clock);
	const part = (id: StatsSectionId, o: { year?: number | null; prov?: boolean } = {}) => stats(o).sections.find((s) => s.id === id);
	return { db, add, stats, part };
}

/** A small library with known answers. */
function seeded() {
	const s = setup();
	const { add } = s;
	const genres = ["Science Fiction"];
	add("Red Rising", "book", "completed", { finishedOn: "2026-03-10", rating: 10, loved: true, genres });
	add("Golden Son", "book", "completed", { finishedOn: "2026-03-31", rating: 9, genres });
	add("Morning Star", "book", "completed", { finishedOn: "2026-11-02", rating: 8, genres });
	add("Hades", "game", "completed", { finishedOn: "2026-07-04", rating: 7, loved: true });
	add("Celeste", "game", "completed", { finishedOn: "2026-07-30", rating: 8 });
	add("Berserk", "manga", "completed", { finishedOn: "2025-05-01", rating: 10 });
	// Imported without dates: counts as undated, never in a month.
	add("Monster", "manga", "completed", {}, "import");
	add("Frieren", "anime", "in_progress", { rating: 4, provisional: true, loved: true });
	add("Vinland Saga", "manga", "dropped");
	add("Dune", "book", "backlog");
	return s;
}

/** The covers on a section's shelf (Highest Rated). */
const titles = (s: StatsSection | undefined) => s!.cards.map((c) => c.title);
/** A section's list as [label, count] rows. */
const rows = (s: StatsSection | undefined) => s!.list.map((x) => [x.label, x.n]);

describe("stats by year", () => {
	test("years: only years with a dated finish, newest first; the newest is the default", () => {
		const { stats } = seeded();
		const v = stats();
		expect(v.years).toEqual([2026, 2025]);
		expect(v.year).toBe(2026);
		// A year with nothing dated in it falls back to the newest.
		expect(stats({ year: 2019 }).year).toBe(2026);
		expect(stats({ year: 2025 }).year).toBe(2025);
	});

	test("months run from now back to January, newest first, bucketed by local finish date", () => {
		const { stats } = seeded();
		const v = stats({ year: 2026 });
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
		const inMonth = (month: string) => v.months.find((m) => m.month === month)!.cards.map((c) => c.title);
		expect(inMonth("2026-11")).toEqual(["Morning Star"]);
		expect(inMonth("2026-07")).toEqual(["Hades", "Celeste"]);
		// The 31st stays in March: finish dates are local calendar dates, never shifted.
		expect(inMonth("2026-03")).toEqual(["Red Rising", "Golden Son"]);
		expect(inMonth("2026-10")).toEqual([]);
		const card = v.months[0]!.cards[0]!;
		expect(card.groupId).toBe("books");
		expect(card.status).toBe("completed");
	});

	test("a past year shows all twelve months", () => {
		const { stats } = seeded();
		const v = stats({ year: 2025 });
		expect(v.months).toHaveLength(12);
		expect(v.months[0]!.label).toBe("December");
		expect(v.months.find((m) => m.month === "2025-05")!.cards.map((c) => c.title)).toEqual(["Berserk"]);
	});

	test("undated finishes are counted, not placed, and one quiet line says what that means", () => {
		const { stats, add } = seeded();
		const v = stats({ year: 2026 });
		expect(v.undated).toBe(1);
		expect(v.months.flatMap((m) => m.cards.map((c) => c.title))).not.toContain("Monster");
		expect(v.undatedLine).toBe("One finished thing has no date, so the years are incomplete.");
		for (const t of ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"]) add(t, "movie", "completed", {}, "import");
		expect(stats().undatedLine).toBe("12 finished things have no date, so the years are incomplete.");
	});

	test("with one dated year the line says so; with none there's no year at all", () => {
		const one = setup();
		one.add("Dated", "game", "completed", { finishedOn: "2024-02" });
		one.add("Undated", "game", "completed", {}, "import");
		expect(one.stats().undatedLine).toBe("One finished thing has no date, so the year is incomplete.");

		const none = setup();
		for (const t of ["A", "B", "C"]) none.add(t, "movie", "completed", {}, "import");
		const v = none.stats();
		expect(v.year).toBeNull();
		expect(v.years).toEqual([]);
		expect(v.months).toEqual([]);
		expect(v.undatedLine).toBe("None of the three finished things has a date yet, so there's nothing to show by year.");
		// The rest of the page doesn't need dates.
		expect(v.standing).toEqual([{ key: "completed", n: 3 }]);
	});

	test("rereads still count the first finish", () => {
		const { db, add, stats } = setup();
		const { entryId } = add("Mob Psycho 100", "anime", "completed", { finishedOn: "2026-04-12", rating: 9 });
		entries.startReread({ db, clock, origin: "app" }, entryId);
		expect(stats({ year: 2026 }).months.find((m) => m.month === "2026-04")!.cards.map((c) => c.title)).toEqual(["Mob Psycho 100"]);
	});
});

describe("stats, all time", () => {
	test("the counts: the backlog, where things stand, each section's number, and every year's finishes", () => {
		const v = seeded().stats();
		expect(v.standing).toEqual([{ key: "completed", n: 7 }, { key: "in_progress", n: 1 }, { key: "dropped", n: 1 }]);
		const of = (id: StatsSectionId) => v.sections.find((s) => s.id === id)!;
		expect(of("top").figure).toEqual({ value: "2", label: "with five stars" });
		expect(of("ratings").figure).toEqual({ value: "4.3", label: "average of 6 ratings" });
		expect(v.backlog).toBe(1);
		// Every year's bar, with what the note on it says: the kinds, the genres, the average and the five-star count.
		expect(v.yearCounts).toEqual([
			{ year: 2025, n: 1, kinds: [{ kind: "manga", n: 1 }], genres: [], average: "5.0", fives: 1 },
			{ year: 2026, n: 5, kinds: [{ kind: "book", n: 3 }, { kind: "game", n: 2 }], genres: ["Science Fiction"], average: "4.2", fives: 1 },
		]);
		// A list is six rows at most: decades run back in time, and the oldest share the last row.
		const old = setup();
		for (let d = 1950; d <= 2020; d += 10) for (const n of [1, 2]) old.add(`From ${d} ${n}`, "movie", "completed", { released: `${d + n}-01-01` });
		expect(rows(old.part("decades"))).toEqual([["2020s", 2], ["2010s", 2], ["2000s", 2], ["1990s", 2], ["1980s", 2], ["Earlier", 6]]);
		// A gap between two years is a year of its own, with nothing in it.
		const gap = setup();
		gap.add("A", "book", "completed", { finishedOn: "2020-05-01" });
		gap.add("B", "book", "completed", { finishedOn: "2023" });
		expect(gap.stats().yearCounts.map((y) => y.n)).toEqual([1, 0, 0, 1]);
		expect(gap.stats().yearCounts[1]).toEqual({ year: 2021, n: 0, kinds: [], genres: [], average: null, fives: 0 });
		expect(setup().stats().yearCounts).toEqual([]);
	});

	test("an empty library has nothing to count", () => {
		const v = setup().stats();
		expect(v.empty).toBe(true);
		expect(v.sections).toEqual([]);
		expect(v.year).toBeNull();
		expect(v.undatedLine).toBeNull();
	});

	test("the seeded library: Highest Rated and Ratings, too little for the lists", () => {
		const { stats } = seeded();
		const v = stats();
		expect(v.empty).toBe(false);
		expect(v.provisional).toBe(1);
		// Too few works with genres, creators, years or countries for those sections.
		expect(v.sections.map((s) => s.id)).toEqual(["top", "ratings"]);
		// Highest Rated: the five stars, filled with four stars and up.
		expect(titles(v.sections.find((s) => s.id === "top"))).toEqual(["Red Rising", "Berserk", "Golden Son", "Celeste", "Morning Star"]);
		// Fewer than ten ratings: no bars.
		expect(v.sections.find((s) => s.id === "ratings")!.spread).toBeNull();
	});

	test("provisional ratings count only when asked", () => {
		const { part } = seeded();
		expect(part("ratings")!.figure).toEqual({ value: "4.3", label: "average of 6 ratings" });
		expect(part("ratings", { prov: true })!.figure).toEqual({ value: "4.0", label: "average of 7 ratings" });
	});

	test("a library that's all backlog counts only the backlog", () => {
		const { add, stats } = setup();
		for (const t of ["Serial", "Radiolab", "99% Invisible"]) add(t, "album", "backlog", { rating: 10, loved: true, genres: ["Rock"] });
		const v = stats();
		expect(v.empty).toBe(false);
		expect(v.backlog).toBe(3);
		// Rated and loved, but only waiting: nothing else counts them.
		expect(v.sections).toEqual([]);
		expect(v.standing).toEqual([]);
		expect(v.odds).toEqual([]);
	});

	test("a thin library leaves out what it can't support", () => {
		const { add, stats, part } = setup();
		add("A", "book", "completed", { rating: 8, genres: ["Fantasy"], released: "2001" });
		add("B", "game", "completed", { rating: 6 });
		add("C", "movie", "backlog");
		expect(stats().sections.map((s) => s.id)).toEqual(["top"]);
		expect(part("top")!.figure).toEqual({ value: "1", label: "with four stars" });
		expect(titles(part("top"))).toEqual(["A"]);
		add("D", "game", "completed", { rating: 10 });
		expect(part("top")!.figure).toEqual({ value: "1", label: "with five stars" });
		expect(titles(part("top"))).toEqual(["D", "A"]);
	});

	test("Highest Rated: every five-star first, whatever its kind, then four stars and up", () => {
		const { add, part } = setup();
		for (const [t, r] of [["G1", 10], ["G2", 10], ["G3", 10], ["G4", 8], ["G5", 8]] as const) add(t, "game", "completed", { rating: r });
		for (const [t, r] of [["M1", 10], ["M2", 7], ["M3", 7], ["M4", 6], ["M5", 6]] as const) add(t, "movie", "completed", { rating: r });
		const top = part("top")!;
		expect(top.figure).toEqual({ value: "4", label: "with five stars" });
		expect(titles(top)).toEqual(["G1", "G2", "G3", "M1", "G4", "G5"]);

		const none = setup();
		for (const [t, r] of [["A", 9], ["B", 9], ["C", 6]] as const) none.add(t, "book", "completed", { rating: r });
		expect(none.part("top")!.figure).toEqual({ value: "2", label: "with 4½ stars" });
		// Below five stars the shelf is still everything at the highest rating.
		expect(titles(none.part("top"))).toEqual(["A", "B"]);
	});

	test("Ratings: the average, and from ten ratings a bar each, with the run most land in and your tier's own words", () => {
		const gen = setup();
		[8, 8, 8, 8, 8, 9, 9, 9, 7, 7, 4].forEach((r, i) => gen.add(`T${i}`, "movie", "completed", { rating: r }));
		const s = gen.part("ratings")!;
		expect(s.figure).toEqual({ value: "3.9", label: "average of 11 ratings" });
		expect(s.spread!.map((b) => [b.rating, b.n, b.common])).toEqual([
			[2, 0, false],
			[3, 0, false],
			[4, 1, false],
			[5, 0, false],
			[6, 0, false],
			[7, 2, false],
			[8, 5, true],
			[9, 3, true],
			[10, 0, false],
		]);
		expect(s.spread!.find((b) => b.rating === 8)!.label).toBe("excellent at what it's trying to be");
		// Your own tier labels.
		setSetting(gen.db, "tiers", getSetting(gen.db, "tiers").map((t) => (t.rating === 8 ? { ...t, label: "Very good" } : t)));
		expect(gen.part("ratings")!.spread!.find((b) => b.rating === 8)!.label).toBe("Very good");

		const harsh = setup();
		[2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 6].forEach((r, i) => harsh.add(`T${i}`, "game", "completed", { rating: r }));
		expect(harsh.part("ratings")!.spread!.filter((b) => b.common).map((b) => b.rating)).toEqual([2, 3]);
	});

	test("Creators: works you've spent time on, publishers aside, pairs as one", () => {
		const { add, part } = setup();
		const brown = { name: "Pierce Brown", role: "author" };
		const tor = { name: "Tor", role: "Publisher" }; // roles vary in case
		add("Red Rising", "book", "completed", { rating: 10, creators: [brown, tor] });
		add("Golden Son", "book", "completed", { rating: 8, creators: [brown, tor] });
		add("Morning Star", "book", "completed", { rating: 8, creators: [brown, tor] });
		add("Iron Gold", "book", "in_progress", { creators: [{ name: "pierce brown ", role: "Author" }] });
		add("Dark Age", "book", "backlog", { creators: [brown] }); // waiting: not a return
		// Credited twice on one work (author and artist): still one work for Miura.
		add("Berserk", "manga", "completed", { rating: 10, creators: [{ name: "Kentaro Miura", role: "author" }, { name: "Kentaro Miura", role: "artist" }] });
		add("Berserk Deluxe", "manga", "completed", { rating: 10, creators: [{ name: "Kentaro Miura", role: "author" }] });
		add("Gigantomakhia", "manga", "completed", { rating: 10, creators: [{ name: "Kentaro Miura", role: "author" }] });
		const russos = [{ name: "Anthony Russo", role: "director" }, { name: "Joe Russo", role: "director" }];
		add("Winter Soldier", "movie", "completed", { rating: 9, creators: russos });
		add("Civil War", "movie", "completed", { rating: 7, creators: russos });
		add("Infinity War", "movie", "completed", { rating: 8, creators: russos });
		for (const t of ["Taxi Driver", "Goodfellas", "Casino"]) add(t, "movie", "backlog", { creators: [{ name: "Martin Scorsese", role: "director" }] });

		const s = part("creators")!;
		// Most works first; at the same count, the one you rate higher.
		expect(rows(s)).toEqual([["Pierce Brown", 4], ["Kentaro Miura", 3], ["Anthony Russo and Joe Russo", 3]]);
		expect(JSON.stringify(s)).not.toContain("Tor");
		expect(JSON.stringify(s)).not.toContain("Scorsese");
	});

	test("Creators: three works each, or two when fewer than two people have three", () => {
		const by = (name: string) => [{ name, role: "director" }];
		const { add, part } = setup();
		for (const [t, r] of [["A", 10], ["B", 9], ["C", 9]] as const) add(t, "movie", "completed", { rating: r, creators: by("Villeneuve") });
		for (const [t, r] of [["D", 10], ["E", 9], ["F", 10]] as const) add(t, "movie", "completed", { rating: r, creators: by("Miyazaki") });
		for (const [t, r] of [["G", 6], ["H", 8]] as const) add(t, "movie", "completed", { rating: r, creators: by("Gunn") });
		expect(rows(part("creators"))).toEqual([["Miyazaki", 3], ["Villeneuve", 3]]);

		const few = setup();
		for (const t of ["A", "B", "C"]) few.add(t, "movie", "completed", { creators: by("Villeneuve") });
		for (const t of ["G", "H"]) few.add(t, "movie", "completed", { creators: by("Gunn") });
		few.add("I", "movie", "completed", { creators: by("Solo") });
		expect(rows(few.part("creators"))).toEqual([["Villeneuve", 3], ["Gunn", 2]]);
	});

	test("Genres: grouped case aside, in their most common spelling, most first", () => {
		const { add, part } = setup();
		const r = [8, 8, 7, 7, 6, 6, 8, 7];
		r.forEach((x, i) => add(`Adv ${i}`, "game", "completed", { rating: x, genres: ["Adventure"] }));
		[9, 9, 10, 9, 9].forEach((x, i) => add(`RPG ${i}`, "game", "completed", { rating: x, genres: ["role-playing", "adventure"] }));
		[5, 5, 6, 4, 5].forEach((x, i) => add(`Com ${i}`, "movie", "completed", { rating: x, genres: ["Comedy"] }));
		add("Outlier", "movie", "completed", { rating: 10, genres: ["Opera"] });
		// Adventure: 13 works, "Adventure" the common spelling. Role-playing and Comedy tie, and the one you rate higher comes first.
		expect(rows(part("genres"))).toEqual([["Adventure", 13], ["Role-playing", 5], ["Comedy", 5], ["Opera", 1]]);
	});

	test("Decades: newest first, from what you've spent time on", () => {
		const { add, part } = setup();
		["2012", "2014", "2015", "2016", "2018", "2019"].forEach((y, i) => add(`New ${i}`, "movie", "completed", { released: y, rating: 7 }));
		["1994", "1995", "1997", "1998", "1999"].forEach((y, i) => add(`Old ${i}`, "movie", "completed", { released: y, rating: 10 }));
		add("Older", "movie", "completed", { released: "1968" });
		// Not something you've seen yet, so its decade isn't yours.
		add("Waiting", "movie", "backlog", { released: "1931" });
		expect(rows(part("decades"))).toEqual([["2010s", 6], ["1990s", 5], ["1960s", 1]]);
	});

	test("Countries: only when enough works know theirs, named from their codes", () => {
		const { add, part } = setup();
		for (let i = 0; i < 6; i++) add(`US ${i}`, "movie", "completed", { country: "US" });
		for (let i = 0; i < 4; i++) add(`JP ${i}`, "manga", "completed", { country: "jp" });
		add("Stalker", "movie", "completed", { country: "SU", rating: 9 });
		add("La Haine", "movie", "completed", { country: "FR" });
		add("Unknown", "game", "completed");
		expect(rows(part("countries"))).toEqual([["United States", 6], ["Japan", 4], ["France", 1], ["Soviet Union", 1]]);

		// Under half the library with a country: no section.
		for (let i = 0; i < 13; i++) add(`? ${i}`, "game", "completed");
		expect(part("countries")).toBeUndefined();
		expect(countryName("GB")).toBe("United Kingdom");
		expect(countryName("KR")).toBe("South Korea");
		expect(countryName("Narnia")).toBe("Narnia");
	});
});

describe("stats words", () => {
	test("numbers, plurals, lists and stars", () => {
		expect([0, 1, 9, 10, 1204].map(num)).toEqual(["zero", "one", "nine", "10", "1,204"]);
		expect(count(1, "book", "books")).toBe("one book");
		expect(listWords([])).toBe("");
		expect(listWords(["a"])).toBe("a");
		expect(listWords(["a", "b"])).toBe("a and b");
		expect(listWords(["a", "b", "c"])).toBe("a, b and c");
		expect([10, 9, 8, 3, 2].map(starsWords)).toEqual(["five stars", "4½ stars", "four stars", "1½ stars", "one star"]);
	});
});
