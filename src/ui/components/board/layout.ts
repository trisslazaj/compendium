// Where things go on the Backlog's board: how big a cover is, where its dots are, making room, areas and
// Tidy. Works on a Plan and a few measurements from the window, and touches nothing on screen.
import type { BoardBit, BoardNode, Plan } from "../../../shared/board";

/** done: finished. now: in progress. next: could start. later: something before it isn't finished. */
export type NodeState = "now" | "next" | "later" | "done";
export type Point = [number, number];
/** The dots around a cover: a line down arrives at the top and leaves from the bottom; one that just joins two uses their sides. */
export type Port = "in" | "out" | "left" | "right";
export type Side = "left" | "right";
export const isSide = (p: Port): p is Side => p === "left" || p === "right";
/** Which way a line leaves each dot. */
export const AWAY: Record<Port, Point> = { in: [0, -1], out: [0, 1], left: [-1, 0], right: [1, 0] };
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
const SIDE_LINE = 60;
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
	/** How far the covers behind a stack's first one stick out on its right, as a share of its width. */
	peek(n: BoardNode): number;
	/** How much room some words on the board take up, or an area's name. */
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

	/** Where a line leaves ("out", under the words) or arrives ("in", above the cover), or joins on at a side. */
	port(n: BoardNode, side: Port, at: { x: number; y: number; w: number } = { x: n.x, y: n.y, w: this.width(n) }): Point {
		if (isSide(side)) return [at.x + AWAY[side][0] * (at.w / 2 + DOT + (side === "right" ? at.w * this.m.peek(n) : 0)), at.y];
		const half = (at.w * this.shape(n)) / 2;
		if (side === "in") return [at.x, at.y - half - DOT];
		return [at.x, at.y + half + (n.entryId ? this.m.wordsHeight(n.id) + 8 : 0) + DOT + 1];
	}

	/** The sides a line between two would use: the ones that face each other, or both right ones when one is above the other. */
	facing(a: BoardNode, b: BoardNode): [Side, Side] {
		const beside = (this.width(a) + this.width(b)) / 2 + 2 * DOT + 12;
		if (Math.abs(b.x - a.x) < beside) return ["right", "right"];
		return b.x > a.x ? ["right", "left"] : ["left", "right"];
	}

	/** A spot's whole footprint: cover, words and dots. */
	box(n: BoardNode): Rect {
		const w = this.width(n);
		const h = w * this.shape(n);
		const half = Math.max(w, n.entryId ? WORDS[this.m.state(n)] * 0.94 : 0) / 2;
		return { l: n.x - half, r: n.x + Math.max(half, w * (0.5 + this.m.peek(n))), t: n.y - h / 2 - 14, b: n.y + h / 2 + (n.entryId ? this.m.wordsHeight(n.id) + 8 : 0) + 20 };
	}

	bitBox(b: BoardBit): Rect {
		const size = b.kind === "text" ? this.m.textSize(b.id) : { w: b.w!, h: b.h! };
		return { l: b.x, t: b.y, r: b.x + size.w, b: b.y + size.h };
	}
	/** An area's name: where you put it, or sitting on the area's top edge. */
	nameBox(a: BoardBit): Rect {
		const { w, h } = this.m.textSize(a.id);
		const [l, t] = [a.x + (a.nameX ?? 0), a.y + (a.nameY ?? -h - 4)];
		return { l, t, r: l + w, b: t + h };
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

	/**
	 * A spot off to one side of `p`: level with it, or below or above when that's taken, never in anything's way.
	 * From inside an area it's past the edge if there's no room left in it, since what goes off to the side is its
	 * own thing.
	 */
	spotBeside(p: BoardNode, side: Side): { x: number; y: number } {
		const [dir] = AWAY[side];
		const there = this.plan.sides(p.id).map(this.node).filter((n) => this.m.shown(n) && this.facing(p, n)[0] === side && (n.x - p.x) * dir > 0);
		let x = this.port(p, side)[0] + dir * (SIDE_LINE + 20 + DOT + COVER.next / 2);
		const a = p.area ? this.plan.bits.get(p.area) : undefined;
		const edge = a && (dir > 0 ? a.x + a.w! : a.x);
		if (edge !== undefined && (edge - x) * dir <= 70) x = edge + dir * 96;
		// In line with what else hangs off this side, if nothing but this holds it.
		x = there.find((n) => !this.plan.parents(n.id).length && this.plan.sides(n.id).length === 1)?.x ?? x;
		const boxes = this.visible().map((n) => this.box(n));
		const free = (y: number) => !boxes.some((b) => touching({ l: x - 66, r: x + 66, t: y - 78, b: y + 126 }, b, 6));
		for (let step = there.length ? 1 : 0; step < 12; step++) for (const y of [p.y + step * 200, p.y - step * 200]) if (free(y)) return { x, y };
		return { x, y: p.y };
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

	/** What moves when `id` does, to keep its lines straight: what follows, and what hangs off the side of any of it. */
	private train(id: string, stay: string[] = []): Set<string> {
		const held = new Set(stay);
		for (const s of [id, ...stay]) for (const p of this.plan.reach(s, this.plan.parents)) held.add(p);
		const train = new Set([id]);
		for (const at of train)
			for (const next of [...this.plan.kids(at), ...this.plan.sides(at).filter((s) => !this.plan.parents(s).length)]) if (!held.has(next)) train.add(next);
		return train;
	}

	/** Puts a node in the middle of a line. What's on the far end moves away to leave room. */
	putOnLine(n: BoardNode, key: string) {
		const l = this.plan.lines.get(key)!;
		const [a, b] = [this.node(l.a), this.node(l.b)];
		this.plan.cut(key);
		this.plan.link(l.a, n.id, l.words, l.side);
		this.plan.link(n.id, l.b, "", l.side);
		if (!l.side) {
			n.y += Math.max(0, this.port(a, "out")[1] + LINE - this.port(n, "in")[1]);
			const push = this.port(n, "out")[1] + LINE - this.port(b, "in")[1];
			if (push > 0) for (const id of this.train(l.b)) this.node(id).y += push;
			return;
		}
		const [from, to] = this.facing(a, b);
		if (from === to) return;
		this.stepAside(n, a, from);
		const [dir] = AWAY[from];
		const push = (this.port(n, from)[0] - this.port(b, to)[0]) * dir + SIDE_LINE;
		if (push > 0) for (const id of this.train(l.b, [l.a, n.id])) this.node(id).x += push * dir;
	}
	/** Far enough to one side of `by` for the line between them to show. */
	stepAside(n: BoardNode, by: BoardNode, side: Side) {
		const [dir] = AWAY[side];
		n.x += dir * Math.max(0, (this.port(by, side)[0] - n.x) * dir + SIDE_LINE + DOT + this.width(n) / 2);
	}

	/** Far enough under `above` for its line to show. */
	dropBelow(n: BoardNode, above: BoardNode) {
		n.y += Math.max(0, this.port(above, "out")[1] + LINE - this.port(n, "in")[1]);
	}

	/** Call it before several become one at the first of them, and the answer after: what followed them moves up as near as it was. */
	closing(ids: string[]): () => void {
		const mine = new Set(ids);
		const after = ids.flatMap((id) => this.plan.kids(id).filter((k) => !mine.has(k)).map((k) => ({ k, gap: this.port(this.node(k), "in")[1] - this.port(this.node(id), "out")[1] })));
		return () => {
			const [keep] = ids;
			for (const { k, gap } of after) {
				if (!this.plan.linked(keep!, k)) continue;
				const over = this.port(this.node(k), "in")[1] - this.port(this.node(keep!), "out")[1] - Math.max(LINE, gap);
				if (over > 0) for (const id of this.train(k, [keep!])) this.node(id).y -= over;
			}
		};
	}

	/** One under another from the first of them. What follows the last moves down to leave room. */
	column(ids: string[]) {
		for (let i = 1; i < ids.length; i++) this.dropBelow(Object.assign(this.node(ids[i]!), { x: this.node(ids[0]!).x }), this.node(ids[i - 1]!));
		const last = ids.at(-1)!;
		for (const kid of this.plan.kids(last)) {
			const push = this.port(this.node(last), "out")[1] + LINE - this.port(this.node(kid), "in")[1];
			if (push > 0) for (const id of this.train(kid, ids)) this.node(id).y += push;
		}
	}

	/** Lines too short to see get some length, then anything overlapped steps aside by the shortest way out. */
	makeRoom(fixed: ReadonlySet<string> = new Set()) {
		const list = this.visible();
		for (let pass = 0; pass < 8; pass++) {
			let moved = false;
			for (const l of this.plan.lines.values()) {
				const [a, b] = [this.node(l.a), this.node(l.b)];
				if (!this.m.shown(a) || !this.m.shown(b) || fixed.has(l.b)) continue;
				if (l.side) {
					const [from, to] = this.facing(a, b);
					if (from === to || Math.abs(a.y - b.y) > 90) continue; // slanted or bent, there's plenty of it to see
					const [dir] = AWAY[from];
					const short = SIDE_LINE - (this.port(b, to)[0] - this.port(a, from)[0]) * dir;
					if (short <= 0.5) continue;
					for (const id of this.train(l.b, [l.a])) this.node(id).x += short * dir;
					moved = true;
					continue;
				}
				const need = l.words ? LINE_WITH_WORDS : LINE;
				const gap = this.port(b, "in")[1] - this.port(a, "out")[1];
				if (gap <= -70 || gap >= need - 0.5) continue; // well above its parent, it was put there on purpose
				for (const id of this.train(l.b)) this.node(id).y += need - gap;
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
		// Siblings, and two that go together, only ever shuffle sideways.
		const level = this.plan.parents(a.id).some((k) => this.plan.linked(k, b.id)) || this.plan.between(a.id, b.id)?.side;
		const axis = level || dx < dy ? "x" : "y";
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

	/** An area grows to keep what's in it. It only shrinks to fit (`fit`: all of them, or one) when you tidy, or stack what's in it. */
	hug(fit: boolean | string = false) {
		for (const a of this.plan.areas()) {
			const exact = fit === true || fit === a.id;
			const own = this.visible().filter((n) => n.area === a.id);
			if (!own.length) continue;
			const rest = exact ? this.within(a).map((b) => pad(this.bitBox(b), 14, 12, 12)) : [this.bitBox(a)];
			const all = around([this.hull(own), ...rest]);
			// Growing up or to the left, it leaves its name where you put it.
			if (!exact && a.nameX !== null) a.nameX += a.x - all.l;
			if (!exact && a.nameY !== null) a.nameY += a.y - all.t;
			Object.assign(a, { x: all.l, y: all.t, w: all.r - all.l, h: all.b - all.t });
		}
		this.seatNames();
	}
	/** A name with covers where it would sit goes beside its area instead, and stays there. One you've moved is yours. */
	private seatNames() {
		const covers = this.visible().map((n) => this.box(n));
		for (const a of this.plan.areas()) {
			if (a.nameX !== null || !a.text) continue;
			const at = this.nameBox(a);
			const w = at.r - at.l;
			const clear = (x: number, y: number) => !covers.some((c) => touching({ l: a.x + x, t: a.y + y, r: a.x + x + w, b: a.y + y + at.b - at.t }, c, 4));
			if (clear(0, at.t - a.y)) continue;
			const beside = [-w - 18, a.w! + 18].find((x) => clear(x, 0));
			if (beside !== undefined) Object.assign(a, { nameX: beside, nameY: 0 });
		}
	}
	/** The edge of an area around some covers. */
	private hull = (own: BoardNode[]) => pad(around(own.map((n) => this.box(n))), 20, 14, 10);

	// --- Tidy ----------------------------------------------------------------------------------

	/**
	 * Lines every tree up where it stands. What goes off to the side of something stands level beside it. Then
	 * whole webs move apart, only where they'd overlap.
	 */
	tidy() {
		this.belong();
		const carried = new Map(this.plan.areas().map((a) => [a.id, this.within(a)]));
		const trees = this.trees();
		for (const tree of trees) this.arrange(tree);
		// Trees sharing an area are one block: they stand together in it, and it moves as one.
		let blocks: { trees: string[][]; areas: string[] }[] = [];
		for (const ids of trees) {
			const areas = this.areasOf(ids);
			const shared = blocks.filter((b) => b.areas.some((a) => areas.includes(a)));
			blocks = blocks.filter((b) => !shared.includes(b));
			blocks.push({ trees: [...shared.flatMap((b) => b.trees), ids], areas: [...new Set([...shared.flatMap((b) => b.areas), ...areas])] });
		}
		const inside: Moving = { boxes: (ids) => ids.map((id) => this.box(this.node(id))), move: (ids, dx, dy) => this.shift(ids, dx, dy) };
		const whole: Moving = {
			boxes: (ids) => [...inside.boxes(ids), ...this.areasOf(ids).flatMap((id) => this.outline(this.plan.bits.get(id)!))],
			move: (ids, dx, dy) => {
				this.shift(ids, dx, dy);
				for (const b of new Set(this.areasOf(ids).flatMap((id) => carried.get(id) ?? []))) Object.assign(b, { x: b.x + dx, y: b.y + dy });
			},
		};
		for (const b of blocks) apart(this.sideBySide(b.trees, inside), 16, inside);
		apart(this.sideBySide(blocks.map((b) => b.trees.flat()), whole), TREE_GAP, whole);
		this.hug(true);
	}
	private shift(ids: string[], dx: number, dy: number) {
		for (const id of ids) Object.assign(this.node(id), { x: this.node(id).x + dx, y: this.node(id).y + dy });
	}
	private areasOf = (ids: string[]): string[] => [...new Set(ids.flatMap((id) => this.node(id).area ?? []))].filter((a) => this.plan.bits.has(a));
	/** Where an area will be once it fits what's in it, and its name. */
	private outline(a: BoardBit): Rect[] {
		const edge = this.hull(this.visible().filter((n) => n.area === a.id));
		const name = this.nameBox({ ...a, x: edge.l, y: edge.t });
		return [edge, name];
	}

	/** Brings groups with a line between their sides together, around the biggest of them. */
	private sideBySide(groups: string[][], m: Moving): string[][] {
		const home = new Map(groups.flatMap((ids) => ids.map((id) => [id, ids] as const)));
		const left = new Set([...groups].sort((a, b) => b.length - a.length));
		const webs: string[][] = [];
		for (const first of left) {
			left.delete(first);
			const web = [...first];
			for (const id of web)
				for (const other of this.plan.sides(id)) {
					const group = home.get(other);
					if (!group || !left.delete(group)) continue;
					this.standBeside(group, other, id, web, m);
					web.push(...group);
				}
			webs.push(web);
		}
		return webs;
	}
	/** Moves a group so `id` is level with `by`, on the side it was, and then out until it's clear of `placed`. */
	private standBeside(group: string[], id: string, by: string, placed: string[], m: Moving) {
		const [n, p] = [this.node(id), this.node(by)];
		const side: Side = n.x < p.x ? "left" : "right";
		const [dir] = AWAY[side];
		m.move(group, this.port(p, side)[0] + dir * (SIDE_LINE + 12 + DOT + this.width(n) / 2) - n.x, p.y - n.y);
		const taken = m.boxes(placed);
		for (let tries = 0; tries < 80; tries++) {
			const over = m.boxes(group).flatMap((r) => taken.filter((o) => touching(r, o, 16)).map((o) => (dir > 0 ? o.r - r.l : r.r - o.l) + 17));
			if (!over.length) return;
			m.move(group, dir * Math.max(...over), 0);
		}
	}

	/** Everything joined up by lines down, tree by tree, from left to right. */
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

/** How Tidy measures and moves some covers: alone, or with the areas around them. */
interface Moving {
	boxes(ids: string[]): Rect[];
	move(ids: string[], dx: number, dy: number): void;
}

const pad = (r: Rect, x: number, t: number, b: number): Rect => ({ l: r.l - x, t: r.t - t, r: r.r + x, b: r.b + b });
const touching = (a: Rect, b: Rect, gap: number) => a.l - gap < b.r && a.r + gap > b.l && a.t - gap < b.b && a.b + gap > b.t;

/** Moves groups to the right until none overlap, from left to right. */
function apart(groups: string[][], gap: number, m: Moving) {
	const placed: Rect[] = [];
	const size = (ids: string[]) => around(m.boxes(ids));
	for (const ids of [...groups].sort((a, b) => size(a).l - size(b).l)) {
		for (let tries = 0; tries < 60; tries++) {
			const me = size(ids);
			const hit = placed.find((o) => touching(me, o, gap));
			if (!hit) break;
			m.move(ids, hit.r + gap + 1 - me.l, 0);
		}
		placed.push(size(ids));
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
