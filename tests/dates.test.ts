import { describe, expect, mock, test } from "bun:test";
import { createCore, type Shell } from "../src/core/app";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { renderCompendium } from "../src/core/export/compendium";
import { getDiary, getHome } from "../src/core/home";
import { compendiumDrafts } from "../src/core/import/compendium";
import { listRoughlyWhen, setRoughDate } from "../src/core/roughlyWhen";
import { memoryStore } from "../src/core/secrets";
import { getStats } from "../src/core/stats";
import { insertManualWork } from "../src/core/works";
import {
	compareDates,
	dateParts,
	datePrecision,
	dateProblem,
	formatDate,
	isDate,
	isFuture,
	makeDate,
	monthOf,
	parseDateInput,
	yearOf,
} from "../src/shared/dates";
import type { Kind, Status } from "../src/shared/rpc";

// The work page's history is a UI module; it imports the RPC client, which is swapped out first.
mock.module("../src/ui/rpc", () => ({ api: {}, inApp: false, onMenu: () => () => {} }));
const { historyDiary, phrase } = await import("../src/ui/routes/Work");
const { shortDate } = await import("../src/ui/lib/format");

const TODAY = "2026-11-10";
const value = (text: string) => {
	const r = parseDateInput(text, TODAY);
	return r.ok ? r.value : `error: ${r.error}`;
};

describe("dates: parsing what people type", () => {
	test("a year, a month or a day, written the usual ways", () => {
		expect(value("2019")).toBe("2019");
		expect(value(" 2019 ")).toBe("2019");
		expect(value("19")).toBe("2019");
		expect(value("98")).toBe("1998");
		expect(value("26")).toBe("2026");
		expect(value("2019-03")).toBe("2019-03");
		expect(value("2019-3")).toBe("2019-03");
		expect(value("3/2019")).toBe("2019-03");
		expect(value("03/2019")).toBe("2019-03");
		expect(value("Mar 2019")).toBe("2019-03");
		expect(value("march 2019")).toBe("2019-03");
		expect(value("Sept 2019")).toBe("2019-09");
		expect(value("2019 Mar")).toBe("2019-03");
		expect(value("2019-03-04")).toBe("2019-03-04");
		expect(value("2019/3/4")).toBe("2019-03-04");
		expect(value("4 Mar 2019")).toBe("2019-03-04");
		expect(value("Mar 4, 2019")).toBe("2019-03-04");
		expect(value("4 March 2019")).toBe("2019-03-04");
	});

	test("day/month/year only when the numbers leave no doubt", () => {
		expect(value("13/3/2019")).toBe("2019-03-13");
		expect(value("3/13/2019")).toBe("2019-03-13");
		expect(value("4/4/2019")).toBe("2019-04-04");
		expect(value("4/3/2019")).toMatch(/^error: Day or month first/);
	});

	test("impossible dates, the future and nonsense are refused with a reason", () => {
		expect(value("2019-13")).toBe("error: That date doesn't exist.");
		expect(value("30 Feb 2019")).toBe("error: That date doesn't exist.");
		expect(value("29 Feb 2019")).toBe("error: That date doesn't exist.");
		expect(value("29 Feb 2020")).toBe("2020-02-29");
		expect(value("2019-04-31")).toBe("error: That date doesn't exist.");
		expect(value("2027")).toBe("error: That's in the future.");
		expect(value("Dec 2026")).toBe("error: That's in the future.");
		expect(value("2026-11-11")).toBe("error: That's in the future.");
		expect(value("Nov 2026")).toBe("2026-11");
		expect(value("2026-11-10")).toBe("2026-11-10");
		expect(value("")).toMatch(/^error: Try/);
		expect(value("soon")).toMatch(/^error: Try/);
		expect(value("Mar")).toMatch(/^error: Try/);
		expect(value("2019 2020")).toMatch(/^error: Try/);
	});
});

