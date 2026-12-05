// Where every note sits on the Commonplace's map (docs/SPEC.md, "Commonplace", The map). Pure and
// deterministic, so tests can check it and the map looks the same every time it opens.
//
// A card is as big as what it says: its width comes from how much there is to read (noteShape), its
// height from the window, which measures the card once it's drawn. Notes you've related make
// threads. Each thread is laid out on its own (springs along the relations, a little repulsion,
// then the cards pushed apart as rectangles). Then everything is gathered into one cluster: the
// threads in the middle, the biggest first, and the notes related to nothing packed around them in
// the list's order, each in the nearest free place walking a spiral out from the centre. A thread
// keeps a margin around its cards and along its lines, so what's beside it doesn't read as part of
// it, and nothing sits on a line.

import type { Bounds } from "./camera";
import { separateBoxes, simulate, type Body, type Spring } from "./forces";

export interface Size {
	w: number;
	h: number;
}

// --- how big a note's card is ---------------------------------------------------------------------

/** The four widths a card comes in (map units: CSS pixels at zoom 1), by how much the note says. */
export const CARD_WIDTHS = [168, 204, 240, 276] as const;

export interface NoteShape {
	width: number;
	/** A few words only: set larger, like the wall's short notes. */
	big: boolean;
	/** The picture's height on the card; 0 without one. */
	picture: number;
	/** The most lines of words the card shows. */
	lines: number;
}

/**
 * A card's width, type size and picture height, from the note alone. A line break counts as most of
 * a line, so a short list isn't squeezed into the narrowest card.
 */
export function noteShape(note: { body: string; image: { width: number; height: number } | null }): NoteShape {
	const text = note.body.trim();
	const weight = text.length + 26 * (text.split("\n").length - 1);
	if (note.image) {
		const width = text ? CARD_WIDTHS[2] : CARD_WIDTHS[1];
		const ratio = Math.min(1.15, Math.max(0.5, note.image.height / Math.max(1, note.image.width)));
		return { width, big: false, picture: Math.round(width * ratio), lines: 3 };
	}
	if (weight <= 36) return { width: CARD_WIDTHS[0], big: true, picture: 0, lines: 3 };
	if (weight <= 110) return { width: CARD_WIDTHS[1], big: false, picture: 0, lines: 6 };
	if (weight <= 240) return { width: CARD_WIDTHS[2], big: false, picture: 0, lines: 9 };
	return { width: CARD_WIDTHS[3], big: false, picture: 0, lines: 11 };
}

/** How wide a collapsed card can be: its first words on one line, cut where this runs out. */
export const MINI_MAX_WIDTH = 224;
export const MINI_HEIGHT = 30;

/** A collapsed card's size before it has been measured: a line as long as its first words, up to the most it can be. */
export function guessMini(note: { body: string }): Size {
	const first = note.body.trim().split("\n")[0] ?? "";
	return { w: Math.round(Math.min(MINI_MAX_WIDTH, 44 + Math.max(4, first.length) * 6.2)), h: MINI_HEIGHT };
}

/** A card's height before it has been measured: near enough to lay the map out once without it. */
export function guessHeight(note: { body: string }, shape: NoteShape): number {
	const text = note.body.trim();
	const perLine = (shape.width - 26) / (shape.big ? 7 : 5.9);
	const lines = text ? Math.min(shape.lines, text.split("\n").reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / perLine)), 0)) : 0;
	return shape.picture + (lines ? 11 + lines * (shape.big ? 20 : 17) + 4 : 0) + 27;
}

// --- where they go --------------------------------------------------------------------------------

/** The least between any two cards. */
const GAP = 24;
/** Between two related cards: room for the thread that joins them to be seen. */
const THREAD_GAP = 58;
/** Kept clear around a thread's cards and along its lines, so the notes beside it don't read as part of it. */
const THREAD_MARGIN = 50;
const LINE_MARGIN = 40;
/** The cluster is this much wider than tall, like the window it's seen in. */
const SPREAD = 1.55;

