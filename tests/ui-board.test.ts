import { describe, expect, test } from "bun:test";
import { Plan, type BoardNode } from "../src/shared/board";
import { Layout, type NodeState, type Rect } from "../src/ui/components/board/layout";

const node = (id: string, x = 0, y = 0): BoardNode => ({ id, entryId: id, idea: "", done: false, area: null, x, y });
function layout(nodes: BoardNode[], lines: string[], states: Record<string, NodeState> = {}) {
	const plan = new Plan({ nodes, lines: lines.map((l) => ({ a: l[0]!, b: l[1]!, words: "" })), bits: [] });
	return new Layout(plan, { state: (n) => states[n.id] ?? "later", shown: () => true, wordsHeight: () => 34, square: () => false, textSize: () => ({ w: 120, h: 26 }) });
}
const overlap = (p: Rect, q: Rect) => Math.min(p.r, q.r) > Math.max(p.l, q.l) + 0.5 && Math.min(p.b, q.b) > Math.max(p.t, q.t) + 0.5;
const clear = (l: Layout) => {
	const boxes = l.visible().map((n) => l.box(n));
	return boxes.every((a, i) => boxes.slice(i + 1).every((b) => !overlap(a, b)));
};

describe("the board's layout", () => {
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
		l.plan.bits.set("z", { id: "z", kind: "area", x: 60, y: 60, w: 120, h: 120, text: "December", big: false, points: null });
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
});
