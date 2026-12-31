// Series as piles (docs/SPEC.md, "Stacks"): on the board, in Saved, and picked out of a series when adding.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { restoreRows, snapshot } from "../src/core/backup";
import { changeBoard, planPlaces, readBoard, takeOffBoard } from "../src/core/board";
import { openDatabase, transaction, type Db } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { memoryStore } from "../src/core/secrets";
import { cardSeries, createStacks, NEW_STACK, storeSeries } from "../src/core/series";
import { createSourceService } from "../src/core/sources/service";
import { hit, SourceError, type SeriesTitle, type SourceAdapter, type SourceDetails, type SourceSeries } from "../src/core/sources/types";
import { insertManualWork } from "../src/core/works";
import { diffBoard, Plan, titlesOf, type BoardNode, type BoardView } from "../src/shared/board";
import type { CardSeries, EntryCard, Status } from "../src/shared/rpc";
import { pilesOf } from "../src/ui/components/board/piles";

const node = (id: string, titles: string[] = [id], more: Partial<BoardNode> = {}): BoardNode => ({ id, entryId: titles[0] ?? null, ...(titles.length > 1 && { rest: titles.slice(1) }), idea: "", done: false, area: null, x: 0, y: 0, ...more });
const line = (a: string, b: string, words = "") => ({ a, b, words, side: false });
const plan = (nodes: BoardNode[], lines: string[]) => new Plan({ nodes, lines: lines.map((l) => line(l[0]!, l[1]!)), bits: [] });
const ids = () => {
	let n = 0;
	return () => `new${++n}`;
};

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const add = (title: string, status: Status = "backlog") =>
		transaction(db, () => {
			const workId = insertManualWork(db, { title, kind: "book" });
			return { workId, entryId: entries.insertEntry({ db }, workId, { status }) };
		});
	const put = (view: Partial<BoardView>) => changeBoard(db, diffBoard(readBoard(db), { nodes: [], lines: [], bits: [], ...view }));
	return { db, add, put };
}

describe("a stack in a plan", () => {
	test("takes over every line its titles had, but never runs in a circle", () => {
		const p = plan(["a", "b", "c", "d", "e"].map((id) => node(id)), ["ab", "bc", "cd", "eb"]);
		p.stack(["b", "c"], "b", ["b", "c"], "Two");
		expect(titlesOf(p.nodes.get("b")!)).toEqual(["b", "c"]);
		expect(p.nodes.get("b")!.name).toBe("Two");
		expect(p.parents("b").sort()).toEqual(["a", "e"]);
		expect(p.kids("b")).toEqual(["d"]);
		// a > b > c with a and c stacked: b can't both follow and come before it.
		const q = plan(["a", "b", "c"].map((id) => node(id)), ["ab", "bc"]);
		q.stack(["a", "c"], "a", ["a", "c"], "Ends");
		expect(q.lines.size).toBe(1);
	});

	test("comes apart into its titles in a row, with the lines at either end", () => {
		const p = plan([node("a"), node("s", ["x", "y", "z"], { name: "Three" }), node("d")], ["as", "sd"]);
		const made = p.unstack("s", ids());
		expect(made.map((n) => n.entryId)).toEqual(["y", "z"]);
		expect(p.nodes.get("s")).toMatchObject({ entryId: "x", rest: undefined, name: undefined });
		expect([...p.lines.keys()].sort()).toEqual(["a>s", "new1>new2", "new2>d", "s>new1"]);
	});

	test("splits around an empty spot, which knows the two halves until something's in it", () => {
		const p = plan([node("s", ["x", "y", "z"], { name: "Three" }), node("d")], ["sd"]);
		const [slot, second] = p.split("s", 1, ids());
		expect(titlesOf(p.nodes.get("s")!)).toEqual(["x"]);
		expect(titlesOf(second)).toEqual(["y", "z"]);
		expect(second.name).toBe("Three");
		expect(p.kids(second.id)).toEqual(["d"]);
		expect(p.halves(slot.id)?.map((n) => n.id)).toEqual(["s", second.id]);
		p.nodes.get(slot.id)!.idea = "Something short";
		expect(p.halves(slot.id)).toBeNull();
	});

	test("losing one title keeps the rest, and the last one left is a plain cover", () => {
		const p = plan([node("s", ["x", "y", "z"], { name: "Three" })], []);
		p.drop("x");
		expect(titlesOf(p.nodes.get("s")!)).toEqual(["y", "z"]);
		p.drop("z");
		expect(p.nodes.get("s")).toMatchObject({ entryId: "y", rest: undefined, name: undefined });
		p.drop("y");
		expect(p.nodes.size).toBe(0);
	});

	test("puts titles in the order the plan has them", () => {
		const p = plan([node("c", ["c"], { x: -50 }), node("b"), node("a", ["a"], { x: 90 }), node("d", ["d"], { x: 10 })], ["ab", "bc"]);
		expect(p.inOrder(["d", "c", "b", "a"]).map((n) => n.id)).toEqual(["d", "a", "b", "c"]);
	});
});