export interface NoteMapLayout {
	/** Card centres, by note index. */
	x: number[];
	y: number[];
	/** Card sizes, as given. */
	w: number[];
	h: number[];
	/** Which thread each note is in (an index into `threads`); -1 for a note on its own. */
	thread: number[];
	/** Groups of notes joined by relations, the biggest first; each lists its notes' indices. */
	threads: { members: number[]; bounds: Bounds }[];
	/** How many notes are related to nothing. */
	loose: number;
	/** Everything. */
	bounds: Bounds;
}

const boxAround = (l: Pick<NoteMapLayout, "x" | "y" | "w" | "h">, members: Iterable<number>): Bounds => {
	const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
	for (const i of members) {
		b.minX = Math.min(b.minX, l.x[i]! - l.w[i]! / 2);
		b.maxX = Math.max(b.maxX, l.x[i]! + l.w[i]! / 2);
		b.minY = Math.min(b.minY, l.y[i]! - l.h[i]! / 2);
		b.maxY = Math.max(b.maxY, l.y[i]! + l.h[i]! / 2);
	}
	return b;
};

/**
 * One thread on its own: card centres as offsets from the top left corner of the box around it, and
 * that box's size. Two notes sit side by side. More start as a tree spread around the most related
 * note (each branch gets a slice of the circle as wide as it has ends, so branches don't cross), and
 * a small simulation then settles them. Nothing in it is random, so the same thread always comes
 * out the same.
 */
function layoutThread(members: number[], adj: number[][], sizes: readonly Size[], spacing: number): { x: number[]; y: number[]; w: number; h: number } {
	const gap = GAP * spacing;
	const threadGap = THREAD_GAP * spacing;
	const n = members.length;
	const hw = members.map((m) => sizes[m]!.w / 2);
	const hh = members.map((m) => sizes[m]!.h / 2);
	let x: number[];
	let y: number[];
	if (n === 2) {
		x = [0, hw[0]! + threadGap + hw[1]!];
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
		// The simulation works with discs, so it runs where the average card and its gap are as wide as
		// they are tall; x is stretched back afterwards. A card's disc covers it in that space.
		const meanW = hw.reduce((s, v) => s + v, 0) / n;
		const meanH = hh.reduce((s, v) => s + v, 0) / n;
		const side = 2 * meanH + threadGap;
		const stretch = (2 * meanW + threadGap) / side;
		const bodies: Body[] = members.map((_, i) => ({ x: 0, y: 0, vx: 0, vy: 0, r: Math.max(2 * hh[i]! + threadGap, (2 * hw[i]! + threadGap) / stretch) / 2 }));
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
		for (const m of members)
			for (const other of adj[m]!) {
				if (m >= other) continue;
				const a = local.get(m)!;
				const b = local.get(other)!;
				springs.push({ a, b, len: (bodies[a]!.r + bodies[b]!.r) * 1.05, k: 0.8 });
			}
		simulate(bodies, springs, { ticks: 240, charge: 9, gravity: 0.05, gravityRatio: 1.4, pad: 0 });
		x = bodies.map((b) => b.x * stretch);
		y = bodies.map((b) => b.y);
		separateBoxes(x, y, hw, hh, gap);
	}
	const minX = Math.min(...x.map((v, i) => v - hw[i]!));
	const minY = Math.min(...y.map((v, i) => v - hh[i]!));
	x = x.map((v) => Math.round(v - minX));
	y = y.map((v) => Math.round(v - minY));
	return { x, y, w: Math.max(...x.map((v, i) => v + hw[i]!)), h: Math.max(...y.map((v, i) => v + hh[i]!)) };
}

/** A rectangle as an offset from its shape's centre, already grown by whatever is kept clear around it. */
interface Part {
	x: number;
	y: number;
	hw: number;
	hh: number;
}

/**
 * Places shapes one after another, each centred on the first point of a spiral walked out from the
 * middle (wider than tall) where none of its parts overlaps anything placed. The walk for a shape
 * starts a little inside where the last one landed rather than at the centre again, which keeps it
 * quick for hundreds of them; `fresh` starts it from the centre (the first small one after the big
 * ones, so the gaps between those get filled).
 */
