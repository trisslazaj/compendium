import { describe, expect, mock, test } from "bun:test";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { dayLabel, getDiary, getHome } from "../src/core/home";
import { changeIntent } from "../src/core/intent";
import { createClip, getClipMap, relateClips } from "../src/core/clips";
import { listLibrary } from "../src/core/library";
import { pick } from "../src/core/pick";
import { insertManualWork } from "../src/core/works";
import { hoverPick, layoutRows, neighbour, type PointerMove } from "../src/ui/lib/keys";
import { nextStep } from "../src/ui/routes/work/progress";
import type { DiaryDay, DiaryPage, Kind, Progress, Status, Unit } from "../src/shared/rpc";

// Cover.tsx imports the RPC client, which opens a connection when it loads; only its pure helpers
// are tested here, so the client is replaced first.
mock.module("../src/ui/rpc", () => ({ api: {}, inApp: false, onMenu: () => () => {} }));
const { coverSrc } = await import("../src/ui/components/Cover");

// A clock we can move, starting Thu Nov 5 2026, 9:00 local.
function makeClock(start = new Date(2026, 10, 5, 9, 0)) {
	let t = start.getTime();
	const clock = () => new Date(t);
	return Object.assign(clock, { advance: (ms: number) => (t += ms), set: (d: Date) => (t = d.getTime()) });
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

describe("saved works and queue", () => {
	test("either fork can be picked and moving one away keeps its sibling at the front", () => {
		const { db, clock, add } = setup();
		const ctx = { db, clock, dataDir: "" };
		const first = add("A", "book", "backlog");
		const second = add("B", "book", "backlog");
		const later = add("C", "book", "backlog");
		for (const {workId} of [first,second,later]) changeIntent(ctx, {action: "queue", workId, rank: workId === later.workId ? 2 : 1});
		const choose = (rng: number) => pick(db, {from:"backlog",pool:"queue"}, {rng: () => rng}).pick?.card.title;
		expect(choose(0)).toBe("A");
		expect(choose(0.999)).toBe("B");
		changeIntent(ctx, {action: "queue", workId: first.workId, rank: "last"});
		expect(choose(0)).toBe("B");
		expect(getHome(db,clock).upNext.map((c) => c.title)).toEqual(["B","C","A"]);
	});

	test("parallel paths advance independently and preserve custom ordering", () => {
		const { db, clock, add, update } = setup();
		const ctx = { db, clock, dataDir: "" };
		const book = add("Dune", "book", "backlog"),
			comic = add("Monster", "manga", "backlog"),
			game = add("Hades", "game", "backlog");
		for (const work of [book, comic, game]) expect(changeIntent(ctx, { action: "queue", workId: work.workId, rank: "last" }).ok).toBe(true);
		const next = () => getHome(db, clock).upNext.map((c) => c.title);
		expect(next()).toEqual(["Dune", "Hades", "Monster"]);
		const view = pick(db, { from: "backlog" });
		expect(view.mix?.map((p) => [p.name, p.count])).toEqual([
			["Reading", 2],
			["Playing", 1],
		]);
		expect(view.pick?.card.title).not.toBe("Monster");
		expect(pick(db, { from: "backlog", prefer: game.entryId }).pick?.card.title).toBe("Hades");
		changeIntent(ctx, { action: "queue", workId: comic.workId, rank: "first" });
		expect(next()).toEqual(["Monster", "Hades", "Dune"]);
		changeIntent(ctx, { action: "queue", workId: book.workId, rank: 0.5, path: "Weekends" });
		expect(next()).toEqual(["Monster", "Dune", "Hades"]);
		expect(getHome(db, clock).upNext[1]?.queuePath).toBe("Weekends");
		update(book.entryId, { status: "in_progress" });
		expect(entries.getEntryRow(db, book.entryId)?.queue_path).toBeNull();
		expect(next()).toEqual(["Monster", "Hades"]);
	});

	test("Home and Pick share the queue. Starting a work keeps its reason and releases its place", () => {
		const { db, clock, add, update } = setup();
		const ctx = { db, clock, dataDir: "" };
		const { workId, entryId } = add("Drive", "movie", "backlog");
		add("Roma", "movie", "backlog");
		expect(pick(db, { from: "backlog" }).fits).toBe(2);
		expect(changeIntent(ctx, { action: "queue", workId, rank: "first" }).ok).toBe(true);
		expect(changeIntent(ctx, { action: "reason", workId, body: "For the soundtrack" }).ok).toBe(true);
		expect(getHome(db, clock).upNext[0]?.reason).toBe("For the soundtrack");
		expect(pick(db, { from: "backlog" }).fits).toBe(1);
		expect(pick(db, { from: "backlog", pool: "all" }).fits).toBe(2);
		expect(pick(db, { from: "backlog", pool: "saved" }).pick?.card.title).toBe("Roma");
		update(entryId, { status: "in_progress" });
		expect(getHome(db, clock).upNext).toEqual([]);
		expect(changeIntent(ctx, { action: "queue", workId, rank: "last" }).ok).toBe(false);
		const matches = listLibrary(db, { status: "all", q: "soundtrack", sort: "updated" }).cards;
		expect(matches.map((c) => c.workId)).toEqual([workId]);
		expect(matches[0]?.queueRank).toBeNull();
	});

	test("a reply and a trail preserve neutral links, the original reason and the direction", () => {
		const { db, clock, add } = setup();
		const ctx = { db, clock, dataDir: "" };
		const { workId } = add("Monster", "manga", "backlog");
		const a = createClip(ctx, { body: "Faces", workIds: [] });
		const b = createClip(ctx, { body: "Mountains", workIds: [] });
		relateClips(ctx, a, b);
		expect(changeIntent(ctx, { action: "lead", from: "missing", workId, body: "Discard me" }).ok).toBe(false);
		expect(getClipMap(db).reasonIds).toEqual([]);
		const reply = changeIntent(ctx, { action: "reply", from: a, body: "Portraits" });
		if (!reply.ok || !reply.noteId) throw Error("missing reply");
		const link = changeIntent(ctx, { action: "lead", from: reply.noteId, workId, body: "Original" });
		if (!link.ok || !link.noteId) throw Error("missing link");
		expect(changeIntent(ctx, { action: "lead", from: b, workId, body: "Second" }).ok).toBe(true);
		const map = getClipMap(db);
		expect(map.reasonIds).toEqual([link.noteId]);
		expect(map.trails).toEqual([
			[a, reply.noteId],
			[reply.noteId, link.noteId],
			[b, link.noteId],
		]);
		expect(map.notes.find((n) => n.id === link.noteId)?.body).toBe("Original");
		expect(map.notes.find((n) => n.id === a)?.related.some((n) => n.id === b)).toBe(true);
	});
});

describe("home", () => {
	test("a new library is empty everywhere", () => {
		const { db, clock } = setup();
		expect(getHome(db, clock)).toEqual({ empty: true, continue: [], banner: null, lately: [], hasDiary: false, upNext: [] });
	});

	test("shelves: continue by last update, up next only by explicit queue order", () => {
		const { db, clock, add, update } = setup();
		const berserk = add("Berserk", "manga", "in_progress");
		const frieren = add("Frieren", "anime", "in_progress");
		add("Sakamoto Days", "manga", "caught_up");
		add("Hunter x Hunter", "manga", "hiatus");
		add("Dune", "book", "completed", { finishedOn: "2026-10-01" });
		const first = add("Iron Gold", "book", "backlog");
		const second = add("Elden Ring", "game", "backlog");
		expect(getHome(db, clock).upNext).toEqual([]);
		db.query("UPDATE entries SET queue_rank = 2 WHERE id = ?").run(first.entryId);
		db.query("UPDATE entries SET queue_rank = 1 WHERE id = ?").run(second.entryId);
		update(berserk.entryId, { note: "RIP Miura" }); // touched last, so first on the shelf

		const home = getHome(db, clock);
		expect(home.empty).toBe(false);
		expect(home.continue.map((c) => c.workId)).toEqual([berserk.workId, frieren.workId]);
		expect(home.upNext.map((c) => c.workId)).toEqual([second.workId, first.workId]);
	});

	test("the banner's details are the first Continue card's", () => {
		const { db, clock, add, bump } = setup();
		add("Dune", "book", "in_progress", {}, { synopsis: "  Spice.  " });
		expect(getHome(db, clock).banner).toEqual({
			entryId: getHome(db, clock).continue[0]!.entryId,
			progress: { season: null, value: null, unit: null, text: null },
			unit: "none", // the kind's: books don't count
			seasonEpisodes: null,
			synopsis: "Spice.",
		});
		const got = add("Game of Thrones", "show", "in_progress", { progress: { season: 3, value: 9 } }, { seasonEpisodes: [10, 10, 10, 10] });
		bump(got.entryId); // touched last, so it's the banner now
		expect(getHome(db, clock).banner).toEqual({
			entryId: got.entryId,
			progress: { season: 3, value: 10, unit: null, text: null },
			unit: "episode",
			seasonEpisodes: [10, 10, 10, 10],
			synopsis: null,
		});
		// A work's own unit beats its kind's: this book counts pages.
		const pages = add("Gödel, Escher, Bach", "book", "in_progress", { progress: { value: 120 } }, { unit: "page", totalUnits: 777 });
		expect(getHome(db, clock).banner).toMatchObject({ entryId: pages.entryId, unit: "page" });
	});

	test("nothing in progress: no banner", () => {
		const { db, clock, add } = setup();
		add("Iron Gold", "book", "backlog");
		add("Sakamoto Days", "manga", "caught_up");
		expect(getHome(db, clock)).toMatchObject({ continue: [], banner: null });
	});

	test("a quiet week keeps Lately's way to the Diary; no diary at all hides it", () => {
		const { db, clock, add, update } = setup(); // Thu Nov 5
		// An imported list only: entries, but nothing you did in the app, so no diary.
		const imported = insertManualWork(db, { title: "Imported", kind: "movie" }, clock);
		const entryId = entries.insertEntry({ db, clock, origin: "import" }, imported, { status: "completed" });
		expect(getHome(db, clock)).toMatchObject({ empty: false, lately: [], hasDiary: false });
		// A rough finish date ("Roughly when?") is in the app but says nothing in the diary either.
		update(entryId, { finishedOn: "2019" });
		expect(getHome(db, clock)).toMatchObject({ lately: [], hasDiary: false });

		add("Dune", "book", "completed");
		expect(getHome(db, clock)).toMatchObject({ hasDiary: true });
		expect(getHome(db, clock).lately).toHaveLength(1);
		// A week and a day later Lately is empty, but the Diary still has that day.
		clock.advance(8 * DAY);
		expect(getHome(db, clock)).toMatchObject({ lately: [], hasDiary: true });
		expect(getDiary(db, { before: null, group: null }, clock).days.map((d) => d.day)).toEqual(["2026-11-05"]);
	});

	test("lately: one card per work per day, events merged in order, verbs by kind", () => {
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
		expect(today!.cards.map((c) => [c.title, c.text])).toEqual([
			["The Matrix", "Watched"],
			["BLAME!", "Read 2 chapters, up to Ch. 42 · Loved · Rated ~★★★★½"],
		]);
		expect(yesterday!.cards.map((c) => [c.title, c.text])).toEqual([
			["The Matrix", "Added to Backlog"],
			["BLAME!", "Started"],
		]);
		// Each card is the entry as it is now, so its cover has the usual pills.
		expect(today!.cards[1]).toMatchObject({ workId: blame.workId, status: "in_progress", progressLabel: "Ch. 42", loved: true, rating: 9 });
		expect(yesterday!.cards[1]).toMatchObject({ workId: blame.workId, progressLabel: "Ch. 42" });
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

		const lines = getHome(db, clock).lately.flatMap((d) => d.cards.map((c) => `${c.title}: ${c.text}`));
		expect(lines).toEqual(["Dune: Wrote what it changed", "Severance: Started a rewatch", "Severance: Finished", "Dune: Finished"]);
	});

	test("lately stops at a shelf's worth of cards, newest first", () => {
		const { db, clock, add } = setup();
		for (let i = 0; i < 30; i++) add(`Work ${i}`, "manga", "backlog");
		const cards = getHome(db, clock).lately.flatMap((d) => d.cards);
		expect(cards).toHaveLength(24);
		expect(cards[0]!.title).toBe("Work 29");
	});

	test("lately is the last 7 local days, today included, split at local midnight", () => {
		const { db, clock, ctx } = setup();
		const addAt = (title: string, when: Date) => {
			clock.set(when);
			transaction(db, () => entries.insertEntry(ctx, insertManualWork(db, { title, kind: "book" }, clock), { status: "backlog" }));
		};
		addAt("Last Thursday, late", new Date(2026, 10, 5, 23, 59)); // Thu Nov 5: seven days back, one too many
		addAt("Last Friday, early", new Date(2026, 10, 6, 0, 1)); // Fri Nov 6: six days back
		addAt("Yesterday", new Date(2026, 10, 11, 12, 0)); // Wed Nov 11
		addAt("Midnight", new Date(2026, 10, 12, 0, 0)); // Thu Nov 12: midnight starts the day
		addAt("Tomorrow", new Date(2026, 10, 13, 9, 0)); // stamped ahead (the Mac's clock was moved): not shown as today
		clock.set(new Date(2026, 10, 12, 9, 0));
		addAt("Today", new Date(2026, 10, 12, 9, 0));

		const shelf = () => getHome(db, clock).lately.map((d) => [d.day, d.label, d.cards.map((c) => c.title)]);
		expect(shelf()).toEqual([
			["2026-11-12", "Today", ["Today", "Midnight"]],
			["2026-11-11", "Yesterday", ["Yesterday"]],
			["2026-11-06", "Friday", ["Last Friday, early"]],
		]);
		// Still the same week at 23:59; a minute past midnight Friday drops out and the labels move on.
		clock.set(new Date(2026, 10, 12, 23, 59));
		expect(shelf().map((d) => d[0])).toEqual(["2026-11-12", "2026-11-11", "2026-11-06"]);
		clock.set(new Date(2026, 10, 13, 0, 1));
		expect(shelf()).toEqual([
			["2026-11-13", "Today", ["Tomorrow"]],
			["2026-11-12", "Yesterday", ["Today", "Midnight"]],
			["2026-11-11", "Wednesday", ["Yesterday"]],
		]);
		// The Diary keeps all of it.
		expect(getDiary(db, { before: null, group: null }, clock, Infinity).days.map((d) => d.day)).toEqual([
			"2026-11-13",
			"2026-11-12",
			"2026-11-11",
			"2026-11-06",
			"2026-11-05",
		]);
	});

	test("lately: a work is on every day you did something with it, and on its shelf too", () => {
		const { db, clock, add, update, bump } = setup(); // Thu Nov 5
		const show = add("Severance", "show", "in_progress", { progress: { season: 2, value: 1 } });
		clock.set(new Date(2026, 10, 9, 20, 0)); // Monday
		bump(show.entryId);
		bump(show.entryId);
		clock.set(new Date(2026, 10, 11, 21, 0)); // Wednesday, today
		bump(show.entryId);
		update(show.entryId, { loved: true });

		const home = getHome(db, clock);
		expect(home.lately.map((d) => [d.label, d.cards.map((c) => [c.title, c.short])])).toEqual([
			["Today", [["Severance", "Watched S2 E4"]]],
			["Monday", [["Severance", "Watched 2 episodes"]]],
			["Thursday", [["Severance", "Started"]]],
		]);
		// Every copy is the entry as it is now; it's on Continue as well.
		expect(home.lately.flatMap((d) => d.cards.map((c) => c.progressLabel))).toEqual(["S2 E4", "S2 E4", "S2 E4"]);
		expect(home.continue.map((c) => c.workId)).toEqual([show.workId]);
	});

	test("progress adds up per day, or says where it got to", () => {
		const { db, clock, ctx, add, update, bump } = setup();
		const counted = add("Counted", "show", "in_progress", { progress: { season: 2, value: 3 } });
		const anime = add("Anime", "anime", "in_progress", { progress: { value: 10 } });
		const volumes = add("Volumes", "light_novel", "in_progress", { progress: { value: 2 } });
		const jumped = add("Jumped", "manga", "in_progress", { progress: { value: 40 } });
		const one = add("One step", "manga", "in_progress", { progress: { value: 40 } });
		const half = add("Half", "manga", "in_progress", { progress: { value: 40 } });
		const season = add("New season", "show", "in_progress", { progress: { season: 1, value: 5 } });
		const unit = add("New unit", "manga", "in_progress", { progress: { value: 40 } });
		const fresh = add("From nothing", "manga", "in_progress");
		const back = add("Back", "manga", "in_progress", { progress: { value: 40 } });
		clock.advance(DAY);

		for (let i = 0; i < 3; i++) bump(counted.entryId); // S2 E3 → E6
		bump(anime.entryId);
		bump(anime.entryId); // Ep. 10 → 12, no seasons
		bump(volumes.entryId);
		bump(volumes.entryId); // Vol. 2 → 4
		update(jumped.entryId, { progress: { value: 52 } }); // one edit, twelve chapters
		bump(one.entryId); // a count of 1
		bump(half.entryId);
		bump(half.entryId);
		clock.advance(60_000);
		entries.bumpProgress(ctx, half.entryId, 0.5); // 2.5 isn't a whole count
		bump(season.entryId); // S1 E6
		update(season.entryId, { progress: { season: 2, value: 2 } }); // crosses into season 2
		update(unit.entryId, { progress: { unit: "volume", value: 5 } }); // chapters → volumes
		for (let i = 0; i < 3; i++) bump(fresh.entryId); // from nothing known
		update(back.entryId, { progress: { value: 38 } }); // went back

		const diary = getDiary(db, { before: null, group: null }, clock).days[0]!;
		const said = Object.fromEntries(diary.lines.map((l) => [l.title, [l.short, l.text]]));
		expect(said).toEqual({
			Counted: ["Watched 3 episodes", "Watched 3 episodes, up to S2 E6"],
			Anime: ["Watched 2 episodes", "Watched 2 episodes, up to Ep. 12"],
			Volumes: ["Read 2 volumes", "Read 2 volumes, up to Vol. 4"],
			Jumped: ["Read 12 chapters", "Read 12 chapters, up to Ch. 52"],
			"One step": ["Read Ch. 41", "Read Ch. 41"],
			Half: ["Read Ch. 42.5", "Read Ch. 42.5"],
			"New season": ["Watched S2 E2", "Watched S2 E2"],
			"New unit": ["Read Vol. 5", "Read Vol. 5"],
			"From nothing": ["Read Ch. 3", "Read Ch. 3"],
			Back: ["Read Ch. 38", "Read Ch. 38"],
		});
		// Lately's cards say the same day the same way.
		const today = getHome(db, clock).lately[0]!;
		expect(today.cards.map((c) => [c.title, c.short, c.text])).toEqual(diary.lines.map((l) => [l.title, l.short, l.text]));
	});

	test("a card's line is what mattered most that day; a rating rides along as stars", () => {
		const { db, clock, add, update, bump } = setup();
		const finished = add("Finished", "book", "in_progress");
		const movie = add("Movie", "movie", "backlog");
		const rated = add("Rated while reading", "manga", "in_progress", { progress: { value: 10 } });
		const dropped = add("Dropped", "manga", "in_progress");
		const read = add("Read and loved", "manga", "in_progress", { progress: { value: 1 } });
		const loved = add("Loved", "book", "in_progress");
		const noted = add("Noted", "book", "in_progress");
		const cleared = add("Cleared", "book", "completed", { rating: 8 });
		clock.advance(DAY);

		update(finished.entryId, { status: "completed" });
		update(finished.entryId, { rating: 9 });
		update(movie.entryId, { status: "completed" });
		update(movie.entryId, { rating: 8 });
		for (let i = 0; i < 3; i++) bump(rated.entryId);
		update(rated.entryId, { rating: 7 }); // provisional: still reading
		update(dropped.entryId, { rating: 4 });
		update(dropped.entryId, { status: "dropped" });
		bump(read.entryId);
		bump(read.entryId);
		update(read.entryId, { loved: true });
		update(read.entryId, { note: "Wow" });
		update(loved.entryId, { note: "Lovely" });
		update(loved.entryId, { loved: true });
		update(noted.entryId, { note: "Hm" });
		update(cleared.entryId, { rating: null });
		const started = add("Added, then started", "game", "backlog");
		update(started.entryId, { status: "in_progress" });

		const cards = Object.fromEntries(getHome(db, clock).lately[0]!.cards.map((c) => [c.title, [c.short, c.text]]));
		expect(cards).toEqual({
			Finished: ["Finished · ★★★★½", "Finished · Rated ★★★★½"],
			Movie: ["Watched · ★★★★", "Watched · Rated ★★★★"],
			"Rated while reading": ["Rated ~★★★½", "Read 3 chapters, up to Ch. 13 · Rated ~★★★½"],
			Dropped: ["Dropped · ~★★", "Rated ~★★ · Dropped"],
			"Read and loved": ["Read 2 chapters", "Read 2 chapters, up to Ch. 3 · Loved · Added a note"],
			Loved: ["Loved", "Added a note · Loved"],
			Noted: ["Added a note", "Added a note"],
			Cleared: ["Cleared the rating", "Cleared the rating"],
			"Added, then started": ["Started", "Added to Backlog · Started"],
		});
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

		// Home's Lately is the diary's last 7 days (today included), said the same way, as cards.
		const now = clock();
		const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
		const week = all.days.filter((d) => new Date(`${d.day}T00:00`) >= weekStart);
		expect(week.length).toBe(5); // two of the seven were quiet or wordless
		expect(getHome(db, clock).lately.map((d) => [d.day, d.label, d.cards.map((c) => [c.entryId, c.short, c.text])])).toEqual(
			week.map((d) => [d.day, d.label, d.lines.map((l) => [l.entryId, l.short, l.text])]),
		);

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

// The banner's main button says exactly what a click records: the next unit (the same +1 as the
// round + on a card), or Mark Finished when there's nothing to count.
describe("the banner's button", () => {
	const p = (x: Partial<Progress> = {}): Progress => ({ season: null, value: null, unit: null, text: null, ...x });
	const work = (kind: Kind, unit: Unit, more: { totalUnits?: number; seasonEpisodes?: number[] } = {}) => ({
		kind,
		unit,
		totalUnits: more.totalUnits ?? null,
		seasonEpisodes: more.seasonEpisodes ?? null,
	});
	const label = (progress: Progress, w: ReturnType<typeof work>) => nextStep(progress, w).label;

	test("a counted unit logs the next one", () => {
		expect(nextStep(p({ value: 29 }), work("manga", "chapter", { totalUnits: 194 }))).toEqual({ log: true, label: "Log Ch. 30" });
		expect(label(p({ value: 9 }), work("light_novel", "volume"))).toBe("Log Vol. 10");
		expect(label(p({ value: 12 }), work("anime", "episode"))).toBe("Log Ep. 13");
		expect(label(p({ value: 29.5 }), work("manga", "chapter"))).toBe("Log Ch. 30.5");
		// Nothing logged yet: the first one.
		expect(label(p(), work("manga", "chapter"))).toBe("Log Ch. 1");
		// Progress kept in another unit than the work's counts in that unit.
		expect(label(p({ value: 2, unit: "volume" }), work("manga", "chapter"))).toBe("Log Vol. 3");
	});

	test("shows count episodes within seasons, rolling over when the season's length is known", () => {
		const got = work("show", "episode", { seasonEpisodes: [10, 10, 10, 10] });
		expect(label(p({ season: 4, value: 1 }), got)).toBe("Log S4 E2");
		expect(label(p({ season: 3, value: 10 }), got)).toBe("Log S4 E1");
		expect(label(p({ season: 3, value: 10 }), work("show", "episode"))).toBe("Log S3 E11");
		expect(label(p(), work("show", "episode"))).toBe("Log S1 E1");
	});

	test("the last unit is logged like any other; at the known end, finishing is what's left", () => {
		expect(label(p({ value: 193 }), work("manga", "chapter", { totalUnits: 194 }))).toBe("Log Ch. 194");
		expect(nextStep(p({ value: 194 }), work("manga", "chapter", { totalUnits: 194 }))).toEqual({ log: false, label: "Mark Finished" });
		const got = work("show", "episode", { seasonEpisodes: [10, 10, 10, 10] });
		expect(label(p({ season: 4, value: 9 }), got)).toBe("Log S4 E10");
		expect(label(p({ season: 4, value: 10 }), got)).toBe("Mark Finished");
	});

	test("kinds that don't count units finish; a work that counts pages logs them", () => {
		for (const kind of ["book", "movie", "game"]) expect(nextStep(p(), work(kind, "none"))).toEqual({ log: false, label: "Mark Finished" });
		expect(label(p({ value: 120 }), work("book", "page", { totalUnits: 777 }))).toBe("Log p. 121");
	});

	test("progress kept as a note finishes: +1 would throw the note away", () => {
		expect(label(p({ text: "progress on Stremio" }), work("show", "episode"))).toBe("Mark Finished");
		expect(label(p({ value: 4, text: "on paper" }), work("manga", "chapter"))).toBe("Mark Finished");
	});
});

// Which image a cover loads: thumbnails are 300 px wide, enough for 150 px on a 2× display.
describe("cover image", () => {
	const urls = { thumb: "appdata://covers/thumb/w.jpg?v=1", full: "appdata://covers/full/w.png?v=1" };

	test("shelf, grid and banner sizes keep the thumbnail", () => {
		for (const width of [26, 84, 100, 150]) expect(coverSrc(urls, width)).toBe(urls.thumb);
	});

	test("a cover drawn wider than 150 px loads the full-size image", () => {
		expect(coverSrc(urls, 200)).toBe(urls.full);
	});

	test("no full-size image falls back to the thumbnail; no cover at all is the placeholder", () => {
		expect(coverSrc({ thumb: urls.thumb, full: null }, 200)).toBe(urls.thumb);
		expect(coverSrc({ thumb: null, full: null }, 200)).toBeNull();
	});
});

// Pointing at a card selects it, but only when the mouse really moved.
describe("hover selection", () => {
	// The arrows selected "a"; the pointer rests over "b".
	const move = (m: Partial<PointerMove> = {}): PointerMove => ({
		from: { x: 300, y: 200 },
		to: { x: 304, y: 201 },
		pointerType: "mouse",
		buttons: 0,
		over: "b",
		selected: "a",
		busy: () => false,
		...m,
	});

	test("a real move onto another card selects it", () => {
		expect(hoverPick(move())).toBe("b");
	});

	test("a still pointer never takes the selection back after a key press (the page scrolled under it)", () => {
		expect(hoverPick(move({ to: { x: 300, y: 200 } }))).toBeNull();
		// Nothing seen before this event: it can't be told from a scroll, so it waits for the next.
		expect(hoverPick(move({ from: null }))).toBeNull();
	});

	test("the selected card, or no card at all, changes nothing", () => {
		expect(hoverPick(move({ over: "a" }))).toBeNull();
		expect(hoverPick(move({ over: null }))).toBeNull();
	});

	test("not while a button is held (a drag in Tiers, a text selection)", () => {
		expect(hoverPick(move({ buttons: 1 }))).toBeNull();
		expect(hoverPick(move({ buttons: 2 }))).toBeNull();
	});

	test("not while an overlay, a menu or a text field has the interaction", () => {
		expect(hoverPick(move({ busy: () => true }))).toBeNull();
	});

	test("touch and pen don't select by hovering", () => {
		expect(hoverPick(move({ pointerType: "touch" }))).toBeNull();
		expect(hoverPick(move({ pointerType: "pen" }))).toBeNull();
	});

	test("the DOM check runs only when the move would select", () => {
		let asked = 0;
		const busy = () => (asked++, false);
		hoverPick(move({ busy, over: "a" }));
		hoverPick(move({ busy, to: { x: 300, y: 200 } }));
		hoverPick(move({ busy, buttons: 1 }));
		expect(asked).toBe(0);
		expect(hoverPick(move({ busy }))).toBe("b");
		expect(asked).toBe(1);
	});
});
