import { describe, expect, test } from "bun:test";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { saveCustomKinds } from "../src/core/customKinds";
import { getSetting, setSetting } from "../src/core/settings";
import { getStats, listWords } from "../src/core/stats";
import { countryName } from "../src/core/statsPortrait";
import { count, countsAlike, num, numsAlike, share, starsBetween, starsWords, times } from "../src/core/statsWords";
import { insertManualWork } from "../src/core/works";
import type { Creator, Kind, StatsSection, StatsSectionId, Status } from "../src/shared/rpc";

// Nov 6 2026, 9:00 local, so "this year" is 2026 and the latest month is November.
const clock = () => new Date(2026, 10, 6, 9, 0);

interface Extra extends Partial<entries.EntryInit> {
	genres?: string[];
	creators?: Creator[];
	released?: string;
	country?: string;
	added?: Date;
}

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const add = (title: string, kind: Kind, status: Status, extra: Extra = {}, origin: entries.EventOrigin = "app") =>
		transaction(db, () => {
			const { genres, creators, released, country, added, ...init } = extra;
			const workId = insertManualWork(db, { title, kind, genres, creators, releaseDate: released }, clock);
			if (country) db.query("UPDATE works SET country = ? WHERE id = ?").run(country, workId);
			const entryId = entries.insertEntry({ db, clock: added ? () => added : clock, origin }, workId, { status, ...init });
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
	const frieren = add("Frieren", "anime", "in_progress", { startedOn: "2026-10-01", rating: 4, provisional: true, loved: true });
	add("Vinland Saga", "manga", "dropped");
	add("Dune", "book", "backlog");
	// One in-app progress step this year.
	entries.bumpProgress({ db: s.db, clock, origin: "app" }, frieren.entryId, 1);
	return s;
}

const titles = (s: StatsSection | undefined, row = 0) => s!.rows[row]!.cards.map((c) => c.title);

describe("stats, part 2: by year", () => {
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
		expect(v.lede).toBe("You finished one manga in 2025. Berserk got five stars.");
	});

	test("the lede reads like a sentence, small numbers in words", () => {
		const { stats } = seeded();
		expect(stats({ year: 2026 }).lede).toBe(
			"You finished five things in 2026: three books and two games. Red Rising got five stars. You loved two of them. " +
				"You also started one thing you haven't finished yet. Along the way you logged one step of progress.",
		);
		// The page shows the first sentence on its own.
		expect(stats({ year: 2026 }).yearSay).toBe("You finished five things in 2026: three books and two games.");
		expect(stats({ year: 2025 }).yearSay).toBe("You finished one manga in 2025.");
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
		expect(v.lede).toBe("");
		expect(v.undatedLine).toBe("None of the three finished things has a date yet, so there's nothing to show by year.");
		// The portrait doesn't need dates.
		expect(v.sections[0]!.statement).toBe("Three things, all movies.");
	});

	test("rereads still count the first finish", () => {
		const { db, add, stats } = setup();
		const { entryId } = add("Mob Psycho 100", "anime", "completed", { finishedOn: "2026-04-12", rating: 9 });
		entries.startReread({ db, clock, origin: "app" }, entryId);
		expect(stats({ year: 2026 }).months.find((m) => m.month === "2026-04")!.cards.map((c) => c.title)).toEqual(["Mob Psycho 100"]);
	});
});

