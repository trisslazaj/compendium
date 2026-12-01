// Where every note sits on the Commonplace's map (docs/SPEC.md, "Commonplace", The map). Pure and
// deterministic, so tests can check it and the map looks the same every time it opens.
//
// Notes you've related make threads. Each thread is laid out on its own (springs along the
// relations, a little repulsion, then the cards pushed apart as rectangles), and the threads are
// packed in rows, the biggest first. Notes related to nothing wait underneath in a plain grid, in
// the wall's order (newest first). Every card is the same size, so nothing here needs measuring.

import type { Bounds } from "./camera";
import { separateBoxes, simulate, type Body, type Spring } from "./forces";

/** A note on the map: an index card, every one the same size (map units: CSS pixels at zoom 1). */
export const CARD_W = 212;
export const CARD_H = 132;

/** Between cards in the grid, and the least between any two cards anywhere. */
const GAP = 26;
/** Between two related cards: room for the line that joins them to be seen. */
const THREAD_GAP = 60;
/** Between one thread and the next. */
const BLOCK_GAP = 110;
/** Between the threads and the grid under them (its heading sits in this). */
const SHELF_GAP = 120;
/** The grid's width in cards: six read comfortably in a window of ordinary width. */
export const SHELF_COLUMNS = 6;

export interface NoteMapLayout {
	/** Card centres, by note index. */
	x: number[];
	y: number[];
	/** Which thread each note is in (an index into `threads`); -1 for a note on its own. */
	thread: number[];
	/** Groups of notes joined by relations, the biggest first; each lists its notes' indices. */
	threads: { members: number[]; bounds: Bounds }[];
	/** The grid of notes related to nothing, and how many it holds; null when there are none. */
	shelf: { bounds: Bounds; count: number } | null;
	/** Everything. */
	bounds: Bounds;
}

const boxAround = (xs: number[], ys: number[], members: Iterable<number>): Bounds => {
	const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
	for (const i of members) {
		b.minX = Math.min(b.minX, xs[i]! - CARD_W / 2);
		b.maxX = Math.max(b.maxX, xs[i]! + CARD_W / 2);
		b.minY = Math.min(b.minY, ys[i]! - CARD_H / 2);
		b.maxY = Math.max(b.maxY, ys[i]! + CARD_H / 2);
	}
	return b;
};

/**
 * One thread on its own, as offsets from its top left corner. Two notes sit side by side. More start
 * as a tree spread around the most related note (each branch gets a slice of the circle as wide as
 * it has ends, so branches don't cross), and a small simulation then settles them. Nothing in it is
 * random, so the same thread always comes out the same.
 */
function layoutThread(members: number[], adj: number[][]): { x: number[]; y: number[]; w: number; h: number } {
	const n = members.length;
	let x: number[];
	let y: number[];
	if (n === 2) {
		x = [0, CARD_W + THREAD_GAP];
		y = [0, 0];
	} else {
		const local = new Map(members.map((m, i) => [m, i]));
		// The tree: outward from the most related note, breadth first (a relation that closes a loop
		// isn't a branch; its spring still pulls its two notes together below).
		const start = members.reduce((best, m) => (adj[m]!.length > adj[best]!.length ? m : best), members[0]!);
		const order = [start];
		const depth = new Map([[start, 0]]);
		const kids = new Map<number, number[]>();
		for (let q = 0; q < order.length; q++) {
			const at = order[q]!;
			for (const next of adj[at]!) {
				if (depth.has(next)) continue;
				depth.set(next, depth.get(at)! + 1);
				kids.set(at, [...(kids.get(at) ?? []), next]);
				order.push(next);
			}
		}
		const ends = new Map<number, number>();
		for (let q = order.length - 1; q >= 0; q--) {
			const m = order[q]!;
			ends.set(m, Math.max(1, (kids.get(m) ?? []).reduce((sum, k) => sum + ends.get(k)!, 0)));
		}
		// The simulation works with discs, so it runs where a card and its gap are as wide as they are
		// tall; x is stretched back afterwards.
		const side = CARD_H + THREAD_GAP;
		const stretch = (CARD_W + THREAD_GAP) / side;
		const bodies: Body[] = members.map(() => ({ x: 0, y: 0, vx: 0, vy: 0, r: side / 2 }));
		const place = (m: number, from: number, to: number) => {
			const b = bodies[local.get(m)!]!;
			const d = depth.get(m)!;
			const mid = (from + to) / 2;
			b.x = Math.cos(mid) * d * side * 1.1;
			b.y = Math.sin(mid) * d * side * 1.1;
			let a = from;
			for (const k of kids.get(m) ?? []) {
				const slice = ((to - from) * ends.get(k)!) / ends.get(m)!;
				place(k, a, a + slice);
				a += slice;
			}
		};
		// The first branch points right: the circle starts half a slice above the x axis.
		const first = kids.get(start)?.[0];
		const turn = first === undefined ? 0 : -(Math.PI * ends.get(first)!) / ends.get(start)!;
		place(start, turn, turn + 2 * Math.PI);
		const springs: Spring[] = [];
		for (const m of members) for (const other of adj[m]!) if (m < other) springs.push({ a: local.get(m)!, b: local.get(other)!, len: side * 1.05, k: 0.8 });
		simulate(bodies, springs, { ticks: 240, charge: 9, gravity: 0.05, gravityRatio: 1.4, pad: 0 });
		x = bodies.map((b) => b.x * stretch);
		y = bodies.map((b) => b.y);
		separateBoxes(
			x,
			y,
			members.map(() => CARD_W / 2),
			members.map(() => CARD_H / 2),
			GAP,
		);
	}
	const minX = Math.min(...x);
	const minY = Math.min(...y);
	x = x.map((v) => Math.round(v - minX));
	y = y.map((v) => Math.round(v - minY));
	return { x, y, w: Math.max(...x) + CARD_W, h: Math.max(...y) + CARD_H };
}

