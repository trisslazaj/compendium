// Focus: one work and its neighbourhood, laid out around it so every tie can be read. The work sits
// in the middle; what's tied to it stands on a ring, grouped by why (notes, same story, same people,
// similar themes); one step further out, behind each of those, what's tied to them (a hub's other
// works, a similar work's own closest matches). Pure, so tests can check it never overlaps.
import { toggleOf, type EdgeToggle, type MapModel, type Visibility } from "./model";

/** At most this many nodes in a focus, the centre included. */
const MAX_NODES = 48;
const ORDER: EdgeToggle[] = ["note", "story", "creator", "similar", "publisher"];

export interface FocusLayout {
	/** Every node in the focus, the centre first. */
	nodes: number[];
	x: Map<number, number>;
	y: Map<number, number>;
}

const size = (model: MapModel, i: number) => {
	const n = model.nodes[i]!;
	return n.type === "work" ? Math.max(n.w, n.h) : 40;
};

export function focusLayout(model: MapModel, vis: Visibility, centre: number): FocusLayout {
	const cx = model.nodes[centre]!.x;
	const cy = model.nodes[centre]!.y;
	const taken = new Set<number>([centre]);
	const strength = (ei: number) => model.edges[ei]!.strength;

	// Ring one: everything tied straight to the centre (a hub's works, when the centre is a hub).
	const first: { i: number; type: EdgeToggle; s: number }[] = [];
	for (const ei of model.adj[centre]!) {
		if (!vis.edge[ei]) continue;
		const e = model.edges[ei]!;
		const other = e.a === centre ? e.b : e.a;
		if (taken.has(other)) continue;
		taken.add(other);
		first.push({ i: other, type: toggleOf(e), s: strength(ei) });
	}
	first.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || b.s - a.s || model.nodes[a.i]!.label.localeCompare(model.nodes[b.i]!.label));
	first.splice(MAX_NODES - 1);

	// Ring two: behind each, what's tied to it, hubs' works first, strongest first, while there's room.
	const children = new Map<number, number[]>(first.map((p) => [p.i, []]));
	let room = MAX_NODES - 1 - first.length;
	const second: { parent: number; i: number; s: number }[] = [];
	for (const p of first) {
		for (const ei of model.adj[p.i]!) {
			if (!vis.edge[ei]) continue;
			const e = model.edges[ei]!;
			const other = e.a === p.i ? e.b : e.a;
			if (taken.has(other)) continue;
			const hubBonus = model.nodes[p.i]!.type !== "work" ? 2 : 0;
			second.push({ parent: p.i, i: other, s: strength(ei) + hubBonus });
		}
	}
	second.sort((a, b) => b.s - a.s || a.parent - b.parent || a.i - b.i);
	for (const c of second) {
		if (room <= 0) break;
		if (taken.has(c.i)) continue;
		taken.add(c.i);
		children.get(c.parent)!.push(c.i);
		room--;
	}

	const x = new Map<number, number>([[centre, cx]]);
	const y = new Map<number, number>([[centre, cy]]);
	const nodes = [centre];
	if (!first.length) return { nodes, x, y };

	// Each first-ring node gets a slice of the circle, wider when more stands behind it.
	const weight = first.map((p) => 1 + 0.75 * children.get(p.i)!.length);
	const total = weight.reduce((s, w) => s + w, 0);
	const gap = 26;
	// The ring is big enough that each node fits its slice, and never tighter than the centre needs.
	let r1 = size(model, centre) / 2 + 90;
	first.forEach((p, k) => {
		const span = (2 * Math.PI * weight[k]!) / total;
		r1 = Math.max(r1, (size(model, p.i) + gap) / span);
	});
	r1 = Math.max(r1, first.reduce((s, p) => s + size(model, p.i) + gap, 0) / (2 * Math.PI));
	let angle = -Math.PI / 2 - (Math.PI * weight[0]!) / total;
	first.forEach((p, k) => {
		const span = (2 * Math.PI * weight[k]!) / total;
		const mid = angle + span / 2;
		x.set(p.i, cx + r1 * Math.cos(mid));
		y.set(p.i, cy + r1 * Math.sin(mid));
		nodes.push(p.i);
		// Its own followers fan out behind it, inside its slice, on one or two rows.
		const kids = children.get(p.i)!;
		if (kids.length) {
			const r2 = r1 + 120;
			const perRow = Math.max(1, Math.floor((span * r2) / (Math.max(...kids.map((c) => size(model, c))) + gap)));
			kids.forEach((c, j) => {
				const row = Math.floor(j / perRow);
				const inRow = Math.min(perRow, kids.length - row * perRow);
				const slot = j % perRow;
				const r = r2 + row * 90;
				const usable = Math.min(span * 0.9, (inRow * (size(model, c) + gap)) / r);
				const a = mid - usable / 2 + (inRow === 1 ? usable / 2 : (usable * slot) / (inRow - 1));
				x.set(c, cx + r * Math.cos(a));
				y.set(c, cy + r * Math.sin(a));
				nodes.push(c);
			});
		}
		angle += span;
	});

	// Nothing overlaps: a few passes pushing pairs apart, the centre held still.
	const radius = (i: number) => size(model, i) / 2 + 12;
	for (let pass = 0; pass < 60; pass++) {
		let moved = false;
		for (let a = 0; a < nodes.length; a++) {
			for (let b = a + 1; b < nodes.length; b++) {
				const i = nodes[a]!;
				const j = nodes[b]!;
				const dx = x.get(j)! - x.get(i)!;
				const dy = y.get(j)! - y.get(i)!;
				const d = Math.hypot(dx, dy) || 0.01;
				const min = radius(i) + radius(j);
				if (d >= min) continue;
				moved = true;
				const push = (min - d) / 2 + 0.5;
				const ux = dx / d;
				const uy = dy / d;
				if (i !== centre) {
					x.set(i, x.get(i)! - ux * push * (j === centre ? 2 : 1));
					y.set(i, y.get(i)! - uy * push * (j === centre ? 2 : 1));
				}
				if (j !== centre) {
					x.set(j, x.get(j)! + ux * push * (i === centre ? 2 : 1));
					y.set(j, y.get(j)! + uy * push * (i === centre ? 2 : 1));
				}
			}
		}
		if (!moved) break;
	}
	return { nodes, x, y };
}
