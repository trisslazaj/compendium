// The Map's layout math (docs/SPEC.md, "Map"), kept apart from what the graph means (graph.ts).
// Pure and deterministic: no Math.random, every loop runs in a fixed order, so the same library
// always lands in the same places and you can build a memory of where things are.
//
// Two steps:
//   1. Communities: Louvain modularity on the weighted graph of works, so things that tie to each
//      other a lot end up in the same group.
//   2. Placement in two levels, which keeps clusters apart instead of melting into one hairball:
//      each community is laid out on its own (a small force simulation: springs along ties, a
//      little repulsion, no overlaps), then the communities, as discs, are laid out against each
//      other the same way, closer when more ties run between them, and each disc is turned so its
//      outward ties face the discs they lead to. A last pass makes sure nothing overlaps.

// --- communities ---------------------------------------------------------------------------------

export interface WeightedLink {
	a: number;
	b: number;
	w: number;
}

/**
 * Louvain community detection: returns a community number per node (0, 1, 2… in order of first
 * appearance). Nodes are visited in index order and ties go to the lowest community, so the answer
 * depends only on the input. `resolution` above 1 makes smaller communities.
 */
export function louvain(n: number, links: WeightedLink[], resolution = 1): Int32Array {
	const member = new Int32Array(n);
	for (let i = 0; i < n; i++) member[i] = i;
	let size = n;
	let current = mergeLinks(links.filter((l) => l.w > 0 && l.a >= 0 && l.b >= 0 && l.a < n && l.b < n));

	for (let level = 0; level < 12; level++) {
		// Adjacency, self-loops (weight already inside a node) and degrees.
		const adj: [number, number][][] = Array.from({ length: size }, () => []);
		const self = new Float64Array(size);
		const k = new Float64Array(size);
		for (const l of current) {
			if (l.a === l.b) {
				self[l.a]! += l.w;
				k[l.a]! += 2 * l.w;
			} else {
				adj[l.a]!.push([l.b, l.w]);
				adj[l.b]!.push([l.a, l.w]);
				k[l.a]! += l.w;
				k[l.b]! += l.w;
			}
		}
		let m2 = 0;
		for (let i = 0; i < size; i++) m2 += k[i]!;
		if (m2 === 0) break;

		const comm = new Int32Array(size);
		const tot = new Float64Array(size);
		for (let i = 0; i < size; i++) {
			comm[i] = i;
			tot[i] = k[i]!;
		}
		let movedAny = false;
		const weightTo = new Map<number, number>();
		for (let pass = 0; pass < 40; pass++) {
			let moved = 0;
			for (let i = 0; i < size; i++) {
				if (k[i] === 0) continue;
				const from = comm[i]!;
				weightTo.clear();
				for (const [j, w] of adj[i]!) weightTo.set(comm[j]!, (weightTo.get(comm[j]!) ?? 0) + w);
				tot[from]! -= k[i]!;
				let best = from;
				let bestGain = (weightTo.get(from) ?? 0) - (resolution * tot[from]! * k[i]!) / m2;
				for (const [c, w] of weightTo) {
					const gain = w - (resolution * tot[c]! * k[i]!) / m2;
					if (gain > bestGain + 1e-12 || (Math.abs(gain - bestGain) <= 1e-12 && c < best)) {
						best = c;
						bestGain = gain;
					}
				}
				tot[best]! += k[i]!;
				comm[i] = best;
				if (best !== from) moved++;
			}
			if (moved === 0) break;
			movedAny = true;
		}
		if (!movedAny) break;

		// Renumber in order of first appearance and fold the graph: one node per community.
		const renumber = new Map<number, number>();
		for (let i = 0; i < size; i++) if (!renumber.has(comm[i]!)) renumber.set(comm[i]!, renumber.size);
		for (let v = 0; v < n; v++) member[v] = renumber.get(comm[member[v]!]!)!;
		const folded: WeightedLink[] = [];
		for (let i = 0; i < size; i++) if (self[i]! > 0) folded.push({ a: renumber.get(comm[i]!)!, b: renumber.get(comm[i]!)!, w: self[i]! });
		for (const l of current) {
			if (l.a === l.b) continue;
			folded.push({ a: renumber.get(comm[l.a]!)!, b: renumber.get(comm[l.b]!)!, w: l.w });
		}
		current = mergeLinks(folded);
		size = renumber.size;
	}

	// Number communities by first appearance in node order, so community 0 holds node 0.
	const order = new Map<number, number>();
	for (let v = 0; v < n; v++) {
		if (!order.has(member[v]!)) order.set(member[v]!, order.size);
		member[v] = order.get(member[v]!)!;
	}
	return member;
}

