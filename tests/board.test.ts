import { describe, expect, test } from "bun:test";
import { addToBoard, boardFromQueue, changeBoard, planPlaces, readBoard, takeOffBoard } from "../src/core/board";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate, MIGRATIONS } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { getHome } from "../src/core/home";
import { changeIntent } from "../src/core/intent";
import { pick } from "../src/core/pick";
import { insertManualWork } from "../src/core/works";
import { diffBoard, Plan, type BoardBit, type BoardNode, type BoardView } from "../src/shared/board";
import type { Kind, Status } from "../src/shared/rpc";

const EMPTY: BoardView = { nodes: [], lines: [], bits: [] };
const node = (id: string, more: Partial<BoardNode> = {}): BoardNode => ({ id, entryId: null, idea: id, done: false, area: null, x: 0, y: 0, ...more });
const line = (a: string, b: string, words = "", side = false) => ({ a, b, words, side });
const PLAIN = { size: null, nameX: null, nameY: null, nameW: null, points: null };
const area = (id: string, text: string): BoardBit => ({ id, kind: "area", x: 0, y: 0, w: 400, h: 400, text, ...PLAIN });
/** Iron splits in three, which join again into Dark. */
const split = () => new Plan({ nodes: ["iron", "arcane", "shutter", "light", "dark"].map((id) => node(id)), lines: [line("iron", "arcane"), line("iron", "shutter"), line("iron", "light"), line("arcane", "dark"), line("shutter", "dark"), line("light", "dark")], bits: [] });

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const add = (title: string, kind: Kind = "book", status: Status = "backlog") =>
		transaction(db, () => {
			const workId = insertManualWork(db, { title, kind });
			return { workId, entryId: entries.insertEntry({ db }, workId, { status }) };
		});
	const put = (view: Partial<BoardView>) => changeBoard(db, diffBoard(readBoard(db), { ...EMPTY, ...view }));
	const lines = () => readBoard(db).lines.map((l) => [l.a, l.b]);
	return { db, add, put, lines };
}

describe("a plan", () => {
	test("splits, joins, and never runs in a circle", () => {
		const plan = split();
		expect(plan.kids("iron")).toEqual(["arcane", "shutter", "light"]);
		expect([...plan.reach("dark", plan.parents)].sort()).toEqual(["arcane", "iron", "light", "shutter"]);
		expect(plan.link("dark", "iron")).toBe(false);
		expect(plan.link("iron", "iron")).toBe(false);
		expect(plan.link("iron", "arcane")).toBe(false);
		expect(plan.tips(["iron", "arcane", "light"])).toEqual(["arcane", "light"]);
		// A stored circle (a hand-edited backup) loses the line that closes it.
		expect(new Plan({ nodes: [node("a"), node("b")], lines: [line("a", "b"), line("b", "a")], bits: [] }).lines.size).toBe(1);
	});

	test("taking something out closes the gap, without doubling a way that's already there", () => {
		const plan = split();
		plan.remove(["arcane"]);
		expect(plan.linked("iron", "dark")).toBe(false); // still joined through the other two
		plan.remove(["shutter", "light"]);
		expect([...plan.lines.values()]).toEqual([line("iron", "dark")]);
	});

	test("a line from the side joins two things without putting either first", () => {
		const plan = new Plan({ nodes: ["mgs2", "mgs3", "snatcher", "policenauts"].map((id) => node(id)), lines: [line("mgs2", "mgs3")], bits: [] });
		expect(plan.link("mgs2", "snatcher", "", true)).toBe(true);
		expect(plan.sides("snatcher")).toEqual(["mgs2"]);
		expect(plan.parents("snatcher")).toEqual([]);
		expect([...plan.reach("mgs2")]).toEqual(["mgs3"]);
		// One line between two, whichever way round. An order says more, so it takes over, words and all.
		expect(plan.link("snatcher", "mgs2", "", true)).toBe(false);
		expect(plan.link("mgs3", "mgs2", "", true)).toBe(false);
		plan.between("mgs2", "snatcher")!.words = "Kojima";
		expect(plan.link("snatcher", "mgs2")).toBe(true);
		expect(plan.between("mgs2", "snatcher")).toEqual(line("snatcher", "mgs2", "Kojima"));
		expect(plan.sides("mgs2")).toEqual([]);
		expect(plan.link("mgs3", "snatcher")).toBe(false); // still never in a circle
	});

	test("taking out the start of a side thread leaves the rest hanging where it was", () => {
		const chain = (last: boolean) => new Plan({ nodes: ["a", "b", "c"].map((id) => node(id)), lines: [line("a", "b", "", true), line("b", "c", "", last)], bits: [] });
		for (const plan of [chain(true), chain(false)]) {
			plan.remove(["b"]);
			expect([...plan.lines.values()]).toEqual([line("a", "c", "", true)]);
		}
	});

	test("a diff applied to the old board makes the new one", () => {
		const before = split().view();
		const plan = new Plan(before);
		plan.remove(["light"]);
		plan.nodes.get("iron")!.x = 40;
		plan.bits.set("a", area("a", "December"));
		const change = diffBoard(before, plan.view());
		expect(change.put.nodes.map((n) => n.id)).toEqual(["iron"]);
		expect(change.drop).toEqual({ nodes: ["light"], lines: ["iron>light", "light>dark"], bits: [] });
	});
});

