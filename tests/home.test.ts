import { describe, expect, test } from "bun:test";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { dayLabel, getDiary, getHome } from "../src/core/home";
import { insertManualWork } from "../src/core/works";
import { layoutRows, neighbour } from "../src/ui/lib/keys";
import type { DiaryDay, DiaryPage, Kind, Status } from "../src/shared/rpc";

// A clock we can move, starting Thu Nov 5 2026, 9:00 local.
function makeClock(start = new Date(2026, 10, 5, 9, 0)) {
	let t = start.getTime();
	const clock = () => new Date(t);
	return Object.assign(clock, { advance: (ms: number) => (t += ms) });
}
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const clock = makeClock();
	const ctx = { db, clock, origin: "app" as const };
	const add = (title: string, kind: Kind, status: Status, extra: Partial<entries.EntryInit> = {}, work: object = {}) => {
		clock.advance(60_000);
		return transaction(db, () => {
			const workId = insertManualWork(db, { title, kind, ...work }, clock);
			const entryId = entries.insertEntry(ctx, workId, { status, ...extra });
			return { workId, entryId };
		});
	};
	const update = (entryId: string, patch: Parameters<typeof entries.updateEntry>[2]) => {
		clock.advance(60_000);
		return entries.updateEntry(ctx, entryId, patch);
	};
	const bump = (entryId: string) => {
		clock.advance(60_000);
		return entries.bumpProgress(ctx, entryId, 1);
	};
	return { db, clock, ctx, add, update, bump };
}