describe("stats, part 1: the portrait", () => {
	test("the counts beside the sentences: the backlog, where things stand, and every year's finishes", () => {
		const v = seeded().stats();
		expect(v.standing).toEqual([{ key: "completed", n: 7 }, { key: "in_progress", n: 1 }, { key: "dropped", n: 1 }]);
		const of = (id: StatsSectionId) => v.sections.find((s) => s.id === id)!;
		expect(of("library").figure).toEqual({ value: "9", label: "things" });
		expect(of("library").list.map((x) => [x.label, x.n])).toEqual([["Manga", 3], ["Books", 3], ["Games", 2], ["Anime", 1]]);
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
		expect(old.part("decades")!.list.map((x) => [x.label, x.n])).toEqual([["2020s", 2], ["2010s", 2], ["2000s", 2], ["1990s", 2], ["1980s", 2], ["Earlier", 6]]);
		// A gap between two years is a year of its own, with nothing in it.
		const gap = setup();
		gap.add("A", "book", "completed", { finishedOn: "2020-05-01" });
		gap.add("B", "book", "completed", { finishedOn: "2023" });
		expect(gap.stats().yearCounts.map((y) => y.n)).toEqual([1, 0, 0, 1]);
		expect(gap.stats().yearCounts[1]).toEqual({ year: 2021, n: 0, kinds: [], genres: [], average: null, fives: 0 });
		expect(setup().stats().yearCounts).toEqual([]);
	});

	test("an empty library says nothing", () => {
		const v = setup().stats();
		expect(v.empty).toBe(true);
		expect(v.sections).toEqual([]);
		expect(v.hero).toEqual([]);
		expect(v.year).toBeNull();
		expect(v.undatedLine).toBeNull();
	});

	test("the seeded library, section by section", () => {
		const { stats } = seeded();
		const v = stats();
		expect(v.empty).toBe(false);
		expect(v.provisional).toBe(1);
		// Too few works with genres, creators, years or countries for those sections.
		expect(v.sections.map((s) => s.id)).toEqual(["library", "top", "loved", "ratings", "backlog", "endings"]);
		const said = Object.fromEntries(v.sections.map((s) => [s.id, [s.statement, s.detail]]));
		expect(said.library).toEqual([
			// Dune is only waiting in the backlog, so it's counted there and nowhere else.
			"Nine things, mostly manga and books.",
			"Three manga, three books, two games and one anime. Of those, seven are finished, one in progress and one dropped.",
		]);
		expect(said.top).toEqual(["You've given five stars to two things: Red Rising and Berserk.", ""]);
		expect(said.loved).toEqual([
			"You've loved three things: Red Rising, Hades and Frieren.",
			"Only one, Red Rising, also has five stars. The lowest rated is Hades, at 3½ stars.",
		]);
		expect(said.ratings).toEqual([
			"Most of your ratings land between 4 and 5 stars.",
			"You've rated six things, and the average is 4.3 stars. The lowest is 3½ stars, given once.",
		]);
		expect(said.backlog).toEqual(["One thing is waiting in the backlog: Dune.", ""]);
		expect(said.endings).toEqual(["You've dropped one thing and finished seven.", ""]);

		// The evidence: one row of favourites (the five stars, filled with four stars and up), the loved, the dropped.
		const top = v.sections.find((s) => s.id === "top")!;
		expect(top.rows.map((r) => [r.label, r.sub])).toEqual([[null, null]]);
		expect(titles(top)).toEqual(["Red Rising", "Berserk", "Golden Son", "Celeste", "Morning Star"]);
		expect(titles(v.sections.find((s) => s.id === "loved"))).toEqual(["Red Rising", "Hades", "Frieren"]);
		expect(v.sections.find((s) => s.id === "endings")!.rows.map((r) => [r.label, r.cards.map((c) => c.title)])).toEqual([["Dropped", ["Vinland Saga"]]]);
		// Fewer than ten ratings: no bars.
		expect(v.sections.find((s) => s.id === "ratings")!.spread).toBeNull();
	});

	test("provisional ratings count only when asked", () => {
		const { part } = seeded();
		expect(part("loved", { prov: true })!.detail).toBe("Only one, Red Rising, also has five stars. The lowest rated is Frieren, at two stars.");
		expect(part("ratings", { prov: true })!.detail).toStartWith("You've rated seven things, and the average is 4.0 stars.");
	});

	test("the opening at one, two and three things, and with a custom kind", () => {
		const one = setup();
		one.add("Dune", "book", "in_progress");
		expect(one.part("library")).toMatchObject({ statement: "One thing so far: Dune.", detail: "It's in progress." });

		const two = setup();
		two.add("Abbey Road", "album", "completed");
		two.add("Blue", "album", "completed");
		expect(two.part("library")).toMatchObject({ statement: "Two things, both albums.", detail: "Both are finished." });

		const three = setup();
		three.add("A", "book", "completed");
		three.add("B", "book", "in_progress");
		three.add("C", "game", "dropped");
		// Something that's only waiting isn't part of the count.
		three.add("D", "game", "backlog");
		expect(three.part("library")).toMatchObject({
			statement: "Three things: two books and one game.",
			detail: "Of those, one is finished, one in progress and one dropped.",
		});

		const pods = setup();
		expect(saveCustomKinds(pods.db, [{ id: "podcast", name: "Podcast", plural: "Podcasts", unit: "episode", verb: "Listened to", coverShape: "square" }])).toEqual({ ok: true });
		for (const t of ["Serial", "Radiolab", "99% Invisible"]) pods.add(t, "podcast", "completed");
		expect(pods.part("library")).toMatchObject({ statement: "Three things, all podcasts.", detail: "All of them are finished." });
	});

	test("a library that's all backlog has only the backlog to describe", () => {
		const { add, stats, part } = setup();
		for (const t of ["Serial", "Radiolab", "99% Invisible"]) add(t, "album", "backlog", { rating: 10, loved: true, genres: ["Rock"] });
		expect(stats().empty).toBe(false);
		expect(stats().sections.map((s) => s.id)).toEqual(["backlog"]);
		expect(part("backlog")!.statement).toBe("Three things are waiting in the backlog: 99% Invisible, Radiolab and Serial.");
	});

	test("a thin library leaves out what it can't support", () => {
		const { add, stats, part } = setup();
		add("A", "book", "completed", { rating: 8, genres: ["Fantasy"], released: "2001" });
		add("B", "game", "completed", { rating: 6 });
		add("C", "movie", "backlog");
		expect(stats().sections.map((s) => s.id)).toEqual(["library", "top", "backlog"]);
		expect(part("top")!.statement).toBe("Nothing has five stars yet; the highest rating is four stars, for A.");
		add("D", "game", "completed", { rating: 10 });
		expect(part("top")!.statement).toBe("D is the only thing with five stars.");
		expect(part("top")!.rows.map((r) => [r.label, r.cards.map((c) => c.title)])).toEqual([[null, ["D", "A"]]]);
	});

	test("a total and its breakdown share a number style", () => {
		const { add, stats } = setup();
		for (let i = 0; i < 6; i++) add(`M${i}`, "movie", "completed", { finishedOn: "2026-02-01" });
		for (let i = 0; i < 6; i++) add(`G${i}`, "game", "completed", { finishedOn: "2026-03-01" });
		expect(stats().lede).toStartWith("You finished 12 things in 2026: 6 movies and 6 games.");
		expect(stats().sections[0]!.statement).toBe("12 things: 6 movies and 6 games.");
	});

	test("what you rate highest: the five stars, kinds compared, one row of favourites", () => {
		const { add, part } = setup();
		for (const [t, r] of [["G1", 10], ["G2", 10], ["G3", 10], ["G4", 8], ["G5", 8]] as const) add(t, "game", "completed", { rating: r });
		for (const [t, r] of [["M1", 10], ["M2", 7], ["M3", 7], ["M4", 6], ["M5", 6]] as const) add(t, "movie", "completed", { rating: r });
		const top = part("top")!;
		expect(top.statement).toBe("You've given five stars to four things, most of them games.");
		expect(top.detail).toBe("Games average 4.6 stars, movies 3.6.");
		// Every five-star first, whatever its kind, then four stars and up.
		expect(top.rows.map((r) => [r.label, r.sub, r.cards.map((c) => c.title)])).toEqual([[null, null, ["G1", "G2", "G3", "M1", "G4", "G5"]]]);

		const none = setup();
		for (const [t, r] of [["A", 9], ["B", 9], ["C", 6]] as const) none.add(t, "book", "completed", { rating: r });
		expect(none.part("top")!.statement).toBe("Nothing has five stars yet; the highest rating is 4½ stars, given twice.");
		// Below five stars the row is still everything at the highest rating.
		expect(none.part("top")!.rows.map((r) => [r.label, r.cards.map((c) => c.title)])).toEqual([[null, ["A", "B"]]]);
	});

	test("how you rate: generous or harsh, where most land, your tier's own words, and the bars", () => {
		const gen = setup();
		const ratings = [8, 8, 8, 8, 8, 9, 9, 9, 7, 7, 4];
		ratings.forEach((r, i) => gen.add(`T${i}`, "movie", "completed", { rating: r }));
		const s = gen.part("ratings")!;
		expect(s.statement).toBe("You rate generously: most of your ratings land between 4 and 4½ stars.");
		expect(s.detail).toBe(
			"You've rated 11 things, and the average is 3.9 stars. The most common rating is four stars (five times), the tier you call “excellent at what it's trying to be”. The lowest is two stars, given once.",
		);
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
		// Your own tier labels.
		setSetting(gen.db, "tiers", getSetting(gen.db, "tiers").map((t) => (t.rating === 8 ? { ...t, label: "Very good" } : t)));
		expect(gen.part("ratings")!.detail).toContain("the tier you call “Very good”.");

		const harsh = setup();
		[2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 6].forEach((r, i) => harsh.add(`T${i}`, "game", "completed", { rating: r }));
		expect(harsh.part("ratings")!.statement).toBe("You rate harshly: most of your ratings land between 1 and 1½ stars.");
	});

	test("who you return to: works you've spent time on, publishers aside, pairs as one, the steady ones", () => {
		const { add, part } = setup();
		const brown = { name: "Pierce Brown", role: "author" };
		const tor = { name: "Tor", role: "Publisher" }; // roles vary in case
		add("Red Rising", "book", "completed", { rating: 10, creators: [brown, tor] });
		add("Golden Son", "book", "completed", { rating: 8, creators: [brown, tor] });
		add("Morning Star", "book", "completed", { rating: 8, creators: [brown, tor] });
		add("Iron Gold", "book", "in_progress", { creators: [{ name: "pierce brown ", role: "Author" }] });
		add("Dark Age", "book", "backlog", { creators: [brown] }); // waiting: not a return, but noted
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
		expect(s.statement).toBe("You come back to Pierce Brown most often: four books.");
		expect(s.detail).toBe(
			"Kentaro Miura (three manga) and Anthony Russo and Joe Russo (three movies) come next. Everything you've rated by Kentaro Miura has five stars.",
		);
		expect(s.rows.map((r) => [r.label, r.sub])).toEqual([
			["Pierce Brown", "4 books · 4.3 average · 1 waiting"],
			["Kentaro Miura", "3 manga · 5.0 average"],
			["Anthony Russo and Joe Russo", "3 movies · 4.0 average"],
		]);
		expect(titles(s)).toEqual(["Red Rising", "Golden Son", "Morning Star", "Iron Gold"]);
		expect(JSON.stringify(s)).not.toContain("Tor");
		expect(JSON.stringify(s)).not.toContain("Scorsese");
	});

	test("creators: ties at the top, and the steady ones below five stars", () => {
		const { add, part } = setup();
		const by = (name: string) => [{ name, role: "director" }];
		for (const [t, r] of [["A", 10], ["B", 9], ["C", 9]] as const) add(t, "movie", "completed", { rating: r, creators: by("Villeneuve") });
		for (const [t, r] of [["D", 10], ["E", 9], ["F", 10]] as const) add(t, "movie", "completed", { rating: r, creators: by("Miyazaki") });
		for (const [t, r] of [["G", 6], ["H", 8]] as const) add(t, "movie", "completed", { rating: r, creators: by("Gunn") });
		const s = part("creators")!;
		expect(s.statement).toBe("You come back most often to Miyazaki and Villeneuve, three movies each.");
		expect(s.detail).toBe("Nothing by Miyazaki or Villeneuve is rated under 4½ stars.");
	});

	test("genres: most of against rated highest; one five-star outlier doesn't win", () => {
		const { add, part } = setup();
		const r = [8, 8, 7, 7, 6, 6, 8, 7];
		r.forEach((x, i) => add(`Adv ${i}`, "game", "completed", { rating: x, genres: ["Adventure"] }));
		[9, 9, 10, 9, 9].forEach((x, i) => add(`RPG ${i}`, "game", "completed", { rating: x, genres: ["role-playing", "adventure"] }));
		[5, 5, 6, 4, 5].forEach((x, i) => add(`Com ${i}`, "movie", "completed", { rating: x, genres: ["Comedy"] }));
		add("Outlier", "movie", "completed", { rating: 10, genres: ["Opera"] });
		const s = part("genres")!;
		// Adventure: 13 works (genres group case-insensitively, the common spelling wins).
		expect(s.statement).toBe("Adventure is what you have most of; role-playing is what you rate highest.");
		expect(s.detail).toBe("Adventure covers 13 things, role-playing 5 and Comedy 5. Role-playing averages 4.6 stars across five ratings; Comedy is lowest, at 2.5 across five.");
		expect(s.rows.map((x) => [x.label, x.sub])).toEqual([
			["role-playing", "4.6 average · 5 rated"],
			["Adventure", "13 in the library · 4.0 average"],
		]);
		// The second row prefers examples not shown higher up the page (the top row has Adv 0 and Adv 1).
		expect(titles(s, 1).slice(0, 3)).toEqual(["Adv 6", "Adv 2", "Adv 3"]);
		// (It's still one of the genres you have: the list counts it.)
		expect(JSON.stringify({ ...s, list: [] })).not.toContain("Opera");
		expect(s.list.map((x) => [x.label, x.n]).slice(0, 2)).toEqual([["Adventure", 13], ["Role-playing", 5]]);
	});

	test("decades: where most of it is from, the oldest, and a decade that rates higher", () => {
		const { add, part } = setup();
		["2012", "2014", "2015", "2016", "2018", "2019"].forEach((y, i) => add(`New ${i}`, "movie", "completed", { released: y, rating: 7 }));
		["1994", "1995", "1997", "1998", "1999"].forEach((y, i) => add(`Old ${i}`, "movie", "completed", { released: y, rating: 10 }));
		add("Older", "movie", "completed", { released: "1968" });
		// Not something you've seen yet, so its decade isn't yours.
		add("Waiting", "movie", "backlog", { released: "1931" });
		const s = part("decades")!;
		expect(s.statement).toBe("More of it is from the 2010s than any other decade.");
		expect(s.detail).toBe("Six from the 2010s, five from the 1990s and one from the 1960s. The oldest is Older, from 1968. Things from the 1990s rate highest, 5.0 stars on average.");
		expect(s.rows[0]!.caption).toBe("year");
		expect(titles(s).slice(0, 2)).toEqual(["Older", "Old 0"]);
	});

	test("countries: only when enough works know theirs; names read in sentences", () => {
		const { add, part } = setup();
		for (let i = 0; i < 6; i++) add(`US ${i}`, "movie", "completed", { country: "US" });
		for (let i = 0; i < 4; i++) add(`JP ${i}`, "manga", "completed", { country: "jp" });
		add("Stalker", "movie", "completed", { country: "SU", rating: 9 });
		add("La Haine", "movie", "completed", { country: "FR" });
		add("Unknown", "game", "completed");
		const s = part("countries")!;
		expect(s.statement).toBe("Most of it comes from the United States and Japan.");
		expect(s.detail).toBe("Six from the United States, four from Japan, one from France and one from the Soviet Union. One has no country.");
		// Further afield: a short row per country beyond the leading ones.
		expect(s.rows.map((r) => [r.label, r.cards.map((c) => c.title)])).toEqual([
			["France", ["La Haine"]],
			["Soviet Union", ["Stalker"]],
		]);

		// Under half the library with a country: no section.
		for (let i = 0; i < 13; i++) add(`? ${i}`, "game", "completed");
		expect(part("countries")).toBeUndefined();
		expect(countryName("GB")).toBe("the United Kingdom");
		expect(countryName("KR")).toBe("South Korea");
		expect(countryName("Narnia")).toBe("Narnia");
	});

	test("the backlog: its size and kinds, what's by creators you rate highly, what's waited longest", () => {
		const { add, part } = setup();
		const nolan = [{ name: "Christopher Nolan", role: "director" }];
		add("Tenet", "movie", "completed", { rating: 9, creators: nolan });
		add("Inception", "movie", "completed", { rating: 8, creators: nolan });
		add("Blood Meridian", "book", "backlog", { added: new Date(2024, 2, 15) });
		add("Interstellar", "movie", "backlog", { creators: nolan, added: new Date(2026, 9, 1) });
		add("Heat", "movie", "backlog", { added: new Date(2026, 8, 1) });
		add("Elden Ring", "game", "backlog", { added: new Date(2025, 0, 9) });
		const s = part("backlog")!;
		expect(s.statement).toBe("Four things are waiting in the backlog, half of them movies.");
		expect(s.detail).toBe("Two movies, one book and one game. One is by creators you already rate highly: Christopher Nolan. Blood Meridian has waited longest, since March 2024.");
		expect(titles(s)).toEqual(["Interstellar", "Blood Meridian", "Elden Ring", "Heat"]);
	});

	test("endings: more than once, dropped, or none dropped at all", () => {
		const { add, part } = setup();
		add("Hades", "game", "completed", { rating: 10, timesCompleted: 4 });
		add("Frieren", "anime", "completed", { rating: 9, timesCompleted: 2 });
		add("Boruto", "anime", "dropped");
		const s = part("endings")!;
		expect(s.statement).toBe("You've finished two things more than once.");
		expect(s.detail).toBe("Hades the most, four times. One thing has been dropped.");
		expect(s.rows.map((r) => [r.label, r.caption, r.cards.map((c) => c.title)])).toEqual([
			["More than once", "times", ["Hades", "Frieren"]],
			["Dropped", "kindYear", ["Boruto"]],
		]);

		const steady = setup();
		for (let i = 0; i < 20; i++) steady.add(`Done ${i}`, "book", "completed");
		expect(steady.part("endings")!.statement).toBe("You've finished 20 things and dropped none.");
	});

	test("the hero: favourites with covers first", () => {
		const { stats } = seeded();
		expect(stats().hero.map((c) => c.title).slice(0, 2)).toEqual(["Red Rising", "Berserk"]);
	});
});