describe("dates: stored values", () => {
	test("validation: shape and calendar, no clock", () => {
		for (const ok of ["2019", "2019-03", "2019-03-04", "2020-02-29", "2099"]) expect(isDate(ok)).toBe(true);
		for (const bad of ["19", "2019-3", "2019-13", "2019-02-30", "2019-00", "2019-03-4", "2019-03-04T10:00", "", null, 2019]) expect(isDate(bad)).toBe(false);
		expect(dateParts("2019-03")).toEqual({ year: 2019, month: 3, day: null });
		expect(makeDate(2019, 2, 29)).toBeNull();
		expect(makeDate(2019, 3)).toBe("2019-03");
	});

	test("the future: a year or month only once it hasn't begun", () => {
		expect(isFuture("2026", TODAY)).toBe(false);
		expect(isFuture("2026-11", TODAY)).toBe(false);
		expect(isFuture("2026-12", TODAY)).toBe(true);
		expect(isFuture("2027", TODAY)).toBe(true);
		expect(dateProblem("2026-11-11", TODAY)).toBe("That's in the future.");
		expect(dateProblem("2019-02-30", TODAY)).toBe("That date doesn't exist.");
		expect(dateProblem("March", TODAY)).toMatch(/^Dates look like/);
		expect(dateProblem("2019", TODAY)).toBeNull();
	});

	test("ordering: a year before its months, a month before its days (plain string order)", () => {
		const list = ["2019-02", "2019-01-01", "2018-12-31", "2019", "2019-01", "2020"];
		expect([...list].sort(compareDates)).toEqual(["2018-12-31", "2019", "2019-01", "2019-01-01", "2019-02", "2020"]);
		expect([...list].sort(compareDates)).toEqual([...list].sort());
	});

	test("display and parts", () => {
		expect(formatDate("2019")).toBe("2019");
		expect(formatDate("2019-03")).toBe("Mar 2019");
		expect(formatDate("2019-03-04")).toBe("4 Mar 2019");
		expect(formatDate(null)).toBe("");
		expect(datePrecision("2019")).toBe("year");
		expect(datePrecision("2019-03")).toBe("month");
		expect(datePrecision("2019-03-04")).toBe("day");
		expect(yearOf("2019-03-04")).toBe(2019);
		expect(monthOf("2019-03-04")).toBe(3);
		expect(monthOf("2019")).toBeNull();
		// Quick Look's short dates: JavaScript would read "2019" as 1 January.
		const now = new Date(2026, 10, 10);
		expect(shortDate("2019", now)).toBe("2019");
		expect(shortDate("2019-03", now)).toBe("Mar 2019");
		expect(shortDate("2019-03-04", now)).toBe("Mar 4, 2019");
	});
});

// --- the library ---------------------------------------------------------------------------------

// Tue Nov 10 2026, 9:00 local.
function makeClock(start = new Date(2026, 10, 10, 9, 0)) {
	let t = start.getTime();
	return Object.assign(() => new Date(t), { advance: (ms: number) => (t += ms) });
}

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const clock = makeClock();
	const ctx = { db, clock, origin: "app" as const };
	const add = (title: string, kind: Kind, status: Status, extra: Partial<entries.EntryInit> = {}, releaseDate: string | null = null, origin: entries.EventOrigin = "app") => {
		clock.advance(60_000);
		return transaction(db, () => {
			const workId = insertManualWork(db, { title, kind, releaseDate }, clock);
			const entryId = entries.insertEntry({ db, clock, origin }, workId, { status, ...extra });
			return { workId, entryId };
		});
	};
	return { db, clock, ctx, add };
}