/** Sums links between the same two nodes (either way round) into one. */
function mergeLinks(links: WeightedLink[]): WeightedLink[] {
	const byPair = new Map<string, WeightedLink>();
	for (const l of links) {
		const a = Math.min(l.a, l.b);
		const b = Math.max(l.a, l.b);
		const key = `${a},${b}`;
		const had = byPair.get(key);
		if (had) had.w += l.w;
		else byPair.set(key, { a, b, w: l.w });
	}
	return [...byPair.values()];
}

// --- a small force simulation --------------------------------------------------------------------

export interface Body {
	x: number;
	y: number;
	vx: number;
	vy: number;
	/** Radius: nothing comes closer than the two radii plus the padding. */
	r: number;
}

export interface Spring {
	a: number;
	b: number;
	/** Rest length, centre to centre. */
	len: number;
	/** 0 to 1. */
	k: number;
}

export interface SimOptions {
	ticks: number;
	/** Repulsion between every two bodies (positive pushes apart), scaled by their radii. */
	charge: number;
	/** Pull towards (cx, cy). */
	gravity: number;
	/** How much stronger the pull is up and down than sideways (above 1 spreads things wide). */
	gravityRatio?: number;
	cx?: number;
	cy?: number;
	/** Gap kept between bodies. */
	pad: number;
	/** Bodies further apart than this don't repel (keeps big groups linear). */
	chargeRange?: number;
}

/**
 * Runs a force simulation in place, in the style of d3-force (velocity Verlet with a cooling
 * alpha): springs along links, repulsion, gravity to a centre, and collisions resolved as position
 * corrections. Deterministic for a given input.
 */
export function simulate(bodies: Body[], springs: Spring[], o: SimOptions): void {
	const n = bodies.length;
	if (n === 0) return;
	const cx = o.cx ?? 0;
	const cy = o.cy ?? 0;
	const degree = new Float64Array(n);
	for (const s of springs) {
		degree[s.a]! += 1;
		degree[s.b]! += 1;
	}
	const alphaMin = 0.001;
	const decay = 1 - Math.pow(alphaMin, 1 / Math.max(1, o.ticks));
	const velocityDecay = 0.4;
	let alpha = 1;
	for (let t = 0; t < o.ticks; t++) {
		alpha += (0 - alpha) * decay;

		// Springs, as d3's link force: the lighter end moves more.
		for (const s of springs) {
			const a = bodies[s.a]!;
			const b = bodies[s.b]!;
			let dx = b.x + b.vx - a.x - a.vx || 1e-6;
			let dy = b.y + b.vy - a.y - a.vy || 1e-6;
			let l = Math.sqrt(dx * dx + dy * dy);
			l = ((l - s.len) / l) * alpha * s.k;
			dx *= l;
			dy *= l;
			const bias = degree[s.a]! / (degree[s.a]! + degree[s.b]!);
			b.vx -= dx * bias;
			b.vy -= dy * bias;
			a.vx += dx * (1 - bias);
			a.vy += dy * (1 - bias);
		}

		// Repulsion, scaled by size so big covers keep more room.
		if (o.charge > 0) repel(bodies, o.charge * alpha, o.chargeRange ?? Infinity);

		// Gravity.
		if (o.gravity > 0) {
			const ratio = o.gravityRatio ?? 1;
			const gx = (o.gravity * 2) / (1 + ratio);
			const gy = gx * ratio;
			for (const b of bodies) {
				b.vx += (cx - b.x) * gx * alpha;
				b.vy += (cy - b.y) * gy * alpha;
			}
		}

		for (const b of bodies) {
			b.vx *= 1 - velocityDecay;
			b.vy *= 1 - velocityDecay;
			b.x += b.vx;
			b.y += b.vy;
		}
		collide(bodies, o.pad, 0.7);
	}
	for (const b of bodies) {
		b.vx = 0;
		b.vy = 0;
	}
	settle(bodies, o.pad);
}