function pack(shapes: readonly { parts: readonly Part[]; fresh?: boolean }[]): { x: number; y: number }[] {
	const CELL = 200;
	const grid = new Map<number, number[]>();
	const placed: { l: number; t: number; r: number; b: number }[] = [];
	const key = (gx: number, gy: number) => (gx + 32768) * 65536 + (gy + 32768);
	const free = (l: number, t: number, r: number, b: number) => {
		for (let gx = Math.floor(l / CELL); gx <= Math.floor(r / CELL); gx++)
			for (let gy = Math.floor(t / CELL); gy <= Math.floor(b / CELL); gy++)
				for (const i of grid.get(key(gx, gy)) ?? []) {
					const p = placed[i]!;
					if (l < p.r && r > p.l && t < p.b && b > p.t) return false;
				}
		return true;
	};
	const add = (l: number, t: number, r: number, b: number) => {
		const i = placed.push({ l, t, r, b }) - 1;
		for (let gx = Math.floor(l / CELL); gx <= Math.floor(r / CELL); gx++)
			for (let gy = Math.floor(t / CELL); gy <= Math.floor(b / CELL); gy++) {
				const k = key(gx, gy);
				const list = grid.get(k);
				if (list) list.push(i);
				else grid.set(k, [i]);
			}
	};
	/** How far apart the spiral's turns are, how long its steps along a turn, and how far back in a walk starts. */
	const TURN = 26;
	const STEP = 22;
	const BACK = 150;
	const out: { x: number; y: number }[] = [];
	let reached = 0;
	for (const shape of shapes) {
		let radius = shape.fresh ? 0 : Math.max(0, reached - BACK);
		let angle = (radius / TURN) * 2 * Math.PI;
		for (;;) {
			const x = Math.round(Math.cos(angle) * radius * SPREAD);
			const y = Math.round(Math.sin(angle) * radius);
			if (shape.parts.every((p) => free(x + p.x - p.hw, y + p.y - p.hh, x + p.x + p.hw, y + p.y + p.hh))) {
				for (const p of shape.parts) add(x + p.x - p.hw, y + p.y - p.hh, x + p.x + p.hw, y + p.y + p.hh);
				out.push({ x, y });
				reached = radius;
				break;
			}
			angle += STEP / Math.max(radius, STEP);
			radius = (angle / (2 * Math.PI)) * TURN;
		}
	}
	return out;
}

/**
 * Lays out notes of these sizes (in the list's order) and the relations between them, as pairs of
 * note indices. The middle of the cluster is near (0, 0). `spacing` scales every gap: collapsed
 * cards are small, and sit closer together than full ones (1).
 */
export function layoutNoteMap(sizes: readonly Size[], relations: readonly (readonly [number, number])[], spacing = 1): NoteMapLayout {
	const gap = GAP * spacing;
	const threadMargin = THREAD_MARGIN * spacing;
	const lineMargin = LINE_MARGIN * spacing;
	const count = sizes.length;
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
	const blocks = memberLists.map((members) => ({ members, ...layoutThread(members, adj, sizes, spacing) }));

	const l: NoteMapLayout = {
		x: new Array<number>(count).fill(0),
		y: new Array<number>(count).fill(0),
		w: sizes.map((s) => s.w),
		h: sizes.map((s) => s.h),
		thread: new Array<number>(count).fill(-1),
		threads: [],
		loose: loose.length,
		bounds: { minX: -300, minY: -200, maxX: 300, maxY: 200 },
	};
	// A thread's shape: its cards, and its lines as a run of small squares (so a note can sit in
	// the crook of a thread, but never on a line).
	const threadParts = (b: (typeof blocks)[number]): Part[] => {
		const local = new Map(b.members.map((m, i) => [m, i]));
		const parts: Part[] = b.members.map((m, i) => ({ x: b.x[i]! - b.w / 2, y: b.y[i]! - b.h / 2, hw: sizes[m]!.w / 2 + threadMargin, hh: sizes[m]!.h / 2 + threadMargin }));
		for (const m of b.members)
			for (const other of adj[m]!) {
				if (m >= other) continue;
				const p = parts[local.get(m)!]!;
				const q = parts[local.get(other)!]!;
				const steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / lineMargin);
				for (let s = 1; s < steps; s++) parts.push({ x: p.x + ((q.x - p.x) * s) / steps, y: p.y + ((q.y - p.y) * s) / steps, hw: lineMargin, hh: lineMargin });
			}
		return parts;
	};
	const spots = pack([
		...blocks.map((b) => ({ parts: threadParts(b) })),
		...loose.map((m, i) => ({ parts: [{ x: 0, y: 0, hw: sizes[m]!.w / 2 + gap / 2, hh: sizes[m]!.h / 2 + gap / 2 }], fresh: i === 0 })),
	]);
	blocks.forEach((b, t) => {
		const at = spots[t]!;
		b.members.forEach((m, i) => {
			l.x[m] = Math.round(at.x - b.w / 2 + b.x[i]!);
			l.y[m] = Math.round(at.y - b.h / 2 + b.y[i]!);
			l.thread[m] = t;
		});
		l.threads.push({ members: b.members, bounds: boxAround(l, b.members) });
	});
	loose.forEach((m, i) => {
		const at = spots[blocks.length + i]!;
		l.x[m] = at.x;
		l.y[m] = at.y;
	});
	if (count) l.bounds = boxAround(l, l.x.keys());
	return l;
}

