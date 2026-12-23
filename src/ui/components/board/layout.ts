// Where things go on the Backlog's board: how big a cover is, where its dots are, making room, areas and
// Tidy. Works on a Plan and a few measurements from the window, and touches nothing on screen.
import type { BoardBit, BoardNode, Plan } from "../../../shared/board";

/** done: finished. now: in progress. next: could start. later: something before it isn't finished. */
export type NodeState = "now" | "next" | "later" | "done";
export type Point = [number, number];
export interface Rect {
	l: number;
	t: number;
	r: number;
	b: number;
}

/** Widths, in board units (CSS pixels at zoom 1): what you can act on is bigger than what's waiting. */
const COVER: Record<NodeState, number> = { now: 104, next: 86, later: 64, done: 46 };
export const WORDS: Record<NodeState, number> = { now: 172, next: 142, later: 116, done: 96 };
const EMPTY = 64;
const IDEA = 76;

/** From a cover to its dots, and the shortest a line gets. */
const DOT = 11;
const LINE = 56;
const LINE_WITH_WORDS = 70;
/** Between two trees after Tidy. */
const TREE_GAP = 60;

/** What only the window knows. */
export interface Measures {
	state(n: BoardNode): NodeState;
	/** False for a finished title while those are hidden. */
	shown(n: BoardNode): boolean;
	/** How tall the words under a cover are. */
	wordsHeight(id: string): number;
	square(n: BoardNode): boolean;
	/** How big some words on the board are at zoom 1. */
	textSize(id: string): { w: number; h: number };
}

export const around = (rects: Rect[]): Rect => ({
	l: Math.min(...rects.map((r) => r.l)),
	t: Math.min(...rects.map((r) => r.t)),
	r: Math.max(...rects.map((r) => r.r)),
	b: Math.max(...rects.map((r) => r.b)),
});
const inside = (a: BoardBit, x: number, y: number) => x > a.x && x < a.x + a.w! && y > a.y && y < a.y + a.h!;
const mean = (list: number[]) => list.reduce((sum, v) => sum + v, 0) / list.length;

export class Layout {
	constructor(
		public plan: Plan,
		private readonly m: Measures,
	) {}

	// --- sizes -----------------------------------------------------------------------------

	node = (id: string): BoardNode => this.plan.nodes.get(id)!;
	visible = (): BoardNode[] => [...this.plan.nodes.values()].filter(this.m.shown);
	/** Neighbours that are on show. */
	parents = (id: string) => this.plan.parents(id).filter((i) => this.m.shown(this.node(i)));
	kids = (id: string) => this.plan.kids(id).filter((i) => this.m.shown(this.node(i)));

	width = (n: BoardNode) => (n.entryId ? COVER[this.m.state(n)] : n.idea ? (n.done ? EMPTY : IDEA) : EMPTY);
	shape = (n: BoardNode) => (this.m.square(n) ? 1 : 1.5);

	/** Where a line leaves ("out", under the words) or arrives ("in", above the cover). */
	port(n: BoardNode, side: "in" | "out", at: { x: number; y: number; w: number } = { x: n.x, y: n.y, w: this.width(n) }): Point {
		const half = (at.w * this.shape(n)) / 2;
		if (side === "in") return [at.x, at.y - half - DOT];
		return [at.x, at.y + half + (n.entryId ? this.m.wordsHeight(n.id) + 8 : 0) + DOT + 1];
	}

	/** A spot's whole footprint: cover, words and dots. */
	box(n: BoardNode): Rect {
		const w = this.width(n);
		const h = w * this.shape(n);
		const half = Math.max(w, n.entryId ? WORDS[this.m.state(n)] * 0.94 : 0) / 2;
		return { l: n.x - half, r: n.x + half, t: n.y - h / 2 - 14, b: n.y + h / 2 + (n.entryId ? this.m.wordsHeight(n.id) + 8 : 0) + 20 };
	}

	/** `scale` is how much bigger words are drawn when you're far out. */
	bitBox(b: BoardBit, scale = 1): Rect {
		const size = b.w === null ? this.m.textSize(b.id) : null;
		return { l: b.x, t: b.y, r: b.x + (b.w ?? size!.w * scale), b: b.y + (b.h ?? size!.h * scale) };
	}