describe("a stack on the stored board", () => {
	test("is one spot, reads back in order, and each title waits for the one before", () => {
		const { db, add, put } = setup();
		const [one, two, three, after] = [add("One", "in_progress"), add("Two"), add("Three"), add("After")].map((e) => e.entryId) as [string, string, string, string];
		put({ nodes: [node("s", [one, two, three], { name: "Trilogy" }), node("t", [after])], lines: [line("s", "t")] });
		expect(readBoard(db).nodes[0]).toMatchObject({ entryId: one, rest: [two, three], name: "Trilogy" });
		const places = planPlaces(db);
		expect(places.get(one)).toMatchObject({ ready: true, after: null });
		expect(places.get(two)).toMatchObject({ ready: false, soon: true, after: "One", steps: 1 });
		expect(places.get(three)).toMatchObject({ ready: false, soon: false, after: "Two", steps: 2 });
		expect(places.get(after)).toMatchObject({ ready: false, after: "Trilogy" });
	});

	test("a title has one place, and deleting one leaves the others", () => {
		const { db, add, put } = setup();
		const [a, b, c] = [add("A"), add("B"), add("C")].map((e) => e.entryId) as [string, string, string];
		put({ nodes: [node("s", [a, b, c], { name: "S" }), node("t", [b])] });
		expect(readBoard(db).nodes.map(titlesOf)).toEqual([[a, b, c]]);
		const back = takeOffBoard(db, a);
		expect(readBoard(db).nodes.map(titlesOf)).toEqual([[b, c]]);
		changeBoard(db, back);
		expect(readBoard(db).nodes[0]).toMatchObject({ entryId: a, rest: [b, c], name: "S" });
		entries.deleteEntry(db, a);
		expect(readBoard(db).nodes.map(titlesOf)).toEqual([[b, c]]);
	});

	test("travels in a backup", () => {
		const { db, add, put } = setup();
		const [a, b] = [add("A"), add("B")];
		put({ nodes: [node("s", [a.entryId, b.entryId], { name: "Pair" })] });
		createStacks(db)({ action: "stack", workIds: [a.workId, b.workId], into: null });
		const file = JSON.parse(JSON.stringify(snapshot(db, "test")));
		const other = setup().db;
		restoreRows(other, file);
		expect(readBoard(other)).toEqual(readBoard(db));
		expect(cardSeries(other)).toEqual(cardSeries(db));
	});
});