describe("home", () => {
	test("a new library is empty everywhere", () => {
		const { db, clock } = setup();
		expect(getHome(db, clock)).toEqual({ continue: [], waiting: [], lately: [], finished: [], upNext: [] });
	});

	test("shelves: continue by last update, waiting, finished by date, up next oldest first", () => {
		const { db, clock, add, update } = setup();
		const berserk = add("Berserk", "manga", "in_progress");
		const frieren = add("Frieren", "anime", "in_progress");
		add("Sakamoto Days", "manga", "caught_up");
		add("Hunter x Hunter", "manga", "hiatus");
		const dune = add("Dune", "book", "completed", { finishedOn: "2026-10-01" });
		const blame = add("BLAME!", "manga", "completed", { finishedOn: "2026-11-01" });
		add("Added today", "movie", "completed");
		const first = add("Iron Gold", "book", "backlog");
		const second = add("Elden Ring", "game", "backlog");
		update(berserk.entryId, { note: "RIP Miura" }); // touched last, so first on the shelf

		const home = getHome(db, clock);
		expect(home.continue.map((c) => c.workId)).toEqual([berserk.workId, frieren.workId]);
		expect(home.waiting.map((c) => c.title)).toEqual(["Sakamoto Days", "Hunter x Hunter"]);
		// Added in the app as completed, so it's dated today and comes first.
		expect(home.finished.map((c) => c.title)).toEqual(["Added today", "BLAME!", "Dune"]);
		expect(home.finished[1]!.workId).toBe(blame.workId);
		expect(home.finished[2]!.workId).toBe(dune.workId);
		expect(home.upNext.map((c) => c.workId)).toEqual([first.workId, second.workId]);
	});

	test("lately: one line per work per day, events merged in order, verbs by kind", () => {
		const { db, clock, add, update, bump } = setup();
		const blame = add("BLAME!", "manga", "in_progress", { progress: { value: 40 } });
		const matrix = add("The Matrix", "movie", "backlog");
		clock.advance(DAY); // Fri Nov 6
		bump(blame.entryId);
		bump(blame.entryId); // Ch. 42
		update(blame.entryId, { loved: true });
		update(blame.entryId, { rating: 9 }); // unfinished, so provisional
		update(matrix.entryId, { status: "completed" });

		const home = getHome(db, clock);
		expect(home.lately.map((d) => d.label)).toEqual(["Today", "Yesterday"]);
		const [today, yesterday] = home.lately;
		expect(today!.lines.map((l) => [l.title, l.text])).toEqual([
			["The Matrix", "Watched"],
			["BLAME!", "Read Ch. 42 · Loved · Rated ~★★★★½"],
		]);
		expect(yesterday!.lines.map((l) => [l.title, l.text])).toEqual([
			["The Matrix", "Added to Backlog"],
			["BLAME!", "Started"],
		]);
		expect(today!.lines[1]!.workId).toBe(blame.workId);
	});

	test("lately: rereads, finishing and imported rows", () => {
		const { db, clock, add, update } = setup();
		const dune = add("Dune", "book", "completed", { rating: 10 });
		const show = add("Severance", "show", "completed");
		const imported = insertManualWork(db, { title: "Imported", kind: "manga" }, clock);
		entries.insertEntry({ db, clock, origin: "import" }, imported, { status: "completed" });
		clock.advance(DAY);
		entries.startReread({ db, clock, origin: "app" }, show.entryId);
		update(dune.entryId, { why: "It changed how I read." });

		const lines = getHome(db, clock).lately.flatMap((d) => d.lines.map((l) => `${l.title}: ${l.text}`));
		expect(lines).toEqual(["Dune: Wrote what it changed", "Severance: Started a rewatch", "Severance: Finished", "Dune: Finished"]);
	});

	test("lately stops at 8 lines", () => {
		const { db, clock, add } = setup();
		for (let i = 0; i < 12; i++) add(`Work ${i}`, "manga", "backlog");
		const lines = getHome(db, clock).lately.flatMap((d) => d.lines);
		expect(lines).toHaveLength(8);
		expect(lines[0]!.title).toBe("Work 11");
	});

	test("the diary pages through whole days: none split, no line lost or repeated", () => {
		const { db, clock, add, update } = setup();
		const works = [0, 1, 2, 3, 4, 5].map((i) => add(`Work ${i}`, i % 2 ? "book" : "manga", "backlog"));
		let owned = false;
		for (let d = 0; d < 20; d++) {
			clock.advance(DAY);
			if (d % 7 === 3) continue; // a quiet day
			if (d % 7 === 5) {
				owned = !owned;
				update(works[0]!.entryId, { owned }); // a change the diary has no words for
				continue;
			}
			for (let i = 0; i <= d % 4; i++) update(works[(d + i) % 6]!.entryId, { note: `day ${d}, ${i}` });
		}
		const lineCount = (days: DiaryDay[]) => days.reduce((n, d) => n + d.lines.length, 0);

		// Everything at once, for reference: the first day plus 14 active ones; quiet and wordless days are skipped.
		const all = getDiary(db, { before: null, group: null }, clock, Infinity);
		expect(all.next).toBeNull();
		expect(all.days).toHaveLength(15);
		expect(all.days.at(-1)!.lines.map((l) => l.text)).toEqual(Array(6).fill("Added to Backlog"));

		// Small pages: whole days, at least 3 lines each (but the last), and together exactly the whole diary.
		const pages: DiaryPage[] = [];
		let before: string | null = null;
		do {
			const page: DiaryPage = getDiary(db, { before, group: null }, clock, 3);
			pages.push(page);
			before = page.next;
		} while (before);
		expect(pages.length).toBeGreaterThan(3);
		expect(pages.flatMap((p) => p.days)).toEqual(all.days);
		const shown = pages.flatMap((p) => p.days.map((d) => d.day));
		expect(new Set(shown).size).toBe(shown.length);
		for (const p of pages.slice(0, -1)) {
			expect(lineCount(p.days)).toBeGreaterThanOrEqual(3);
			expect(p.next).toBe(p.days.at(-1)!.day);
		}
		expect(lineCount(pages.flatMap((p) => p.days))).toBe(lineCount(all.days));

		// Home's Lately is the diary's first 8 lines.
		expect(getHome(db, clock).lately.flatMap((d) => d.lines)).toEqual(all.days.flatMap((d) => d.lines).slice(0, 8));

		// One medium group: the same days and lines, only that group's, still paged by whole days.
		const books = all.days.map((d) => ({ ...d, lines: d.lines.filter((l) => l.kind === "book") })).filter((d) => d.lines.length);
		expect(getDiary(db, { before: null, group: "books" }, clock, Infinity).days).toEqual(books);
		const bookPages: DiaryDay[] = [];
		for (let b: string | null = null, first = true; first || b; first = false) {
			const page: DiaryPage = getDiary(db, { before: b, group: "books" }, clock, 2);
			bookPages.push(...page.days);
			b = page.next;
		}
		expect(bookPages).toEqual(books);
		expect(getDiary(db, { before: null, group: "nope" }, clock).days).toEqual([]);
	});

	test("the diary splits days at local midnight, and a page boundary never cuts one", () => {
		const { db, clock, add, update } = setup();
		const w = add("Dune", "book", "in_progress");
		clock.advance(14 * HOUR + 57 * 60_000); // add() ran at 9:01; update() steps a minute first, so this lands at 23:59 local
		update(w.entryId, { note: "late" });
		clock.advance(60_000);
		update(w.entryId, { loved: true }); // 00:01 the next day
		const first = getDiary(db, { before: null, group: null }, clock, 1);
		expect(first.days.map((d) => [d.label, d.lines.map((l) => l.text)])).toEqual([["Today", ["Loved"]]]);
		const second = getDiary(db, { before: first.next, group: null }, clock, 1);
		expect(second.days.map((d) => [d.label, d.lines.map((l) => l.text)])).toEqual([["Yesterday", ["Started · Added a note"]]]);
		expect(second.next).toBeNull();
	});

	test("day labels", () => {
		expect(dayLabel("2026-11-06", "2026-11-06")).toBe("Today");
		expect(dayLabel("2026-11-05", "2026-11-06")).toBe("Yesterday");
		expect(dayLabel("2026-11-03", "2026-11-06")).toBe("Tuesday");
		expect(dayLabel("2026-10-27", "2026-11-06")).toBe("Tue 27 Oct");
		expect(dayLabel("2025-11-04", "2026-11-06")).toBe("Tue 4 Nov 2025");
	});
});