	// --- finding a place ---------------------------------------------------------------------

	/** A spot after `p`: beside what already follows it, which shuffles over to stay centred. */
	spotAfter(p: BoardNode): { x: number; y: number } {
		const gap = 146;
		const [x, y] = this.port(p, "out");
		const kids = this.kids(p.id).map(this.node);
		if (!kids.length) return { x, y: y + 130 };
		const last = kids.reduce((a, b) => (b.x > a.x ? b : a));
		const at = { x: last.x + gap, y: last.y };
		if (kids.every((k) => this.plan.parents(k.id).length === 1)) {
			for (const id of new Set(kids.flatMap((k) => [k.id, ...this.plan.reach(k.id)]))) this.node(id).x -= gap / 2;
			at.x -= gap / 2;
		}
		return at;
	}

	/** Under the middle of several, where they'd come together. */
	meet(ids: string[]): { x: number; y: number } {
		const outs = ids.map((id) => this.port(this.node(id), "out"));
		const x = mean(outs.map((p) => p[0]));
		const y = Math.max(...outs.map((p) => p[1])) + 136;
		const taken = (at: number) =>
			this.visible().some((n) => {
				const b = this.box(n);
				return at + 44 > b.l && at - 44 < b.r && y + 62 > b.t && y - 62 < b.b;
			});
		for (let d = 0; d <= 450; d += 90) for (const side of [d, -d]) if (!taken(x + side)) return { x: x + side, y };
		return { x, y };
	}

	/** Puts a node in the middle of a line. What follows moves down to leave room. */
	putOnLine(n: BoardNode, key: string) {
		const l = this.plan.lines.get(key)!;
		this.plan.cut(key);
		this.plan.link(l.a, n.id, l.words);
		this.plan.link(n.id, l.b);
		n.y += Math.max(0, this.port(this.node(l.a), "out")[1] + LINE - this.port(n, "in")[1]);
		const push = this.port(n, "out")[1] + LINE - this.port(this.node(l.b), "in")[1];
		if (push > 0) for (const id of [l.b, ...this.plan.reach(l.b)]) this.node(id).y += push;
	}

	/** Far enough under `above` for its line to show. */
	dropBelow(n: BoardNode, above: BoardNode) {
		n.y += Math.max(0, this.port(above, "out")[1] + LINE - this.port(n, "in")[1]);
	}