/**
 * Lays out `count` notes (in the wall's order) and the relations between them, as pairs of note
 * indices. The map is centred on x = 0 and starts at y = 0.
 */
export function layoutNoteMap(count: number, relations: readonly (readonly [number, number])[]): NoteMapLayout {
	const adj: number[][] = Array.from({ length: count }, () => []);
	const root = Array.from({ length: count }, (_, i) => i);
	const find = (i: number): number => {
		while (root[i] !== i) {
			root[i] = root[root[i]!]!;
			i = root[i]!;
		}
		return i;
	};
	for (const [a, b] of relations) {
		if (a === b || a < 0 || b < 0 || a >= count || b >= count || adj[a]!.includes(b)) continue;
		adj[a]!.push(b);
		adj[b]!.push(a);
		const ra = find(a);
		const rb = find(b);
		if (ra !== rb) root[Math.max(ra, rb)] = Math.min(ra, rb);
	}
	const groups = new Map<number, number[]>();
	const loose: number[] = [];
	for (let i = 0; i < count; i++) {
		if (!adj[i]!.length) {
			loose.push(i);
			continue;
		}
		const r = find(i);
		const g = groups.get(r);
		if (g) g.push(i);
		else groups.set(r, [i]);
	}
	// The biggest thread first; between equals, the one holding the newest note.
	const memberLists = [...groups.values()].sort((p, q) => q.length - p.length || p[0]! - q[0]!);

	const x = new Array<number>(count).fill(0);
	const y = new Array<number>(count).fill(0);
	const thread = new Array<number>(count).fill(-1);
	const shelfW = SHELF_COLUMNS * (CARD_W + GAP) - GAP;

	// Threads in rows, each row centred, each thread centred in its row's height.
	const blocks = memberLists.map((members) => ({ members, ...layoutThread(members, adj) }));
	const area = blocks.reduce((sum, b) => sum + (b.w + BLOCK_GAP) * (b.h + BLOCK_GAP), 0);
	const rowMax = Math.max(shelfW, Math.sqrt(area * 1.7), ...blocks.map((b) => b.w));
	const rows: { blocks: typeof blocks; w: number; h: number }[] = [];
	for (const b of blocks) {
		const row = rows[rows.length - 1];
		if (row && row.w + BLOCK_GAP + b.w <= rowMax) {
			row.blocks.push(b);
			row.w += BLOCK_GAP + b.w;
			row.h = Math.max(row.h, b.h);
		} else rows.push({ blocks: [b], w: b.w, h: b.h });
	}
	const threads: NoteMapLayout["threads"] = [];
	let top = 0;
	for (const row of rows) {
		let left = -row.w / 2;
		for (const b of row.blocks) {
			const dy = top + (row.h - b.h) / 2;
			b.members.forEach((m, i) => {
				x[m] = Math.round(left + b.x[i]! + CARD_W / 2);
				y[m] = Math.round(dy + b.y[i]! + CARD_H / 2);
				thread[m] = threads.length;
			});
			threads.push({ members: b.members, bounds: boxAround(x, y, b.members) });
			left += b.w + BLOCK_GAP;
		}
		top += row.h + BLOCK_GAP;
	}

	// The rest, in a grid underneath.
	let shelf: NoteMapLayout["shelf"] = null;
	if (loose.length) {
		const shelfTop = rows.length ? top - BLOCK_GAP + SHELF_GAP : 0;
		loose.forEach((m, i) => {
			x[m] = -shelfW / 2 + CARD_W / 2 + (i % SHELF_COLUMNS) * (CARD_W + GAP);
			y[m] = shelfTop + CARD_H / 2 + Math.floor(i / SHELF_COLUMNS) * (CARD_H + GAP);
		});
		shelf = { bounds: boxAround(x, y, loose), count: loose.length };
	}

	const bounds = count ? boxAround(x, y, x.keys()) : { minX: -shelfW / 2, minY: 0, maxX: shelfW / 2, maxY: CARD_H };
	return { x, y, thread, threads, shelf, bounds };
}

export type Dir = "left" | "right" | "up" | "down";
const DIR_VEC: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/**
 * The note to hop to from `from` with an arrow key: the nearest one roughly in that direction
 * (within 60° of it), where straight ahead beats off to the side, and a note related to `from`
 * counts as nearer, so the arrows tend to walk along a thread. -1 when there's none that way.
 */
export function nearestInDirection(xs: ArrayLike<number>, ys: ArrayLike<number>, from: number, dir: Dir, related?: ReadonlySet<number>): number {
	const [dx, dy] = DIR_VEC[dir];
	let best = -1;
	let bestScore = Infinity;
	for (let i = 0; i < xs.length; i++) {
		if (i === from) continue;
		const vx = xs[i]! - xs[from]!;
		const vy = ys[i]! - ys[from]!;
		const along = vx * dx + vy * dy;
		if (along <= 1) continue;
		const across = Math.abs(vx * dy - vy * dx);
		if (across > along * 1.75) continue; // outside ±60°
		const score = (along + across * 2.2) * (related?.has(i) ? 0.55 : 1);
		if (score < bestScore) {
			bestScore = score;
			best = i;
		}
	}
	return best;
}

/** Lower case, accents off: how the map matches what's typed in "Search notes" against a note's words. */
export const fold = (s: string) =>
	s
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase();