describe("stats words", () => {
	test("numbers, plurals and lists", () => {
		expect([0, 1, 9, 10, 1204].map(num)).toEqual(["zero", "one", "nine", "10", "1,204"]);
		expect(count(1, "book", "books")).toBe("one book");
		expect(numsAlike([2, 129])).toEqual(["2", "129"]);
		expect(numsAlike([2, 7])).toEqual(["two", "seven"]);
		expect(countsAlike([{ n: 96, one: "movie", many: "movies" }, { n: 1, one: "web novel", many: "web novels" }])).toEqual(["96 movies", "1 web novel"]);
		expect(times(1)).toBe("once");
		expect(times(2)).toBe("twice");
		expect(times(42)).toBe("42 times");
		expect(listWords([])).toBe("");
		expect(listWords(["a"])).toBe("a");
		expect(listWords(["a", "b"])).toBe("a and b");
		expect(listWords(["a", "b", "c"])).toBe("a, b and c");
		expect(listWords(["a", "b"], "or")).toBe("a or b");
	});

	test("stars and shares", () => {
		expect([10, 9, 8, 3, 2].map(starsWords)).toEqual(["five stars", "4½ stars", "four stars", "1½ stars", "one star"]);
		expect(starsBetween(7, 9)).toBe("between 3½ and 4½ stars");
		expect([[2, 2], [9, 10], [7, 10], [9, 16], [5, 10], [43, 90], [4, 10], [3, 10], [2, 10]].map(([a, b]) => share(a!, b!))).toEqual([
			"both",
			"almost all",
			"most",
			"more than half",
			"half",
			"nearly half",
			"over a third",
			"about a third",
			null,
		]);
	});
});