describe("the stored board", () => {
	test("a change is kept, and what it returns undoes it", () => {
		const { db, add, put } = setup();
		const dune = add("Dune");
		const undo = put({
			nodes: [node("a", { entryId: dune.entryId, idea: "", area: "z" }), node("b", { x: 1.5 })],
			lines: [line("a", "b", "if I need a break")],
			bits: [area("z", "December"), { id: "p", kind: "pen", x: 1, y: 2, w: 3, h: 4, text: "", ...PLAIN, points: [[0, 0], [3, 4]] }],
		});
		const full = readBoard(db);
		expect(full.nodes[0]).toEqual({ id: "a", entryId: dune.entryId, idea: "", done: false, area: "z", x: 0, y: 0 });
		expect(full.lines).toEqual([line("a", "b", "if I need a break")]);
		expect(full.bits[1]!.points).toEqual([[0, 0], [3, 4]]);
		const redo = changeBoard(db, undo);
		expect(readBoard(db)).toEqual(EMPTY);
		changeBoard(db, redo);
		expect(readBoard(db)).toEqual(full);
	});

	test("keeps side lines, and where you put an area's name", () => {
		const { db, put } = setup();
		const moved = { ...area("z", "Neo-noir"), size: 41.5, nameX: -120, nameY: 30, nameW: 210 };
		put({ nodes: [node("a"), node("b")], lines: [line("a", "b", "same mood", true)], bits: [moved] });
		expect(readBoard(db)).toMatchObject({ lines: [line("a", "b", "same mood", true)], bits: [moved] });
		put({ nodes: [node("a"), node("b")], lines: [line("a", "b", "same mood")], bits: [moved] });
		expect(readBoard(db).lines).toEqual([line("a", "b", "same mood")]);
	});

	test("two spots can trade works, and a work never gets two places", () => {
		const { db, add, put } = setup();
		const a = add("A").entryId;
		const b = add("B").entryId;
		put({ nodes: [node("1", { entryId: a }), node("2", { entryId: b })] });
		put({ nodes: [node("1", { entryId: b }), node("2", { entryId: a })] });
		expect(readBoard(db).nodes.map((n) => n.entryId)).toEqual([b, a]);
		changeBoard(db, { put: { ...EMPTY, nodes: [node("3", { entryId: a }), node("4", { entryId: "gone" }), node("5")], lines: [line("3", "5"), line("1", "5")] }, drop: { nodes: [], lines: [], bits: [] } });
		expect(readBoard(db).nodes.map((n) => n.id)).toEqual(["1", "2", "5"]);
		expect(readBoard(db).lines).toEqual([line("1", "5")]);
	});

	test("a broken change is refused whole", () => {
		const { db } = setup();
		expect(() => changeBoard(db, { put: { ...EMPTY, nodes: [node("ok"), node("bad", { x: Number.NaN })] }, drop: { nodes: [], lines: [], bits: [] } })).toThrow();
		expect(readBoard(db)).toEqual(EMPTY);
	});

	test("deleting a title closes its gap, and putting it back restores its place", () => {
		const { db, add, put, lines } = setup();
		const [a, b, c] = ["A", "B", "C"].map((t) => add(t));
		put({ nodes: [node("1", { entryId: a!.entryId }), node("2", { entryId: b!.entryId }), node("3", { entryId: c!.entryId })], lines: [line("1", "2"), line("2", "3")] });
		const row = db.query("SELECT * FROM entries WHERE id = ?").get(b!.entryId) as Record<string, string>;
		const place = entries.deleteEntry(db, b!.entryId);
		expect(lines()).toEqual([["1", "3"]]);
		db.query(`INSERT INTO entries (${Object.keys(row).join()}) VALUES (${Object.keys(row).map(() => "?").join()})`).run(...Object.values(row));
		changeBoard(db, place);
		expect(lines().sort()).toEqual([["1", "2"], ["2", "3"]]);
	});

	test("adding from elsewhere lands clear of everything, once", () => {
		const { db, add, put } = setup();
		const { entryId } = add("Drive", "movie");
		put({ nodes: [node("a", { x: 300, y: -40 })], bits: [{ ...area("z", ""), x: 200, w: 700 }] });
		addToBoard(db, entryId);
		addToBoard(db, entryId);
		const added = readBoard(db).nodes.filter((n) => n.entryId === entryId);
		expect(added).toHaveLength(1);
		expect(added[0]!.x).toBeGreaterThan(950);
		takeOffBoard(db, entryId);
		expect(readBoard(db).nodes.map((n) => n.id)).toEqual(["a"]);
	});
});