function repel(bodies: Body[], strength: number, range: number) {
	const n = bodies.length;
	const range2 = range * range;
	for (let i = 0; i < n; i++) {
		const a = bodies[i]!;
		for (let j = i + 1; j < n; j++) {
			const b = bodies[j]!;
			let dx = a.x - b.x;
			let dy = a.y - b.y;
			let d2 = dx * dx + dy * dy;
			if (d2 > range2) continue;
			if (d2 < 1e-6) {
				// Two bodies on the same spot: split them along a fixed direction made from their indices.
				dx = Math.cos(i * 2.399 + j);
				dy = Math.sin(i * 2.399 + j);
				d2 = 1;
			}
			const f = (strength * (a.r + b.r)) / Math.max(d2, 1);
			a.vx += dx * f;
			a.vy += dy * f;
			b.vx -= dx * f;
			b.vy -= dy * f;
		}
	}
}

/**
 * Pushes overlapping bodies apart (bigger ones move less). A uniform grid finds the pairs, so it
 * stays near linear for thousands of bodies.
 */
export function collide(bodies: Body[], pad: number, strength: number): number {
	const n = bodies.length;
	if (n < 2) return 0;
	let maxR = 0;
	for (const b of bodies) if (b.r > maxR) maxR = b.r;
	const cell = 2 * maxR + pad;
	// Cells keyed by one number (columns are offset so negative coordinates work).
	const key = (gx: number, gy: number) => (gx + 32768) * 65536 + (gy + 32768);
	const grid = new Map<number, number[]>();
	const gxs = new Int32Array(n);
	const gys = new Int32Array(n);
	for (let i = 0; i < n; i++) {
		const b = bodies[i]!;
		const gx = Math.floor(b.x / cell);
		const gy = Math.floor(b.y / cell);
		gxs[i] = gx;
		gys[i] = gy;
		const k = key(gx, gy);
		const list = grid.get(k);
		if (list) list.push(i);
		else grid.set(k, [i]);
	}
	let worst = 0;
	for (let i = 0; i < n; i++) {
		const a = bodies[i]!;
		const gx = gxs[i]!;
		const gy = gys[i]!;
		for (let ox = -1; ox <= 1; ox++) {
			for (let oy = -1; oy <= 1; oy++) {
				const list = grid.get(key(gx + ox, gy + oy));
				if (!list) continue;
				for (const j of list) {
					if (j <= i) continue;
					const b = bodies[j]!;
					let dx = b.x - a.x;
					let dy = b.y - a.y;
					const min = a.r + b.r + pad;
					const d2 = dx * dx + dy * dy;
					if (d2 >= min * min) continue;
					let d = Math.sqrt(d2);
					if (d < 1e-6) {
						dx = Math.cos(i * 2.399 + j);
						dy = Math.sin(i * 2.399 + j);
						d = 1e-6;
					} else {
						dx /= d;
						dy /= d;
					}
					const overlap = (min - d) * strength;
					if (min - d > worst) worst = min - d;
					const wa = (b.r * b.r) / (a.r * a.r + b.r * b.r);
					a.x -= dx * overlap * wa;
					a.y -= dy * overlap * wa;
					b.x += dx * overlap * (1 - wa);
					b.y += dy * overlap * (1 - wa);
				}
			}
		}
	}
	return worst;
}