	/** Lines too short to see get some length, then anything overlapped steps aside by the shortest way out. */
	makeRoom(fixed: ReadonlySet<string> = new Set()) {
		const list = this.visible();
		for (let pass = 0; pass < 8; pass++) {
			let moved = false;
			for (const l of this.plan.lines.values()) {
				const [a, b] = [this.node(l.a), this.node(l.b)];
				if (!this.m.shown(a) || !this.m.shown(b) || fixed.has(l.b)) continue;
				const need = l.words ? LINE_WITH_WORDS : LINE;
				const gap = this.port(b, "in")[1] - this.port(a, "out")[1];
				if (gap <= -70 || gap >= need - 0.5) continue; // well above its parent, it was put there on purpose
				for (const id of [l.b, ...this.plan.reach(l.b)]) this.node(id).y += need - gap;
				moved = true;
			}
			if (!moved) break;
		}
		for (let pass = 0; pass < 60; pass++) {
			let moved = false;
			for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) moved = this.partTwo(list[i]!, list[j]!, fixed) || moved;
			if (!moved) break;
		}
	}

	private partTwo(a: BoardNode, b: BoardNode, fixed: ReadonlySet<string>): boolean {
		const [p, q] = [this.box(a), this.box(b)];
		const dx = Math.min(p.r, q.r) - Math.max(p.l, q.l) + 10;
		const dy = Math.min(p.b, q.b) - Math.max(p.t, q.t) + 6;
		const [holdA, holdB] = [fixed.has(a.id), fixed.has(b.id)];
		if (dx <= 0.5 || dy <= 0.5 || (holdA && holdB)) return false;
		const share = holdA ? 0 : holdB ? 1 : 0.5;
		const siblings = this.plan.parents(a.id).some((k) => this.plan.linked(k, b.id)); // they only ever shuffle sideways
		const axis = siblings || dx < dy ? "x" : "y";
		const by = (axis === "x" ? dx : dy) * (a[axis] <= b[axis] ? -1 : 1);
		a[axis] += by * share;
		b[axis] -= by * (1 - share);
		return true;
	}

	// --- areas -------------------------------------------------------------------------------

	/** The smallest area over a point. */
	areaAt = (x: number, y: number): BoardBit | undefined =>
		this.plan
			.areas()
			.filter((a) => inside(a, x, y))
			.sort((a, b) => a.w! * a.h! - b.w! * b.h!)[0];

	/** The words, drawings and smaller areas in an area. */
	within = (a: BoardBit): BoardBit[] =>
		[...this.plan.bits.values()].filter((b) => {
			const q = this.bitBox(b);
			return b !== a && inside(a, (q.l + q.r) / 2, (q.t + q.b) / 2) && !(b.kind === "area" && b.w! * b.h! >= a.w! * a.h!);
		});

	/** Whatever sits inside an area is in it. */
	belong(ids: Iterable<string> = this.plan.nodes.keys()) {
		for (const id of ids) {
			const n = this.plan.nodes.get(id);
			if (n) n.area = this.areaAt(n.x, n.y)?.id ?? null;
		}
	}

	/** Something new also joins the area of what it hangs off, if they all share one. */
	seat(n: BoardNode, withFamily: boolean) {
		const areas = new Set(withFamily ? [...this.plan.parents(n.id), ...this.plan.kids(n.id)].map((id) => this.node(id).area) : []);
		const shared = areas.size === 1 ? [...areas][0]! : null;
		n.area = this.areaAt(n.x, n.y)?.id ?? (shared && this.plan.bits.has(shared) ? shared : null);
	}

	/** An area grows to keep what's in it. It only shrinks to fit (`exact`) when you tidy. */
	hug(exact = false) {
		for (const a of this.plan.areas()) {
			const own = this.visible().filter((n) => n.area === a.id);
			if (!own.length) continue;
			const pad = (r: Rect, x: number, t: number, b: number): Rect => ({ l: r.l - x, t: r.t - t, r: r.r + x, b: r.b + b });
			const rest = exact ? this.within(a).map((b) => pad(this.bitBox(b, 1.7), 14, 12, 12)) : [this.bitBox(a)];
			const all = around([pad(around(own.map((n) => this.box(n))), 20, 14, 10), ...rest]);
			Object.assign(a, { x: all.l, y: all.t, w: all.r - all.l, h: all.b - all.t });
		}
	}

	// --- Tidy ----------------------------------------------------------------------------------

	/** Lines every tree up where it stands, then moves whole trees apart only where they'd overlap. */
	tidy() {
		this.belong();
		const carried = new Map(this.plan.areas().map((a) => [a.id, this.within(a)]));
		const trees = this.trees();
		for (const tree of trees) this.arrange(tree);

		const footprint = (ids: string[]) => around(ids.map((id) => this.box(this.node(id))));
		const apart = (list: { ids: string[]; area: string | null }[], gap: number) => {
			const placed: typeof list = [];
			for (const g of [...list].sort((a, b) => footprint(a.ids).l - footprint(b.ids).l)) {
				for (let tries = 0; tries < 60; tries++) {
					const me = footprint(g.ids);
					const hit = placed.map((o) => footprint(o.ids)).find((o) => me.l - gap < o.r && me.r + gap > o.l && me.t - gap < o.b && me.b + gap > o.t);
					if (!hit) break;
					const dx = hit.r + gap + 1 - me.l;
					for (const id of g.ids) this.node(id).x += dx;
					for (const b of (g.area && carried.get(g.area)) || []) b.x += dx;
				}
				placed.push(g);
			}
		};
		// Trees sharing an area move as one.
		const groups = new Map<string, { ids: string[]; area: string | null; trees: { ids: string[]; area: null }[] }>();
		for (const ids of trees) {
			const area = ids.map((id) => this.node(id).area).find((a) => a && this.plan.bits.has(a)) ?? null;
			const key = area ?? ids[0]!;
			const group = groups.get(key) ?? { ids: [], area, trees: [] };
			group.ids.push(...ids);
			group.trees.push({ ids, area: null });
			groups.set(key, group);
		}
		for (const g of groups.values()) apart(g.trees, 16);
		apart([...groups.values()], TREE_GAP);
		this.hug(true);
	}

	/** Everything joined up by lines, tree by tree, from left to right. */
	private trees(): string[][] {
		const seen = new Set<string>();
		const trees: string[][] = [];
		for (const { id } of this.visible()) {
			if (seen.has(id)) continue;
			const tree = [...this.plan.reach(id, (i) => [...this.parents(i), ...this.kids(i)]).add(id)];
			for (const i of tree) seen.add(i);
			trees.push(tree);
		}
		const left = (ids: string[]) => Math.min(...ids.map((id) => this.node(id).x));
		return trees.sort((a, b) => left(a) - left(b));
	}

	/** One tree in rows by how far along things are, each as near under its parents as the row allows. */
	private arrange(tree: string[]) {
		const was = around(tree.map((id) => this.box(this.node(id))));
		const startX = new Map(tree.map((id) => [id, this.node(id).x]));
		const depths = new Map<string, number>();
		const depth = (id: string): number => {
			if (!depths.has(id)) depths.set(id, Math.max(-1, ...this.parents(id).map(depth)) + 1);
			return depths.get(id)!;
		};
		tree.forEach(depth);
		// A loose start sits just above what it leads to, not at the very top.
		for (const id of tree) if (!this.parents(id).length && this.kids(id).length) depths.set(id, Math.min(...this.kids(id).map(depth)) - 1);

		const rows: string[][] = [];
		for (const id of tree) (rows[depth(id)] ??= []).push(id);
		for (const row of rows) row.sort((a, b) => startX.get(a)! - startX.get(b)!);

		const halfWidth = new Map(tree.map((id) => [id, (this.box(this.node(id)).r - this.box(this.node(id)).l) / 2]));
		const x = new Map<string, number>();
		const place = (row: string[], want: number[]) => {
			const gaps = row.slice(1).map((id, i) => halfWidth.get(row[i]!)! + halfWidth.get(id)! + 16);
			inOrder(want, gaps).forEach((v, i) => x.set(row[i]!, v));
		};
		for (const row of rows) place(row, row.map((_, i) => (i - (row.length - 1) / 2) * 150));
		for (let sweep = 0; sweep < 40; sweep++) {
			const up = sweep % 2 === 1;
			for (const row of up ? [...rows].reverse() : rows) {
				const pulled = (id: string) => {
					const near = up ? this.kids(id) : this.parents(id);
					return near.length ? mean(near.map((i) => x.get(i)!)) : x.get(id)!;
				};
				if (sweep < 12) {
					const to = new Map(row.map((id) => [id, pulled(id)]));
					row.sort((a, b) => to.get(a)! - to.get(b)!); // fewer crossings
				}
				place(row, row.map(pulled));
			}
		}

		const left = Math.min(...tree.map((id) => x.get(id)! - halfWidth.get(id)!));
		const right = Math.max(...tree.map((id) => x.get(id)! + halfWidth.get(id)!));
		const shift = (was.l + was.r) / 2 - (left + right) / 2;
		let top = was.t;
		for (const row of rows) {
			let tallest = 0;
			for (const id of row) {
				const n = this.node(id);
				const box = this.box(n);
				tallest = Math.max(tallest, box.b - box.t);
				n.x = x.get(id)! + shift;
				n.y += top - box.t;
			}
			top += tallest + 62;
		}
	}
}

/** The nearest places to `want` that keep their order and at least these gaps (pool adjacent violators). */
function inOrder(want: number[], gaps: number[]): number[] {
	const offset = [0];
	gaps.forEach((g, i) => offset.push(offset[i]! + g));
	const pools: { sum: number; n: number }[] = [];
	want.forEach((v, i) => {
		pools.push({ sum: v - offset[i]!, n: 1 });
		while (pools.length > 1 && pools.at(-2)!.sum / pools.at(-2)!.n > pools.at(-1)!.sum / pools.at(-1)!.n) {
			const last = pools.pop()!;
			pools.at(-1)!.sum += last.sum;
			pools.at(-1)!.n += last.n;
		}
	});
	return pools.flatMap((p) => Array<number>(p.n).fill(p.sum / p.n)).map((v, i) => v + offset[i]!);
}