describe("what's up next", () => {
	test("everything before it has to be finished, and Now follows along", () => {
		const { db, add, put } = setup();
		const iron = add("Iron Gold", "book", "in_progress");
		const arcane = add("Arcane", "show");
		const shutter = add("Shutter Island", "movie");
		const dark = add("Dark Age");
		const drive = add("Drive", "movie");
		put({
			nodes: [iron, arcane, shutter, dark, drive].map((e, i) => node(String(i), { entryId: e.entryId, x: i * 100, area: i === 4 ? "z" : null })),
			lines: [line("0", "1"), line("0", "2"), line("1", "3"), line("2", "3")],
			bits: [area("z", "Rainy weekend")],
		});
		const next = () => getHome(db).upNext.map((c) => [c.title, c.plan!.after ?? c.plan!.area]);
		// Drive could start now. The two after Iron Gold are close behind; Dark Age isn't.
		expect(next()).toEqual([["Drive", "Rainy weekend"], ["Arcane", "Iron Gold"], ["Shutter Island", "Iron Gold"]]);
		expect(pick(db, { from: "backlog" }).pick?.card.title).toBe("Drive");
		entries.updateEntry({ db }, iron.entryId, { status: "completed" });
		expect(next()).toEqual([["Arcane", null], ["Shutter Island", null], ["Drive", "Rainy weekend"]]);
		entries.updateEntry({ db }, arcane.entryId, { status: "dropped" }); // giving up on something doesn't hold up the rest
		expect(planPlaces(db).get(dark.entryId)).toEqual({ ready: false, soon: false, after: "Shutter Island", steps: 1, area: null });
		entries.updateEntry({ db }, shutter.entryId, { status: "completed" });
		expect(next()[0]).toEqual(["Dark Age", null]);
	});

	test("with little you could start, it goes on to whatever is fewest steps away", () => {
		const { db, add, put } = setup();
		const [first, left, deep, right] = ["First", "Left", "Deep", "Right"].map((t) => add(t));
		// First splits in two; Deep is further down the left side, so it's left of Right but later.
		put({
			nodes: [node("a", { entryId: first!.entryId }), node("b", { entryId: left!.entryId, x: -100, y: 200 }), node("c", { entryId: deep!.entryId, x: -100, y: 400 }), node("d", { entryId: right!.entryId, x: 100, y: 200 })],
			lines: [line("a", "b"), line("b", "c"), line("a", "d")],
		});
		expect(getHome(db).upNext.map((c) => [c.title, c.plan!.ready, c.plan!.after])).toEqual([["First", true, null], ["Left", false, "First"], ["Right", false, "First"]]);
		expect([first, left, right, deep].map((e) => planPlaces(db).get(e!.entryId)!.steps)).toEqual([0, 1, 1, 2]);
	});

	test("what goes with something never waits for it", () => {
		const { db, add, put } = setup();
		const [game, film] = [add("Cyberpunk 2077", "game"), add("Blade Runner", "movie")];
		put({ nodes: [node("a", { entryId: game.entryId }), node("b", { entryId: film.entryId })], lines: [line("a", "b", "", true)] });
		for (const e of [game, film]) expect(planPlaces(db).get(e.entryId)).toMatchObject({ ready: true, after: null });
	});

	test("an idea holds things up until it's ticked off", () => {
		const { db, add, put } = setup();
		const { entryId } = add("Dune");
		const board = (done: boolean) => ({ nodes: [node("a", { idea: "something short", done }), node("b", { entryId })], lines: [line("a", "b")] });
		put(board(false));
		expect(planPlaces(db).get(entryId)).toMatchObject({ ready: false, after: "something short" });
		put(board(true));
		expect(planPlaces(db).get(entryId)).toMatchObject({ ready: true, after: null });
	});

	test("Add to plan and its undo", () => {
		const { db, add } = setup();
		const { workId, entryId } = add("Dune");
		const ctx = { db, dataDir: "" };
		const on = changeIntent(ctx, { action: "plan", workId, on: true });
		if (!on.ok || !on.undo) throw Error("not added");
		expect(planPlaces(db).has(entryId)).toBe(true);
		changeBoard(db, on.undo);
		expect(planPlaces(db).has(entryId)).toBe(false);
		expect(changeIntent(ctx, { action: "plan", workId: "nothing", on: true }).ok).toBe(false);
	});
});