/** Collision passes until nothing overlaps by more than a hair (or a pass limit is reached). */
export function settle(bodies: Body[], pad: number, passes = 400): void {
	for (let p = 0; p < passes; p++) if (collide(bodies, pad, 1) < 0.05) return;
}

/**
 * Pushes overlapping rectangles apart, each pair along the axis it overlaps less (bigger ones move
 * less), until none overlap. Covers are rectangles: discs sized to a cover's height can still touch
 * at the corners, so this is the last word on "nothing overlaps".
 */
export function separateBoxes(x: number[], y: number[], hw: number[], hh: number[], pad: number, passes = 300): void {
	const n = x.length;
	if (n < 2) return;
	let maxHalf = 0;
	for (let i = 0; i < n; i++) maxHalf = Math.max(maxHalf, hw[i]!, hh[i]!);
	const cell = 2 * maxHalf + pad;
	const key = (gx: number, gy: number) => (gx + 32768) * 65536 + (gy + 32768);
	for (let pass = 0; pass < passes; pass++) {
		const grid = new Map<number, number[]>();
		for (let i = 0; i < n; i++) {
			const k = key(Math.floor(x[i]! / cell), Math.floor(y[i]! / cell));
			const list = grid.get(k);
			if (list) list.push(i);
			else grid.set(k, [i]);
		}
		let moved = false;
		for (let i = 0; i < n; i++) {
			const gx = Math.floor(x[i]! / cell);
			const gy = Math.floor(y[i]! / cell);
			for (let ox = -1; ox <= 1; ox++)
				for (let oy = -1; oy <= 1; oy++)
					for (const j of grid.get(key(gx + ox, gy + oy)) ?? []) {
						if (j <= i) continue;
						const dx = x[j]! - x[i]!;
						const dy = y[j]! - y[i]!;
						const px = hw[i]! + hw[j]! + pad - Math.abs(dx);
						const py = hh[i]! + hh[j]! + pad - Math.abs(dy);
						if (px <= 0 || py <= 0) continue;
						moved = true;
						const ai = hw[i]! * hh[i]!;
						const aj = hw[j]! * hh[j]!;
						const share = aj / (ai + aj); // the smaller box moves more
						if (px < py) {
							const dir = dx > 0 || (dx === 0 && i < j) ? 1 : -1;
							x[i]! -= dir * (px + 0.01) * share;
							x[j]! += dir * (px + 0.01) * (1 - share);
						} else {
							const dir = dy > 0 || (dy === 0 && i < j) ? 1 : -1;
							y[i]! -= dir * (py + 0.01) * share;
							y[j]! += dir * (py + 0.01) * (1 - share);
						}
					}
		}
		if (!moved) return;
	}
}

/** Sunflower seeds: the i-th of many points packed evenly in a disc, filled from the middle out. */
export function phyllotaxis(i: number, spacing: number): { x: number; y: number } {
	const r = spacing * Math.sqrt(i + 0.5);
	const a = i * 2.399963229728653; // the golden angle
	return { x: r * Math.cos(a), y: r * Math.sin(a) };
}

// --- two-level placement ------------------------------------------------------------------------

export interface LayoutInput {
	/** Collision radius of every node. */
	radius: number[];
	/** Community of every node, or -1 for nodes laid out elsewhere (left where they are). */
	group: number[];
	/** Springs between nodes: rest length and stiffness. Both ends' groups decide which level they act on. */
	springs: Spring[];
	/** Order nodes start in, within their group (most connected first): smaller goes nearer the middle. */
	rank: number[];
}

export interface LayoutResult {
	x: Float64Array;
	y: Float64Array;
	/** Each community's disc: centre and radius. */
	discs: { x: number; y: number; r: number }[];
}