describe("piles in Saved", () => {
	function hobb() {
		const s = setup();
		const works = ["One", "Two", "Three", "Four"].map((t) => s.add(t).workId);
		storeSeries(s.db, "hardcover", { id: "7", name: "Elderlings" }, works.map((workId, i) => ({ workId, position: i + 1, set: i < 2 ? "Farseer" : "Liveship" })));
		const of = (w: string) => cardSeries(s.db).get(w);
		return { ...s, works, of, change: createStacks(s.db), id: of(works[0]!)!.id };
	}

	test("what a source says is a pile, and yours wins over it", () => {
		const { works, of, change } = hobb();
		expect(works.map((w) => of(w)?.position)).toEqual([1, 2, 3, 4]);
		expect(of(works[0]!)).toMatchObject({ name: "Elderlings", set: "Farseer", stacked: true });
		const r = change({ action: "stack", workIds: [works[3]!, works[0]!], into: null });
		expect(r.ok).toBe(true);
		expect(of(works[3]!)).toMatchObject({ name: NEW_STACK, position: 1 });
		expect(of(works[0]!)).toMatchObject({ name: NEW_STACK, position: 2 });
		expect(of(works[1]!)).toMatchObject({ name: "Elderlings" });
	});

	test("every change can be taken back once", () => {
		const { db, works, change, id } = hobb();
		const before = JSON.stringify([...cardSeries(db)]);
		const undo = (r: ReturnType<typeof change>) => {
			if (!r.ok) throw new Error(r.error);
			expect(JSON.stringify([...cardSeries(db)])).not.toBe(before);
			expect(change({ action: "undo", undo: r.undo! }).ok).toBe(true);
			expect(new Map(cardSeries(db))).toEqual(new Map(JSON.parse(before)));
			expect(change({ action: "undo", undo: r.undo! }).ok).toBe(false);
		};
		undo(change({ action: "rename", seriesId: id, name: "Hobb" }));
		undo(change({ action: "apart", seriesId: id }));
		undo(change({ action: "leave", seriesId: id, workId: works[1]! }));
		undo(change({ action: "sets", seriesId: id }));
		undo(change({ action: "stack", workIds: [works[2]!, works[1]!], into: null }));
		expect(db.query("SELECT COUNT(*) AS n FROM series").get()).toEqual({ n: 1 });
	});

	test("a long one splits into the parts it's made of", () => {
		const { works, of, change, id } = hobb();
		change({ action: "sets", seriesId: id });
		expect(works.map((w) => [of(w)!.name, of(w)!.position])).toEqual([["Farseer", 1], ["Farseer", 2], ["Liveship", 1], ["Liveship", 2]]);
	});

	test("bad names and stacks that are gone are refused", () => {
		const { change, id } = hobb();
		expect(change({ action: "rename", seriesId: id, name: "  " })).toEqual({ ok: false, error: "Give the stack a name." });
		expect(change({ action: "apart", seriesId: "nope" })).toEqual({ ok: false, error: "That stack is gone." });
	});

	test("two waiting make a pile, in order, with what you've finished alongside", () => {
		const series = (position: number | null, stacked = true): CardSeries => ({ id: "s", name: "S", position, set: null, stacked });
		const card = (entryId: string, s: CardSeries | undefined, status: Status = "backlog") => ({ entryId, title: entryId, year: 2000, status, series: s }) as unknown as EntryCard;
		const [three, one, two, board, lone] = [card("three", series(3)), card("one", series(1), "completed"), card("two", series(2)), card("board", series(4)), card("lone", { ...series(1), id: "other" })];
		const all = [three, one, two, board, lone];
		const pile = pilesOf(all, [three, two, lone]).get("s")!;
		expect(pile.waiting).toEqual([two, three]);
		expect(pile.cards).toEqual([one, two, three]);
		expect(pilesOf(all, [three, lone]).size).toBe(0);
		expect(pilesOf(all, [card("x", series(1, false)), card("y", series(2, false))]).size).toBe(0);
	});
});

// --- picking out of a series --------------------------------------------------------------

