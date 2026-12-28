import { describe, expect, test } from "bun:test";
import { Plan, type BoardNode } from "../src/shared/board";
import { Layout, type NodeState, type Rect } from "../src/ui/components/board/layout";

const node = (id: string, x = 0, y = 0): BoardNode => ({ id, entryId: id, idea: "", done: false, area: null, x, y });
/** "ab": a, then b. "a-b": they go together. */
function layout(nodes: BoardNode[], lines: string[], states: Record<string, NodeState> = {}) {
	const plan = new Plan({ nodes, lines: lines.map((l) => ({ a: l[0]!, b: l.at(-1)!, words: "", side: l.includes("-") })), bits: [] });
	return new Layout(plan, { state: (n) => states[n.id] ?? "later", shown: () => true, wordsHeight: () => 34, square: () => false, peek: () => 0, textSize: () => ({ w: 120, h: 26 }) });
}
const PLAIN = { size: null, nameX: null, nameY: null, nameW: null, points: null };
const overlap = (p: Rect, q: Rect) => Math.min(p.r, q.r) > Math.max(p.l, q.l) + 0.5 && Math.min(p.b, q.b) > Math.max(p.t, q.t) + 0.5;
const clear = (l: Layout) => {
	const boxes = l.visible().map((n) => l.box(n));
	return boxes.every((a, i) => boxes.slice(i + 1).every((b) => !overlap(a, b)));
};

