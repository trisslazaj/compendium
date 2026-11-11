// The Map's model in the window: the graph from the core (getGraph) plus what the screen needs to
// ask of it quickly: who is tied to whom, what's visible under the current filters, a node's
// neighbourhood (through hubs: hovering a Nolan film lights the Nolan hub and every Nolan film),
// and a work's ties grouped by why. Plain data and functions, no React or DOM, so tests can use it.
import type { GraphEdge, GraphEdgeType, GraphNode, GraphView } from "../../../shared/rpc";

/** The legend's switches: the four tie types, with publisher ties apart from the other creator ties. */
export type EdgeToggle = GraphEdgeType | "publisher";
export const EDGE_TOGGLES: EdgeToggle[] = ["note", "story", "creator", "similar", "publisher"];
export const EDGE_LABEL: Record<EdgeToggle, string> = {
	note: "Your notes",
	story: "Same story",
	creator: "Same people",
	similar: "Similar themes",
	publisher: "Same publisher",
};
/** Publisher ties are off by default: they tie half the games together and say little. */
export const DEFAULT_TOGGLES: Record<EdgeToggle, boolean> = { note: true, story: true, creator: true, similar: true, publisher: false };

/** When two works are tied twice, the line drawn is the stronger kind. */
const PRIORITY: Record<GraphEdgeType, number> = { note: 4, story: 3, creator: 2, similar: 1 };

export interface MapModel {
	view: GraphView;
	nodes: GraphNode[];
	edges: GraphEdge[];
	byId: Map<string, number>;
	/** Edge indices touching each node. */
	adj: number[][];
	/** A hub whose ties are all publisher ties. */
	publisherHub: Uint8Array;
	/** Lowercase labels without accents, for the find field. */
	search: string[];
	bounds: Bounds;
}

export interface Bounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

export const toggleOf = (e: GraphEdge): EdgeToggle => (e.weak ? "publisher" : e.type);

export const fold = (s: string) =>
	s
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase();

export function buildModel(view: GraphView): MapModel {
	const n = view.nodes.length;
	const adj: number[][] = Array.from({ length: n }, () => []);
	view.edges.forEach((e, i) => {
		adj[e.a]!.push(i);
		adj[e.b]!.push(i);
	});
	const publisherHub = new Uint8Array(n);
	view.nodes.forEach((node, i) => {
		if (node.type !== "work" && adj[i]!.length && adj[i]!.every((ei) => view.edges[ei]!.weak)) publisherHub[i] = 1;
	});
	return {
		view,
		nodes: view.nodes,
		edges: view.edges,
		byId: new Map(view.nodes.map((node, i) => [node.id, i])),
		adj,
		publisherHub,
		search: view.nodes.map((node) => fold(node.label)),
		bounds: boundsOf(view.nodes, view.nodes.map((_, i) => i)),
	};
}

/** The box around some nodes, covers included. */
export function boundsOf(nodes: GraphNode[], indices: Iterable<number>, xs?: ArrayLike<number>, ys?: ArrayLike<number>): Bounds {
	const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
	for (const i of indices) {
		const node = nodes[i]!;
		const x = xs ? xs[i]! : node.x;
		const y = ys ? ys[i]! : node.y;
		b.minX = Math.min(b.minX, x - node.w / 2);
		b.maxX = Math.max(b.maxX, x + node.w / 2);
		b.minY = Math.min(b.minY, y - node.h / 2);
		b.maxY = Math.max(b.maxY, y + node.h / 2 + (node.type === "work" ? 0 : 14));
	}
	if (b.minX === Infinity) return { minX: -100, minY: -100, maxX: 100, maxY: 100 };
	return b;
}

// --- what's visible -----------------------------------------------------------------------------

export interface Filters {
	/** Medium groups to show; null shows every group. */
	groups: Set<string> | null;
	ratedOnly: boolean;
	types: Record<EdgeToggle, boolean>;
	/** In focus: only these nodes. */
	only: Set<number> | null;
}

export interface Visibility {
	node: Uint8Array;
	edge: Uint8Array;
	/** The edges actually drawn: one per pair of nodes, the strongest kind. */
	drawn: Uint8Array;
	/** How many works are showing. */
	works: number;
}

/**
 * What the filters leave on screen. Works first (medium group, rated), then ties whose type is
 * switched on between visible works, then hubs that still tie two or more visible works.
 */