// The Library's arrow keys: rows are read from where cards sit on screen.
describe("grid selection", () => {
	// A 150 px card grid: `cols` per row, sections stacked below each other.
	const card = (key: string, col: number, top: number) => ({ key, r: { left: 28 + col * 172, width: 150, top, bottom: top + 280 } });
	const section = (prefix: string, n: number, cols: number, top: number) =>
		Array.from({ length: n }, (_, i) => card(`${prefix}${i}`, i % cols, top + Math.floor(i / cols) * 306));
	// "In Progress" has 7 cards in rows of 5 (5 + 2); "Completed" starts below with 5.
	const placed = [...section("p", 7, 5, 0), ...section("c", 5, 5, 700)];
	const rows = layoutRows(placed);
	const go = (from: string, dir: "left" | "right" | "up" | "down", goal: number | null = null) => neighbour(rows, from, dir, goal)?.key ?? null;

	test("rows follow the layout, including a short last row and the next section", () => {
		expect(rows.map((r) => r.map((p) => p.key))).toEqual([
			["p0", "p1", "p2", "p3", "p4"],
			["p5", "p6"],
			["c0", "c1", "c2", "c3", "c4"],
		]);
	});

	test("down keeps the column, across a section heading", () => {
		expect(go("p1", "down")).toBe("p6");
		expect(go("p6", "down")).toBe("c1");
		expect(go("c1", "up")).toBe("p6");
	});

	test("a short row doesn't lose the column you started in", () => {
		const x = 28 + 4 * 172 + 75; // centre of column 5
		expect(go("p4", "down", x)).toBe("p6");
		expect(go("p6", "down", x)).toBe("c4");
	});

	test("left and right walk the reading order; edges stay put", () => {
		expect(go("p4", "right")).toBe("p5");
		expect(go("p5", "left")).toBe("p4");
		expect(go("p0", "left")).toBeNull();
		expect(go("p0", "up")).toBeNull();
		expect(go("c4", "down")).toBeNull();
	});

	test("list rows ignore left and right", () => {
		const list = layoutRows([0, 1, 2].map((i) => ({ key: `r${i}`, r: { left: 16, width: 900, top: i * 50, bottom: i * 50 + 50 } })));
		expect(list).toHaveLength(3);
		expect(neighbour(list, "r0", "right", null, "list")).toBeNull();
		expect(neighbour(list, "r0", "down", null, "list")?.key).toBe("r1");
	});

	test("a horizontal shelf is one row", () => {
		const shelf = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => card(`s${i}`, i, 0));
		expect(layoutRows(shelf)).toHaveLength(1);
	});
});