describe("an Up next from before the board", () => {
	const queued = [
		{ id: "dark", kind: "book", rank: 1, path: null },
		{ id: "light", kind: "book", rank: 2, path: null },
		{ id: "arcane", kind: "show", rank: 4, path: null },
		{ id: "x", kind: "movie", rank: 5, path: "Weekends" },
		{ id: "y", kind: "game", rank: 5, path: "Weekends" },
		{ id: "z", kind: "movie", rank: 6, path: "Weekends" },
	];

	test("each path becomes a tree, alternatives sit side by side, and a named path becomes an area", () => {
		const view = boardFromQueue(queued);
		const name = new Map(view.nodes.map((n) => [n.id, n.entryId]));
		expect(view.lines.map((l) => [name.get(l.a), name.get(l.b)])).toEqual([["dark", "light"], ["x", "z"], ["y", "z"]]);
		expect(view.bits.map((b) => [b.kind, b.text])).toEqual([["area", "Weekends"]]);
		expect(view.nodes.filter((n) => n.area).map((n) => n.entryId)).toEqual(["x", "y", "z"]);
		expect(new Set(view.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(6);
	});

	test("the migration carries it over and keeps everything else", () => {
		const db = openDatabase(":memory:");
		for (const m of MIGRATIONS.filter((m) => m.version <= 9)) {
			db.exec("PRAGMA foreign_keys = OFF");
			db.exec(m.sql);
			db.exec("PRAGMA foreign_keys = ON");
		}
		db.exec("CREATE TABLE schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL); INSERT INTO schema_version VALUES (9, '009_paths', 'then')");
		const add = (title: string, status: Status, rank: number | null) =>
			transaction(db, () => {
				const id = entries.insertEntry({ db }, insertManualWork(db, { title, kind: "book" }), { status });
				db.query("UPDATE entries SET queue_rank = ? WHERE id = ?").run(rank, id);
				return id;
			});
		const ids = [add("Dark Age", "backlog", 1), add("Light Bringer", "backlog", 2), add("Dune", "backlog", null), add("Iron Gold", "in_progress", null)];
		expect(migrate(db).applied).toEqual(["010_board", "011_queue_to_board", "012_board_sides", "013_stacks"]);
		expect(readBoard(db).nodes.map((n) => n.entryId)).toEqual([ids[0]!, ids[1]!]);
		expect(readBoard(db).lines).toHaveLength(1);
		expect(db.query("SELECT COUNT(*) AS n FROM entries").get()).toEqual({ n: 4 });
		expect(getHome(db).upNext.map((c) => [c.title, c.plan!.after])).toEqual([["Dark Age", null], ["Light Bringer", "Dark Age"]]);
	});
});