describe("the board's layout", () => {
	test("taking a stack apart stands its titles in a column, and what follows makes way", () => {
		const l = layout([node("a", 0, 0), node("b", 0, 0), node("c", 0, 0), node("d", 0, 150)], ["ab", "bc", "cd"]);
		l.column(["a", "b", "c"]);
		expect(new Set(["a", "b", "c"].map((id) => l.node(id).x))).toEqual(new Set([0]));
		for (const [p, q] of ["ab", "bc", "cd"].map((s) => [s[0]!, s[1]!] as const)) expect(l.port(l.node(q), "in")[1]).toBeGreaterThan(l.port(l.node(p), "out")[1]);
		expect(clear(l)).toBe(true);
	});

	test("stacking several closes the gap they leave, and only what followed moves", () => {
		const l = layout([node("a", 0, 0), node("b", 0, 200), node("c", 0, 400), node("d", 0, 640), node("z", 500, 600)], ["ab", "bc", "cd"]);
		const gap = l.port(l.node("d"), "in")[1] - l.port(l.node("c"), "out")[1];
		const closeUp = l.closing(["a", "b", "c"]);
		l.plan.stack(["a", "b", "c"], "a", ["a", "b", "c"], "Three");
		closeUp();
		expect(l.node("a")).toMatchObject({ x: 0, y: 0 });
		expect(l.port(l.node("d"), "in")[1] - l.port(l.node("a"), "out")[1]).toBeCloseTo(gap, 5);
		expect(l.node("z")).toMatchObject({ x: 500, y: 600 });
	});

	test("Tidy puts a split in one row, centred between where it splits and joins", () => {
		const l = layout([node("a", 5, 0), node("b", 300, 20), node("c", 10, 90), node("d", -200, 40), node("e", 80, 10)], ["ab", "ac", "ad", "be", "ce", "de"]);
		l.tidy();
		const at = (id: string) => l.node(id);
		expect(new Set(["b", "c", "d"].map((id) => Math.round(at(id).y))).size).toBe(1);
		expect(at("d").x).toBeLessThan(at("c").x); // left to right as they were
		expect(at("c").x).toBeLessThan(at("b").x);
		expect(at("a").x).toBeCloseTo(at("c").x, 0);
		expect(at("e").x).toBeCloseTo(at("c").x, 0);
		expect(at("e").y).toBeGreaterThan(at("c").y);
		expect(clear(l)).toBe(true);
	});

	test("Tidy leaves separate trees where they are, and parts the ones that overlap", () => {
		const l = layout([node("a", 0), node("b", 1200, 500), node("c", 1230, 510)], []);
		l.tidy();
		expect(l.node("a")).toMatchObject({ x: 0, y: 0 });
		expect(l.node("b").x).toBeCloseTo(1200, 5);
		expect(clear(l)).toBe(true);
	});

	test("making room moves what's in the way, never what you just put down", () => {
		const l = layout([node("a", 0, 0), node("b", 20, 10), node("c", -30, 40)], []);
		l.makeRoom(new Set(["a"]));
		expect(l.node("a")).toMatchObject({ x: 0, y: 0 });
		expect(clear(l)).toBe(true);
	});

	test("something put on a line pushes what follows down", () => {
		const l = layout([node("a", 0, 0), node("b", 0, 200), node("c", 0, 400), node("n", 0, 190)], ["ab", "bc"]);
		l.putOnLine(l.node("n"), "a>b");
		expect([...l.plan.lines.keys()].sort()).toEqual(["a>n", "b>c", "n>b"]);
		expect(l.port(l.node("b"), "in")[1] - l.port(l.node("n"), "out")[1]).toBeGreaterThan(50);
		expect(l.node("c").y - l.node("b").y).toBe(200);
	});

	test("an area grows to hold what's in it, and takes in what's put inside", () => {
		const l = layout([node("a", 100, 100)], []);
		l.plan.bits.set("z", { id: "z", kind: "area", x: 60, y: 60, w: 120, h: 120, text: "December", ...PLAIN });
		l.belong();
		expect(l.node("a").area).toBe("z");
		// What comes next joins it too, unless it also follows something outside.
		l.plan.nodes.set("n", node("n", 100, 900)).set("b", node("b", 900, 100));
		l.plan.link("a", "n", "");
		l.seat(l.node("n"), true);
		expect(l.node("n").area).toBe("z");
		l.plan.link("b", "n", "");
		l.seat(l.node("n"), true);
		expect(l.node("n").area).toBeNull();
		l.hug();
		const [box, a] = [l.bitBox(l.plan.bits.get("z")!), l.box(l.node("a"))];
		expect(box.l < a.l && box.t < a.t && box.r > a.r && box.b > a.b).toBe(true);
	});

	test("an area's name sits on its edge until you move it, then stays put as the area grows", () => {
		const l = layout([node("a", 100, 100)], []);
		const z = { id: "z", kind: "area" as const, x: 0, y: 0, w: 220, h: 220, text: "December", ...PLAIN };
		l.plan.bits.set("z", z);
		l.belong();
		expect(l.nameBox(z)).toEqual({ l: 0, t: -30, r: 120, b: -4 });
		Object.assign(z, { nameX: 240, nameY: 80 });
		const was = l.nameBox(z);
		l.plan.nodes.set("b", { ...node("b", -300, -200), area: "z" });
		l.hug();
		expect(z.x).toBeLessThan(-300);
		expect(l.nameBox(z)).toEqual(was);
	});

	test("a name with covers above its area sits beside it", () => {
		const l = layout([node("a", 100, 100), node("b", 60, -70)], []);
		const z = { id: "z", kind: "area" as const, x: 0, y: 0, w: 220, h: 220, text: "December", ...PLAIN };
		l.plan.bits.set("z", z);
		l.belong();
		l.hug();
		expect(l.nameBox(z)).toMatchObject({ r: z.x - 18, t: z.y });
	});

	test("lines from the side use the sides that face each other", () => {
		const l = layout([node("a", 0, 0), node("b", 300, 40), node("c", 10, 400)], ["a-b", "a-c"]);
		expect(l.facing(l.node("a"), l.node("b"))).toEqual(["right", "left"]);
		expect(l.facing(l.node("b"), l.node("a"))).toEqual(["left", "right"]);
		expect(l.facing(l.node("a"), l.node("c"))).toEqual(["right", "right"]);
	});

	test("something added to the side of what's in an area goes past its edge, and the next goes under it", () => {
		const l = layout([node("a", 100, 100), node("b")], []);
		l.plan.bits.set("z", { id: "z", kind: "area", x: 0, y: 0, w: 220, h: 220, text: "", ...PLAIN });
		l.belong(["a"]);
		Object.assign(l.node("b"), l.spotBeside(l.node("a"), "right"));
		expect(l.box(l.node("b")).l).toBeGreaterThan(220);
		expect(l.node("b").y).toBe(100);
		l.plan.link("a", "b", "", true);
		const next = l.spotBeside(l.node("a"), "right");
		expect(next.x).toBe(l.node("b").x);
		expect(next.y).toBeGreaterThan(l.box(l.node("b")).b);
	});

	test("a spot off the side never lands on what's already there", () => {
		const chain = ["a", "b", "c", "d"].map((id, i) => node(id, 0, i * 230));
		const l = layout([...chain, node("s", 240, 230)], ["ab", "bc", "cd", "b-s"]);
		const at = l.spotBeside(l.node("s"), "left"); // back towards the chain it came from
		l.plan.nodes.set("n", { ...node("n"), ...at });
		expect(at.x).toBeGreaterThan(0);
		expect(clear(l)).toBe(true);
	});

	test("Tidy stands a side thread level beside what it came from, clear of the area around it", () => {
		const chain = ["a", "b", "c", "d"].map((id, i) => node(id, 0, i * 230));
		const l = layout([...chain, node("s", 90, 700), node("t", 95, 720), node("w", -400, 0)], ["ab", "bc", "cd", "b-s", "st", "w-a"]);
		l.plan.bits.set("z", { id: "z", kind: "area", x: -80, y: -100, w: 160, h: 960, text: "In order", ...PLAIN });
		l.tidy();
		const [area, s] = [l.plan.bits.get("z")!, l.node("s")];
		expect(s.y).toBeCloseTo(l.node("b").y, 5);
		expect(l.box(s).l).toBeGreaterThan(area.x + area.w!);
		expect(l.node("t").y).toBeGreaterThan(s.y);
		expect(l.node("w").x).toBeLessThan(l.node("a").x); // it was on the left
		expect(l.node("w").y).toBeCloseTo(l.node("a").y, 5);
		expect(clear(l)).toBe(true);
	});

	test("putting something on a side line pushes the far end along, with what hangs off it", () => {
		const l = layout([node("a", 0, 0), node("b", 150, 0), node("c", 150, 230), node("n", 75, 5)], ["a-b", "bc"]);
		l.putOnLine(l.node("n"), "a>b");
		expect([...l.plan.lines.values()].filter((x) => x.side).map((x) => x.a + x.b).sort()).toEqual(["an", "nb"]);
		expect(l.port(l.node("b"), "left")[0] - l.port(l.node("n"), "right")[0]).toBeGreaterThan(40);
		expect(l.node("c").x).toBe(l.node("b").x);
		expect(l.node("a").x).toBe(0);
	});
});