export function visibility(model: MapModel, f: Filters, groupOf: (kind: string) => string): Visibility {
	const { nodes, edges, adj } = model;
	const n = nodes.length;
	const node = new Uint8Array(n);
	const edge = new Uint8Array(edges.length);
	let works = 0;
	nodes.forEach((x, i) => {
		if (x.type !== "work") return;
		if (f.only && !f.only.has(i)) return;
		if (f.groups && !f.groups.has(groupOf(x.kind ?? ""))) return;
		if (f.ratedOnly && x.rating === null) return;
		node[i] = 1;
		works++;
	});
	// Hubs: shown while two or more of their works are, through switched-on ties.
	nodes.forEach((x, i) => {
		if (x.type === "work") return;
		if (f.only && !f.only.has(i)) return;
		let shown = 0;
		for (const ei of adj[i]!) {
			const e = edges[ei]!;
			if (f.types[toggleOf(e)] && node[e.a]) shown++;
		}
		if (shown >= 2) node[i] = 1;
	});
	edges.forEach((e, i) => {
		if (f.types[toggleOf(e)] && node[e.a] && node[e.b]) edge[i] = 1;
	});
	// One line per pair: the strongest kind wins.
	const drawn = new Uint8Array(edges.length);
	const best = new Map<string, number>();
	edges.forEach((e, i) => {
		if (!edge[i]) return;
		const key = e.a < e.b ? `${e.a},${e.b}` : `${e.b},${e.a}`;
		const had = best.get(key);
		if (had === undefined || PRIORITY[e.type] > PRIORITY[edges[had]!.type]) best.set(key, i);
	});
	for (const i of best.values()) drawn[i] = 1;
	return { node, edge, drawn, works };
}

// --- neighbourhoods -----------------------------------------------------------------------------

export interface Lit {
	nodes: Uint8Array;
	edges: Uint8Array;
}

/**
 * A node and everything tied to it on screen. A hub counts as see-through: a work's creator hub
 * lights with all of that creator's works, and a hub lights all its works.
 */
export function neighbourhood(model: MapModel, vis: Visibility, centre: number): Lit {
	const nodes = new Uint8Array(model.nodes.length);
	const edges = new Uint8Array(model.edges.length);
	if (centre < 0 || !vis.node[centre]) return { nodes, edges };
	nodes[centre] = 1;
	const throughHub = (hub: number) => {
		nodes[hub] = 1;
		for (const ei of model.adj[hub]!) {
			if (!vis.edge[ei]) continue;
			const e = model.edges[ei]!;
			edges[ei] = 1;
			nodes[e.a === hub ? e.b : e.a] = 1;
		}
	};
	if (model.nodes[centre]!.type !== "work") throughHub(centre);
	else {
		for (const ei of model.adj[centre]!) {
			if (!vis.edge[ei]) continue;
			const e = model.edges[ei]!;
			const other = e.a === centre ? e.b : e.a;
			edges[ei] = 1;
			if (model.nodes[other]!.type !== "work") throughHub(other);
			else nodes[other] = 1;
		}
	}
	return { nodes, edges };
}

/** Some nodes lit together (a "worth a look" item): them, the ties among them, and hubs between them. */
export function litTogether(model: MapModel, vis: Visibility, ids: string[]): Lit {
	const nodes = new Uint8Array(model.nodes.length);
	const edges = new Uint8Array(model.edges.length);
	for (const id of ids) {
		const i = model.byId.get(id);
		if (i !== undefined && vis.node[i]) nodes[i] = 1;
	}
	model.edges.forEach((e, i) => {
		if (vis.edge[i] && nodes[e.a] && nodes[e.b]) edges[i] = 1;
	});
	// A hub between two lit works lights too, with its spokes to them.
	model.nodes.forEach((x, h) => {
		if (x.type === "work" || !vis.node[h]) return;
		const spokes = model.adj[h]!.filter((ei) => vis.edge[ei] && nodes[model.edges[ei]!.a]);
		if (spokes.length >= 2 || (nodes[h] && spokes.length)) {
			nodes[h] = 1;
			for (const ei of spokes) edges[ei] = 1;
		}
	});
	return { nodes, edges };
}

// --- a work's ties, grouped -----------------------------------------------------------------------

export interface TieRow {
	/** The other work. */
	node: number;
	reason: string;
	edge: number;
	strength: number;
}

/** One reason with the works it ties: a hub ("Directed by Christopher Nolan" and its works) or a list of single ties. */
export interface TieGroup {
	hub: number | null;
	heading: string | null;
	rows: TieRow[];
}