describe("dates on entries", () => {
	test("a start or finish date can be a year, a month or a day; impossible and future ones are refused", () => {
		const { ctx, add } = setup();
		const { entryId } = add("Monster", "manga", "completed", {}, null, "import");
		expect(entries.updateEntry(ctx, entryId, { finishedOn: "2019" }).entry.finishedOn).toBe("2019");
		expect(entries.updateEntry(ctx, entryId, { finishedOn: "2019-03", startedOn: "2018" }).entry).toMatchObject({ finishedOn: "2019-03", startedOn: "2018" });
		expect(() => entries.updateEntry(ctx, entryId, { finishedOn: "2019-13" })).toThrow();
		expect(() => entries.updateEntry(ctx, entryId, { finishedOn: "2019-02-30" })).toThrow("That date doesn't exist.");
		expect(() => entries.updateEntry(ctx, entryId, { finishedOn: "2026-12" })).toThrow("That's in the future.");
		expect(() => add("Later", "book", "completed", { finishedOn: "2027" })).toThrow("That's in the future.");
		expect(entries.updateEntry(ctx, entryId, { finishedOn: "2026-11" }).entry.finishedOn).toBe("2026-11");
	});

	test("Home's recently finished: newest first, a month or year after the days inside it, undated last", () => {
		const { db, clock, add } = setup();
		add("Undated", "manga", "completed", {}, null, "import");
		add("Year", "manga", "completed", { finishedOn: "2019" }, null, "import");
		add("Day", "manga", "completed", { finishedOn: "2019-03-04" }, null, "import");
		add("Month", "manga", "completed", { finishedOn: "2019-03" }, null, "import");
		add("Later", "manga", "completed", { finishedOn: "2020" }, null, "import");
		expect(getHome(db, clock).finished.map((c) => c.title)).toEqual(["Later", "Day", "Month", "Year", "Undated"]);
	});
});

describe("stats with dates of mixed precision", () => {
	function seeded() {
		const s = setup();
		const { add } = s;
		add("Day", "book", "completed", { finishedOn: "2019-03-20", rating: 8 }, null, "import");
		add("Month", "book", "completed", { finishedOn: "2019-03", rating: 10 }, null, "import");
		add("Year A", "manga", "completed", { finishedOn: "2019" }, null, "import");
		add("Year B", "game", "completed", { finishedOn: "2019", loved: true }, null, "import");
		add("Other year", "game", "completed", { finishedOn: "2017-06" }, null, "import");
		add("No date", "manga", "completed", {}, null, "import");
		return s;
	}

	test("a year-only finish counts toward its year: the tabs and the lede", () => {
		const { db, clock } = seeded();
		const v = getStats(db, { year: 2019, includeProvisional: false }, clock);
		expect(v.years).toEqual([2026, 2019, 2017]);
		expect(v.lede).toBe("You finished 4 things in 2019: 2 books, 1 manga and 1 game. Month got five stars. You loved one of them.");
		expect(v.undated).toBe(1);
	});

	test("months hold month and day finishes; the year-only ones sit in a last row, Sometime in 2019", () => {
		const { db, clock } = seeded();
		const v = getStats(db, { year: 2019, includeProvisional: false }, clock);
		expect(v.months).toHaveLength(13);
		expect(v.months.slice(0, 12).map((m) => m.label)).toEqual(["December", "November", "October", "September", "August", "July", "June", "May", "April", "March", "February", "January"]);
		// Within March, the finish known only by its month comes first.
		expect(v.months.find((m) => m.month === "2019-03")!.cards.map((c) => c.title)).toEqual(["Month", "Day"]);
		const last = v.months.at(-1)!;
		expect(last).toMatchObject({ month: "2019", label: "Sometime in 2019" });
		expect(last.cards.map((c) => c.title)).toEqual(["Year A", "Year B"]);
	});

	test("no year-only finishes, no extra row", () => {
		const { db, clock } = seeded();
		const v = getStats(db, { year: 2017, includeProvisional: false }, clock);
		expect(v.months).toHaveLength(12);
		expect(v.months.find((m) => m.month === "2017-06")!.cards.map((c) => c.title)).toEqual(["Other year"]);
		expect(v.months.some((m) => m.label.startsWith("Sometime"))).toBe(false);
	});
});

