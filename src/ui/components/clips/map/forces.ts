// The force math behind the Commonplace's map (layout.ts uses it to lay out a thread of related
// notes). Pure and deterministic: no Math.random, every loop runs in a fixed order, so the same
// notes always land in the same places.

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

		// Repulsion, scaled by size so bigger bodies keep more room.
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
 * less), until none overlap. Cards are rectangles: discs can still touch at the corners, so this is
 * the last word on "nothing overlaps".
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