const NODE_PAD = 4;
const DISC_GAP = 64;

/** Places every grouped node; see the comment at the top of this file. */
export function placeCommunities(input: LayoutInput): LayoutResult {
	const n = input.radius.length;
	const x = new Float64Array(n);
	const y = new Float64Array(n);
	let groups = 0;
	for (const g of input.group) if (g + 1 > groups) groups = g + 1;
	const members: number[][] = Array.from({ length: groups }, () => []);
	for (let i = 0; i < n; i++) if (input.group[i]! >= 0) members[input.group[i]!]!.push(i);
	for (const m of members) m.sort((a, b) => input.rank[a]! - input.rank[b]! || a - b);

	// 1. Each community on its own, around (0, 0).
	const local = new Int32Array(n).fill(-1); // index within its community
	const inner: Spring[][] = Array.from({ length: groups }, () => []);
	const cross: Spring[] = [];
	for (const m of members) m.forEach((v, i) => (local[v] = i));
	for (const s of input.springs) {
		const ga = input.group[s.a]!;
		const gb = input.group[s.b]!;
		if (ga < 0 || gb < 0) continue;
		if (ga === gb) inner[ga]!.push({ a: local[s.a]!, b: local[s.b]!, len: s.len, k: s.k });
		else cross.push(s);
	}
	const discR = new Float64Array(groups);
	for (let g = 0; g < groups; g++) {
		const m = members[g]!;
		let mean = 0;
		for (const v of m) mean += input.radius[v]!;
		mean /= Math.max(1, m.length);
		const bodies: Body[] = m.map((v, i) => {
			const p = phyllotaxis(i, mean * 2.1);
			return { x: p.x, y: p.y, vx: 0, vy: 0, r: input.radius[v]! };
		});
		if (m.length > 1) {
			simulate(bodies, inner[g]!, {
				ticks: m.length > 150 ? 220 : 300,
				charge: 4,
				chargeRange: mean * 10,
				gravity: 0.08,
				pad: NODE_PAD,
			});
		}
		// Centre it on its own middle, and measure the disc it fills.
		let mx = 0;
		let my = 0;
		for (const b of bodies) {
			mx += b.x;
			my += b.y;
		}
		mx /= bodies.length;
		my /= bodies.length;
		let r = 0;
		bodies.forEach((b, i) => {
			const v = m[i]!;
			x[v] = b.x - mx;
			y[v] = b.y - my;
			r = Math.max(r, Math.hypot(x[v]!, y[v]!) + b.r);
		});
		discR[g] = r;
	}

	// 2. The communities as discs, pulled together by the ties between them.
	const between = new Map<string, number>();
	for (const s of cross) {
		const ga = input.group[s.a]!;
		const gb = input.group[s.b]!;
		const key = ga < gb ? `${ga},${gb}` : `${gb},${ga}`;
		between.set(key, (between.get(key) ?? 0) + s.k);
	}
	let maxW = 0;
	for (const w of between.values()) maxW = Math.max(maxW, w);
	// Biggest first, from the middle out.
	const bySize = [...Array(groups).keys()].sort((a, b) => discR[b]! - discR[a]! || a - b);
	let meanDisc = 0;
	for (let g = 0; g < groups; g++) meanDisc += discR[g]!;
	meanDisc /= Math.max(1, groups);
	const discs: Body[] = new Array(groups);
	bySize.forEach((g, i) => {
		const p = phyllotaxis(i, meanDisc * 2.2 + DISC_GAP);
		discs[g] = { x: p.x, y: p.y, vx: 0, vy: 0, r: discR[g]! + DISC_GAP / 2 };
	});
	const discSprings: Spring[] = [];
	for (const [key, w] of between) {
		const [a, b] = key.split(",").map(Number) as [number, number];
		discSprings.push({ a, b, len: discs[a]!.r + discs[b]!.r, k: 0.04 + 0.5 * (w / maxW) });
	}
	if (groups > 1) {
		// A little wider than tall, like the window it's shown in.
		simulate(discs, discSprings, { ticks: 320, charge: 2.2, gravity: 0.06, gravityRatio: 2.2, pad: 0 });
	}

	// 3. Turn each disc so the ties leaving it point at the discs they lead to (12 tries, 30° apart).
	const crossOf: number[][] = Array.from({ length: groups }, () => []);
	cross.forEach((s, i) => {
		crossOf[input.group[s.a]!]!.push(i);
		crossOf[input.group[s.b]!]!.push(i);
	});
	const angle = new Float64Array(groups);
	const where = (v: number) => {
		const g = input.group[v]!;
		const c = Math.cos(angle[g]!);
		const s = Math.sin(angle[g]!);
		return { x: discs[g]!.x + x[v]! * c - y[v]! * s, y: discs[g]!.y + x[v]! * s + y[v]! * c };
	};
	for (const g of bySize) {
		if (!crossOf[g]!.length || members[g]!.length < 2) continue;
		let best = 0;
		let bestLen = Infinity;
		for (let t = 0; t < 12; t++) {
			angle[g] = (t * Math.PI) / 6;
			let len = 0;
			for (const i of crossOf[g]!) {
				const s = cross[i]!;
				const p = where(s.a);
				const q = where(s.b);
				len += Math.hypot(p.x - q.x, p.y - q.y) * s.k;
			}
			if (len < bestLen - 1e-9) {
				bestLen = len;
				best = angle[g]!;
			}
		}
		angle[g] = best;
	}

	for (let v = 0; v < n; v++) {
		if (input.group[v]! < 0) continue;
		const p = where(v);
		x[v] = p.x;
		y[v] = p.y;
	}

	// 4. Nothing overlaps: one last collision pass over everything that was placed.
	const placed: number[] = [];
	for (let v = 0; v < n; v++) if (input.group[v]! >= 0) placed.push(v);
	const all: Body[] = placed.map((v) => ({ x: x[v]!, y: y[v]!, vx: 0, vy: 0, r: input.radius[v]! }));
	settle(all, NODE_PAD);
	placed.forEach((v, i) => {
		x[v] = all[i]!.x;
		y[v] = all[i]!.y;
	});

	return { x, y, discs: discs.map((d, g) => ({ x: d.x, y: d.y, r: discR[g]! })) };
}