// --- the thread between two related cards ---------------------------------------------------------

export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Where the straight line from a card's centre towards a point leaves the card (grown by `out`). */
export function edgePoint(box: Box, tx: number, ty: number, out = 0): [number, number] {
	const dx = tx - box.x;
	const dy = ty - box.y;
	if (!dx && !dy) return [box.x, box.y];
	const s = Math.min(dx ? (box.w / 2 + out) / Math.abs(dx) : Infinity, dy ? (box.h / 2 + out) / Math.abs(dy) : Infinity, 1);
	return [box.x + dx * s, box.y + dy * s];
}

export interface Thread {
	/** The SVG path: one curve from edge to edge. */
	d: string;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	/** The curve's control point, and the point halfway along it. */
	cx: number;
	cy: number;
	mx: number;
	my: number;
}

/** A curve between two points that hangs a little, like a string: more the further across it runs. */
export function hang(x1: number, y1: number, x2: number, y2: number): Thread {
	const sag = Math.min(26, Math.abs(x2 - x1) * 0.11);
	const cx = (x1 + x2) / 2;
	const cy = (y1 + y2) / 2 + sag;
	const r = (v: number) => Math.round(v * 10) / 10;
	return { d: `M${r(x1)} ${r(y1)}Q${r(cx)} ${r(cy)} ${r(x2)} ${r(y2)}`, x1, y1, x2, y2, cx, cy, mx: (x1 + 2 * cx + x2) / 4, my: (y1 + 2 * cy + y2) / 4 };
}

/** The thread between two cards: from the edge of one to the edge of the other. */
export function threadBetween(a: Box, b: Box): Thread {
	const [x1, y1] = edgePoint(a, b.x, b.y);
	const [x2, y2] = edgePoint(b, a.x, a.y);
	return hang(x1, y1, x2, y2);
}

/** How far a point is from a thread (its curve, taken as a dozen straight pieces). */
export function distanceToThread(t: Thread, px: number, py: number): number {
	let best = Infinity;
	let ax = t.x1;
	let ay = t.y1;
	for (let i = 1; i <= 12; i++) {
		const u = i / 12;
		const bx = (1 - u) * (1 - u) * t.x1 + 2 * u * (1 - u) * t.cx + u * u * t.x2;
		const by = (1 - u) * (1 - u) * t.y1 + 2 * u * (1 - u) * t.cy + u * u * t.y2;
		const vx = bx - ax;
		const vy = by - ay;
		const len = vx * vx + vy * vy;
		const along = len ? Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / len)) : 0;
		best = Math.min(best, Math.hypot(px - (ax + vx * along), py - (ay + vy * along)));
		ax = bx;
		ay = by;
	}
	return best;
}

// --- getting around -------------------------------------------------------------------------------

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