const dirs: string[] = [];
afterAll(() => {
	for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const bookHit = (id: string) => hit({ source: "kitsu", sourceId: id, kind: "manga", title: `Book ${id}`, year: 2000, coverUrl: null, thumbUrl: null });
const title = (id: string, more: Partial<SeriesTitle> = {}): SeriesTitle => ({ hit: bookHit(id), ...more });

function shop(series: Record<string, SourceSeries>, fail?: SourceError) {
	const { db } = setup();
	const dataDir = mkdtempSync(join(tmpdir(), "compendium-stacks-"));
	dirs.push(dataDir);
	const asked: string[][] = [];
	const adapter = (): SourceAdapter => ({
		id: "kitsu",
		name: "Kitsu",
		kinds: ["manga"],
		keys: [],
		hosts: [],
		limits: { perSecond: 1000, burst: 1000 },
		search: async () => [],
		details: async (id) => {
			if (id === "gone") throw new SourceError("kitsu", "notfound", "Not found.");
			await Bun.sleep(id === "1" ? 15 : 1); // the first one answers last
			return { ...bookHit(id), synopsis: null, genres: [], tags: [], releaseDate: null, releaseStatus: null, totalUnits: null, unit: "chapter", seasonEpisodes: null, country: null, coverColor: null, sourceUrl: null, details: {}, externalIds: [], related: [] } as SourceDetails;
		},
		series: async (ids) => {
			asked.push(ids);
			if (fail) throw fail;
			return new Map(ids.flatMap((id) => (series[id] ? [[id, series[id]] as const] : [])));
		},
	});
	const service = createSourceService({ db, dataDir, secrets: memoryStore({}), fetch: async () => new Response(null, { status: 404 }), sleep: async () => {}, factories: [adapter as never] });
	const ref = (sourceId: string) => ({ source: "kitsu" as const, sourceId, kind: "manga" as const });
	const saved = (db: Db) => (db.query("SELECT w.source_id FROM entries e JOIN works w ON w.id = e.work_id ORDER BY e.updated_at DESC").all() as { source_id: string }[]).map((r) => r.source_id);
	return { db, service, ref, asked, saved };
}
const LONG: SourceSeries = { id: "L", name: "Long", titles: [title("1", { set: "First" }), title("2", { set: "First" }), title("3", { set: "Second" }), title("4", { set: "Second" }), title("5", { extra: true })] };
const all = Object.fromEntries(LONG.titles.map((t) => [t.hit.sourceId, LONG]));

describe("picking from a series", () => {
	test("counts what it would offer, and 0 for a title in none", async () => {
		const { service, ref, asked } = shop(all);
		expect(await service.seriesCounts({ hits: [ref("1"), ref("9")], requestId: "r" })).toEqual({ "kitsu:1": 4, "kitsu:9": 0 });
		await service.openSeries(ref("1"));
		expect(asked).toEqual([["1", "9"]]); // asked once
	});

	test("a source that's down leaves the count out", async () => {
		const { service, ref } = shop(all, new SourceError("kitsu", "network", "Offline."));
		expect(await service.seriesCounts({ hits: [ref("1")], requestId: "r" })).toEqual({});
		expect((await service.openSeries(ref("1"))).ok).toBe(false);
	});

	test("adds just the ones you ticked, first one first in Saved, as one pile", async () => {
		const { db, service, ref, saved } = shop(all);
		const r = await service.addFromSeries({ of: ref("1"), sourceIds: ["3", "1", "2"] });
		expect(r).toMatchObject({ ok: true, failed: 0 });
		expect(saved(db)).toEqual(["1", "2", "3"]);
		const series = [...cardSeries(db).values()];
		expect(new Set(series.map((s) => s.id)).size).toBe(1);
		expect(series.map((s) => [s.position, s.set]).sort()).toEqual([[1, "First"], [2, "First"], [3, "Second"]]);
		const open = await service.openSeries(ref("1"));
		expect(open.ok && open.series.titles.map((t) => [t.sourceId, t.status])).toEqual([["1", "backlog"], ["2", "backlog"], ["3", "backlog"], ["4", null]]);
	});

	test("one that can't be added doesn't stop the rest", async () => {
		const { service, ref } = shop({ "1": { id: "S", name: "S", titles: [title("1"), title("gone"), title("2")] } });
		const r = await service.addFromSeries({ of: ref("1"), sourceIds: ["1", "gone", "2"] });
		expect(r).toMatchObject({ ok: true, failed: 1 });
		expect(r.ok && r.entryIds).toHaveLength(2);
	});

	test("editions are one row: the one you came from, else the main one", async () => {
		const games: SourceSeries = { id: "G", name: "G", titles: [title("1"), title("1hd", { editionOf: "1", extra: true }), title("2")] };
		const { service, ref } = shop({ "1": games, "1hd": games, "2": games });
		const rows = async (id: string) => {
			const r = await service.openSeries(ref(id));
			return r.ok && r.series.titles.map((t) => t.sourceId);
		};
		expect(await rows("2")).toEqual(["1", "2"]);
		expect(await rows("1hd")).toEqual(["1hd", "2"]);
	});

	test("works you already have are looked up once, and one you took out stays out", async () => {
		const { db, service, ref, asked } = shop(all);
		for (const id of ["1", "2", "9"]) await service.addFromHit({ ...ref(id), status: "backlog" });
		expect(await service.fillSeries()).toBeGreaterThan(0);
		expect(cardSeries(db).size).toBe(2);
		const [workId, s] = [...cardSeries(db)][0]!;
		createStacks(db)({ action: "leave", seriesId: s.id, workId });
		const before = asked.length;
		expect(await service.fillSeries()).toBe(0);
		expect(asked.length).toBe(before);
		expect(cardSeries(db).size).toBe(1);
	});

	test("offline, it tries again next time", async () => {
		const { db, service, ref } = shop(all, new SourceError("kitsu", "network", "Offline."));
		await service.addFromHit({ ...ref("1"), status: "backlog" });
		expect(await service.fillSeries()).toBe(0);
		expect(db.query("SELECT series_at FROM works").get()).toEqual({ series_at: null });
	});
});