describe("COMPENDIUM export keeps partial dates", () => {
	test("year, month and day dates come back exactly from the hidden comment", () => {
		const { db, add } = setup();
		add("Berserk", "manga", "completed", { finishedOn: "2019", startedOn: "2017-05" }, null, "import");
		add("Monster", "manga", "completed", { finishedOn: "2021-08-14" }, null, "import");
		add("Dune", "book", "in_progress", { startedOn: "2026" }, null, "import");
		const md = renderCompendium(db);
		expect(md).toContain('"started":"2017-05","finished":"2019"');
		const { drafts } = compendiumDrafts(md);
		const dates = Object.fromEntries(drafts.map((d) => [d.title, [d.startedOn, d.finishedOn]]));
		expect(dates).toEqual({ Berserk: ["2017-05", "2019"], Monster: [null, "2021-08-14"], Dune: ["2026", null] });
		expect(drafts.flatMap((d) => d.warnings)).toEqual([]);
	});

	test("a date in the comment that doesn't read is left out on its own, with a warning", () => {
		const md = 'RATINGS\n★★★★★\n- Berserk <!-- c:{"src":"kitsu","id":"m1","started":"2019-13","finished":"2020-02"} -->\n';
		const [d] = compendiumDrafts(md).drafts;
		expect(d).toMatchObject({ title: "Berserk", ref: { source: "kitsu", sourceId: "m1" }, startedOn: null, finishedOn: "2020-02" });
		expect(d!.warnings).toEqual(["A date in the hidden comment couldn't be read, so it was left out."]);
	});
});