/** Largest overlap between any two bodies (0 when none touch), for tests. */
export function worstOverlap(xs: ArrayLike<number>, ys: ArrayLike<number>, rs: ArrayLike<number>, pad = 0): number {
	const bodies: Body[] = Array.from({ length: rs.length }, (_, i) => ({ x: xs[i]!, y: ys[i]!, vx: 0, vy: 0, r: rs[i]! }));
	let maxR = 0;
	for (const b of bodies) maxR = Math.max(maxR, b.r);
	const cell = 2 * maxR + pad || 1;
	const grid = new Map<string, number[]>();
	bodies.forEach((b, i) => {
		const key = `${Math.floor(b.x / cell)},${Math.floor(b.y / cell)}`;
		(grid.get(key) ?? grid.set(key, []).get(key)!).push(i);
	});
	let worst = 0;
	bodies.forEach((a, i) => {
		const gx = Math.floor(a.x / cell);
		const gy = Math.floor(a.y / cell);
		for (let ox = -1; ox <= 1; ox++)
			for (let oy = -1; oy <= 1; oy++)
				for (const j of grid.get(`${gx + ox},${gy + oy}`) ?? []) {
					if (j <= i) continue;
					const b = bodies[j]!;
					worst = Math.max(worst, a.r + b.r + pad - Math.hypot(a.x - b.x, a.y - b.y));
				}
	});
	return Math.max(0, worst);
}