export interface TieSection {
	type: EdgeToggle;
	title: string;
	groups: TieGroup[];
}

const SECTION_TITLE: Record<EdgeToggle, string> = {
	note: "In Your Notes",
	story: "Same Story",
	creator: "Same People",
	similar: "Similar Themes",
	publisher: "Same Publisher",
};

/** A work's visible ties, by kind (notes first), hubs as headed groups, the rest strongest first. */
export function tiesOf(model: MapModel, vis: Visibility, i: number): TieSection[] {
	const sections = new Map<EdgeToggle, TieGroup[]>();
	const singles = new Map<EdgeToggle, TieRow[]>();
	const self = model.nodes[i]!;
	for (const ei of model.adj[i]!) {
		if (!vis.edge[ei]) continue;
		const e = model.edges[ei]!;
		const other = e.a === i ? e.b : e.a;
		const t = toggleOf(e);
		if (self.type === "work" && model.nodes[other]!.type !== "work") {
			const rows: TieRow[] = [];
			for (const hj of model.adj[other]!) {
				if (!vis.edge[hj]) continue;
				const he = model.edges[hj]!;
				const w = he.a === other ? he.b : he.a;
				if (w !== i) rows.push({ node: w, reason: he.reason, edge: hj, strength: he.strength });
			}
			rows.sort(byRating(model));
			sections.set(t, [...(sections.get(t) ?? []), { hub: other, heading: e.reason, rows }]);
		} else {
			singles.set(t, [...(singles.get(t) ?? []), { node: other, reason: e.reason, edge: ei, strength: e.strength }]);
		}
	}
	const out: TieSection[] = [];
	for (const t of EDGE_TOGGLES) {
		const groups = sections.get(t) ?? [];
		const rows = (singles.get(t) ?? []).sort((a, b) => b.strength - a.strength || byRating(model)(a, b));
		if (rows.length) groups.push({ hub: null, heading: null, rows });
		if (groups.length) out.push({ type: t, title: SECTION_TITLE[t], groups });
	}
	return out;
}

const byRating = (model: MapModel) => (a: TieRow, b: TieRow) =>
	(model.nodes[b.node]!.rating ?? 0) - (model.nodes[a.node]!.rating ?? 0) || model.nodes[a.node]!.label.localeCompare(model.nodes[b.node]!.label);

// --- moving around ------------------------------------------------------------------------------

export type Dir = "left" | "right" | "up" | "down";
const DIR_VEC: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/**
 * The node to hop to from `from` with an arrow key: the nearest visible one roughly in that
 * direction (within 60° of it), where straight ahead beats off to the side, and a node tied to
 * `from` (in `tied`) counts as nearer, so the arrows tend to walk along ties.
 */
export function nearestInDirection(xs: ArrayLike<number>, ys: ArrayLike<number>, visible: Uint8Array, from: number, dir: Dir, tied?: Uint8Array): number {
	const [dx, dy] = DIR_VEC[dir];
	let best = -1;
	let bestScore = Infinity;
	for (let i = 0; i < visible.length; i++) {
		if (!visible[i] || i === from) continue;
		const vx = xs[i]! - xs[from]!;
		const vy = ys[i]! - ys[from]!;
		const along = vx * dx + vy * dy;
		if (along <= 1) continue;
		const across = Math.abs(vx * dy - vy * dx);
		if (across > along * 1.75) continue; // outside ±60°
		const score = (along + across * 2.2) * (tied?.[i] ? 0.55 : 1);
		if (score < bestScore) {
			bestScore = score;
			best = i;
		}
	}
	return best;
}

/** Works whose title matches what's typed: starts-with first, then anywhere, best rated first. */
export function findWorks(model: MapModel, vis: Visibility, query: string, limit = 6): number[] {
	const q = fold(query.trim());
	if (!q) return [];
	const hits: { i: number; score: number }[] = [];
	model.nodes.forEach((x, i) => {
		if (!vis.node[i]) return;
		const s = model.search[i]!;
		const at = s.indexOf(q);
		if (at < 0) return;
		const wordStart = at === 0 || /[^\p{L}\p{N}]/u.test(s[at - 1]!);
		hits.push({ i, score: (at === 0 ? 0 : wordStart ? 1 : 2) * 100 - (x.rating ?? 0) - (x.type === "work" ? 0 : 0.5) });
	});
	return hits
		.sort((a, b) => a.score - b.score || model.nodes[a.i]!.label.localeCompare(model.nodes[b.i]!.label))
		.slice(0, limit)
		.map((h) => h.i);
}