describe("roughly when?", () => {
	test("lists completed entries with no finish date, newest release first, unknown years last", () => {
		const { db, add } = setup();
		add("Old", "manga", "completed", {}, "1989", "import");
		add("No year", "manga", "completed", {}, null, "import");
		add("New", "anime", "completed", {}, "2024-04", "import");
		add("Also 2024", "book", "completed", {}, "2024", "import");
		add("Dated", "manga", "completed", { finishedOn: "2020" }, "2018", "import");
		add("Unfinished", "manga", "in_progress", {}, "2020", "import");
		const list = listRoughlyWhen(db);
		expect(list.map((c) => [c.title, c.year])).toEqual([
			["Also 2024", 2024],
			["New", 2024],
			["Old", 1989],
			["No year", null],
		]);
		// The same rule as Stats' undated count.
		expect(getStats(db, { year: null, includeProvisional: false }, makeClock()).undated).toBe(list.length);
	});

	test("setting a date: a year or a month, not before release, not in the future, recorded in the history", () => {
		const { db, ctx, add } = setup();
		const { entryId } = add("Frieren", "anime", "completed", {}, "2023-09", "import");
		expect(() => setRoughDate(ctx, { entryId, finishedOn: "2022" })).toThrow("It came out in 2023, so it was finished then or later.");
		expect(() => setRoughDate(ctx, { entryId, finishedOn: "2027" })).toThrow("That's in the future.");
		expect(() => setRoughDate(ctx, { entryId, finishedOn: "2024-13" })).toThrow();
		expect(setRoughDate(ctx, { entryId, finishedOn: "2024" })).toBe("2024");
		expect(setRoughDate(ctx, { entryId, finishedOn: "2024-03" })).toBe("2024-03");
		expect(entries.getEntryRow(db, entryId)).toMatchObject({ finished_on: "2024-03", status: "completed" });
		const history = entries.listHistory(db, entryId);
		expect(history.filter((e) => e.type === "dates").map((e) => e.to)).toEqual([
			{ started: null, finished: "2024-03" },
			{ started: null, finished: "2024" },
		]);
		expect(listRoughlyWhen(db)).toEqual([]);
		// Clearing puts it back on the list.
		expect(setRoughDate(ctx, { entryId, finishedOn: null })).toBeNull();
		expect(listRoughlyWhen(db).map((c) => c.title)).toEqual(["Frieren"]);
	});

	test("dating a couple of hundred entries adds nothing to Home's Lately or the Diary", () => {
		const { db, clock, ctx, add } = setup();
		const ids = Array.from({ length: 200 }, (_, i) => add(`Imported ${i}`, "manga", "completed", {}, "2010", "import").entryId);
		const real = add("Read today", "manga", "in_progress", {}, null);
		const before = getDiary(db, { before: null, group: null }, clock, Infinity);
		expect(before.days.flatMap((d) => d.lines.map((l) => l.title))).toEqual(["Read today"]);

		for (const [i, entryId] of ids.entries()) {
			clock.advance(1000);
			setRoughDate(ctx, { entryId, finishedOn: i % 3 ? "2019" : "2019-06" });
		}
		expect(getDiary(db, { before: null, group: null }, clock, Infinity)).toEqual(before);
		expect(getHome(db, clock).lately.flatMap((d) => d.cards.map((c) => c.title))).toEqual(["Read today"]);
		// A real change on a dated entry still shows, without the date in its words.
		entries.updateEntry(ctx, ids[0]!, { loved: true, finishedOn: "2018" });
		expect(getHome(db, clock).lately[0]!.cards.map((c) => [c.title, c.text])).toEqual([["Imported 0", "Loved"], ["Read today", "Started"]]);
		expect(entries.getEntryRow(db, real.entryId)!.finished_on).toBeNull();
	});

	test("over RPC: the list and setting a date, errors as sentences", async () => {
		const { db, add } = setup();
		const shell: Shell = { pickFolder: async () => null, pickImageFile: async () => null, pickImportFile: async () => null, reveal: () => {}, openExternal: () => {} };
		const core = createCore({ db, secrets: memoryStore(), shell, clock: makeClock(), app: { name: "C", version: "0", channel: "test", dataDir: "/data", dbPath: ":memory:", snapshot: null } });
		const { entryId } = add("Hades", "game", "completed", {}, "2020", "import");
		expect((await core.listRoughlyWhen({})).items.map((c) => c.entryId)).toEqual([entryId]);
		expect(await core.setRoughDate({ entryId, finishedOn: "2019" })).toEqual({ ok: false, error: "It came out in 2020, so it was finished then or later." });
		expect(await core.setRoughDate({ entryId, finishedOn: "2021-02" })).toEqual({ ok: true, finishedOn: "2021-02" });
		expect((await core.listRoughlyWhen({})).items).toEqual([]);
	});
});

describe("the work page's history says what a date change did", () => {
	const at = (h: number) => new Date(2026, 10, 10, h).toISOString();
	const ev = (id: string, type: string, from: unknown, to: unknown, when: string) => ({ id, type, from, to, at: when, origin: "app" });

	test("finish and start dates in the page's own format; clearing says so", () => {
		expect(phrase(ev("1", "dates", { started: null, finished: null }, { started: null, finished: "2019" }, at(9)), "manga", "chapter")).toBe("Finish date: 2019");
		expect(phrase(ev("2", "dates", { started: null, finished: "2019" }, { started: "2018-03-04", finished: "2019-06" }, at(9)), "manga", "chapter")).toBe(
			"Start date: 4 Mar 2018 · Finish date: Jun 2019",
		);
		expect(phrase(ev("3", "dates", { started: "2018", finished: "2019" }, { started: "2018", finished: null }, at(9)), "manga", "chapter")).toBe("Cleared the finish date");
	});

	test("the date that finishing sets by itself isn't repeated next to Finished", () => {
		const events = [
			ev("2", "dates", { started: null, finished: null }, { started: null, finished: "2026-11-10" }, at(10)),
			ev("1", "status", "in_progress", "completed", at(10)),
		];
		expect(historyDiary(events, "manga", "chapter", new Date(2026, 10, 10, 18))[0]!.text).toBe("Finished");
	});
});
