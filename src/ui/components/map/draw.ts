// Draws the Map onto a 2D canvas: one frame from a scene (the model, what's visible, positions,
// the camera, what's hovered or lit). Canvas, not DOM: thousands of covers and lines stay smooth.
//
// Level of detail follows the zoom: far out, works are dots in their cover colour and clusters
// carry quiet labels; closer, the covers; closer still, titles. Lines are thin and quiet, each kind
// its own weight (a note you wrote is the most visible, similarity the faintest). Hovering a node
// lights its neighbourhood, dims the rest and writes each tie's reason along its line.
import type { GraphNode } from "../../../shared/rpc";
import { placeholderColor } from "../Cover";
import type { Camera } from "./camera";
import type { CoverAtlas } from "./covers";
import { toggleOf, type EdgeToggle, type Lit, type MapModel, type Visibility } from "./model";

export interface Theme {
	dark: boolean;
	bg: string;
	text: string;
	text2: string;
	text3: string;
	accent: string;
	/** "r,g,b" of the text colour, for lines at any opacity. */
	ink: string;
	/** "r,g,b" of the accent. */
	accentRgb: string;
	menu: string;
	coverEdge: string;
}

const rgbOf = (hex: string) => {
	const h = hex.replace("#", "");
	const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h.slice(0, 6), 16);
	return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

/** The theme's colours, read from the CSS tokens in theme.css. */
export function readTheme(): Theme {
	const cs = getComputedStyle(document.documentElement);
	const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
	const dark = !document.documentElement.classList.contains("light");
	const text = v("--color-text", dark ? "#eceae5" : "#1e1f20");
	const accent = v("--color-accent", dark ? "#d2693e" : "#c45a2f");
	return {
		dark,
		bg: v("--color-win", dark ? "#1c1e1f" : "#f5f4f1"),
		text,
		text2: v("--color-text-2", dark ? "#9b9e9d" : "#6a6d6c"),
		text3: v("--color-text-3", dark ? "#6a6e6e" : "#9c9e9d"),
		accent,
		ink: rgbOf(text),
		accentRgb: rgbOf(accent),
		menu: dark ? "rgba(44,47,49,0.94)" : "rgba(252,251,249,0.96)",
		coverEdge: dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.1)",
	};
}

export interface Scene {
	model: MapModel;
	vis: Visibility;
	/** Current positions (they move in focus and when you drag). */
	x: Float32Array;
	y: Float32Array;
	/** 0 to 1: how present each node is (fading in and out of focus). */
	fade: Float32Array;
	cam: Camera;
	w: number;
	h: number;
	dpr: number;
	hover: number;
	selected: number;
	/** A tie picked by clicking it. */
	selectedEdge: number;
	hoverEdge: number;
	/** The neighbourhood that stays lit while the rest dims (hover, selection or a "worth a look" item). */
	lit: Lit | null;
	/** Write the lit ties' reasons along their lines (hovering, or a selection). */
	reasons: boolean;
	focus: boolean;
	theme: Theme;
	atlas: CoverAtlas;
	/** Top and bottom of each cluster on the map, for its label. */
	clusterTop: Float32Array;
	clusterBottom: Float32Array;
	now: number;
}

/** Zoom levels where the drawing changes. */
export const LOD = { covers: 0.42, titles: 1.25, clusterLabelsGone: 1.15 };

type EdgeStyle = { alpha: number; width: number; dash?: number[] };

function edgeStyle(t: EdgeToggle, dark: boolean): EdgeStyle {
	const d = dark ? 1 : 0.85;
	switch (t) {
		case "note":
			return { alpha: 0.85, width: 1.6 };
		case "story":
			return { alpha: 0.5 * d, width: 1.35 };
		case "creator":
			return { alpha: 0.32 * d, width: 1.05 };
		case "similar":
			return { alpha: 0.17 * d, width: 0.85 };
		case "publisher":
			return { alpha: 0.2 * d, width: 0.85, dash: [3, 3] };
	}
}

const LIT_ALPHA: Record<EdgeToggle, number> = { note: 1, story: 0.85, creator: 0.7, similar: 0.55, publisher: 0.5 };

/** Text that fits a width, with an ellipsis; remembered per text and width. */
const fitted = new Map<string, string>();
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
	const key = `${ctx.font}|${max}|${text}`;
	const had = fitted.get(key);
	if (had !== undefined) return had;
	let out = text;
	if (ctx.measureText(text).width > max) {
		let lo = 0;
		let hi = text.length;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (ctx.measureText(`${text.slice(0, mid).trimEnd()}…`).width <= max) lo = mid;
			else hi = mid - 1;
		}
		out = `${text.slice(0, lo).trimEnd()}…`;
	}
	if (fitted.size > 4000) fitted.clear();
	fitted.set(key, out);
	return out;
}

/** Screen rectangles already taken by labels, so later ones don't land on top. */
class Occupied {
	private cells = new Map<number, [number, number, number, number][]>();
	private key = (cx: number, cy: number) => (cx + 1000) * 4096 + (cy + 1000);
	fits(x: number, y: number, w: number, h: number): boolean {
		for (let cx = Math.floor(x / 64); cx <= Math.floor((x + w) / 64); cx++)
			for (let cy = Math.floor(y / 32); cy <= Math.floor((y + h) / 32); cy++)
				for (const [ax, ay, aw, ah] of this.cells.get(this.key(cx, cy)) ?? []) if (x < ax + aw && x + w > ax && y < ay + ah && y + h > ay) return false;
		return true;
	}
	take(x: number, y: number, w: number, h: number) {
		for (let cx = Math.floor(x / 64); cx <= Math.floor((x + w) / 64); cx++)
			for (let cy = Math.floor(y / 32); cy <= Math.floor((y + h) / 32); cy++) {
				const k = this.key(cx, cy);
				const list = this.cells.get(k);
				if (list) list.push([x, y, w, h]);
				else this.cells.set(k, [[x, y, w, h]]);
			}
	}
}

const colourOf = (n: GraphNode) => n.coverColor ?? (n.kind ? placeholderColor(n.label, n.kind) : "#777");

/** Draws one frame. Returns true while something is still animating (covers fading in). */
export function render(ctx: CanvasRenderingContext2D, s: Scene): boolean {
	const { model, vis, x, y, fade, cam, w, h, theme: t } = s;
	const { nodes, edges } = model;
	const k = cam.k;
	let animating = false;
	ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
	ctx.fillStyle = t.bg;
	ctx.fillRect(0, 0, w, h);

	const SX = (mx: number) => (mx - cam.x) * k + w / 2;
	const SY = (my: number) => (my - cam.y) * k + h / 2;
	const margin = 80;
	const onScreen = (sx: number, sy: number, r: number) => sx + r > -margin && sx - r < w + margin && sy + r > -margin && sy - r < h + margin;
	const covers = k >= LOD.covers;
	const lit = s.lit;
	const widthScale = Math.min(1.3, Math.max(0.75, Math.sqrt(k)));

	// Screen space taken by words, so later ones don't land on top.
	const occupied = new Occupied();

	// --- the tray of works tied to nothing ---
	const tray = model.view.tray;
	let trayFade = 0;
	if (tray) for (let i = 0; i < nodes.length; i++) if (nodes[i]!.cluster < 0 && nodes[i]!.type === "work" && vis.node[i]) trayFade = Math.max(trayFade, fade[i]!);
	if (tray && trayFade > 0.01) {
		const tx = SX(tray.x);
		const ty = SY(tray.y) - 30;
		ctx.globalAlpha = trayFade * (lit ? 0.4 : 1);
		ctx.strokeStyle = `rgba(${t.ink},${t.dark ? 0.09 : 0.1})`;
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(tx, ty);
		ctx.lineTo(tx + tray.w * k, ty);
		ctx.stroke();
		ctx.font = "500 11.5px -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', sans-serif";
		ctx.fillStyle = t.text3;
		ctx.textBaseline = "top";
		ctx.textAlign = "left";
		ctx.fillText(tray.label, tx, ty + 8);
		occupied.take(tx, ty, Math.max(ctx.measureText(tray.label).width, tray.w * k), 24);
		ctx.globalAlpha = 1;
	}

	// --- ties: batched into one path per look ---
	const buckets = new Map<string, { style: EdgeStyle; color: string; alpha: number; width: number; segs: number[]; curved: boolean }>();
	for (let i = 0; i < edges.length; i++) {
		if (!vis.drawn[i]) continue;
		const e = edges[i]!;
		const fa = Math.min(fade[e.a]!, fade[e.b]!);
		if (fa <= 0.01) continue;
		const x1 = SX(x[e.a]!);
		const y1 = SY(y[e.a]!);
		const x2 = SX(x[e.b]!);
		const y2 = SY(y[e.b]!);
		if (Math.max(x1, x2) < -margin || Math.min(x1, x2) > w + margin || Math.max(y1, y2) < -margin || Math.min(y1, y2) > h + margin) continue;
		const tg = toggleOf(e);
		const isLit = lit ? lit.edges[i] === 1 : false;
		const picked = i === s.selectedEdge || i === s.hoverEdge;
		// Similarity between two clusters shows only when lit: those long faint lines are what turn a map
		// into a hairball. Far out (dots), the same goes for people and publishers: only the ties you wrote
		// and same-story ties cross between clusters until you zoom in or point at something.
		const across = nodes[e.a]!.cluster !== nodes[e.b]!.cluster && !s.focus && !isLit && !picked;
		if (across && (tg === "similar" || (!covers && tg !== "note" && tg !== "story"))) continue;
		const style = edgeStyle(tg, t.dark);
		let alpha = style.alpha;
		let width = style.width * widthScale;
		if (tg === "similar") alpha *= 0.55 + 0.6 * e.strength;
		// Long lines cross everything on their way, so they draw quieter than short ones.
		if (!isLit && !picked) alpha *= Math.min(1, Math.max(0.25, 380 / Math.hypot(x2 - x1, y2 - y1)));
		if (lit && !isLit) alpha *= 0.2;
		if (isLit || picked) {
			alpha = LIT_ALPHA[tg];
			width += 0.5;
		}
		if (picked) width += 0.6;
		const level = Math.round(fa * 4) / 4;
		const a = Math.round(alpha * level * 40) / 40;
		const color = tg === "note" ? t.accentRgb : t.ink;
		const key = `${tg}|${a}|${width.toFixed(2)}`;
		let b = buckets.get(key);
		if (!b) buckets.set(key, (b = { style, color, alpha: a, width, segs: [], curved: tg === "note" }));
		b.segs.push(x1, y1, x2, y2);
	}
	// Lit ties go on top of the rest.
	const ordered = [...buckets.values()].sort((p, q) => p.alpha - q.alpha);
	ctx.lineCap = "round";
	for (const b of ordered) {
		ctx.strokeStyle = `rgba(${b.color},${b.alpha})`;
		ctx.lineWidth = b.width;
		ctx.setLineDash(b.style.dash ?? []);
		ctx.beginPath();
		for (let j = 0; j < b.segs.length; j += 4) {
			const [x1, y1, x2, y2] = [b.segs[j]!, b.segs[j + 1]!, b.segs[j + 2]!, b.segs[j + 3]!];
			ctx.moveTo(x1, y1);
			if (b.curved) {
				// A hand-drawn tie bows a little, so it reads apart from the straight ones.
				const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
				ctx.quadraticCurveTo(mx - (y2 - y1) * 0.16, my + (x2 - x1) * 0.16, x2, y2);
			} else ctx.lineTo(x2, y2);
		}
		ctx.stroke();
	}
	ctx.setLineDash([]);

	// --- nodes: small ones first, the hovered and selected last ---
	const order = drawOrder(model);
	const late: number[] = [];
	for (const i of order) {
		if (i === s.hover || i === s.selected) {
			late.push(i);
			continue;
		}
		if (drawNode(ctx, s, i, SX, SY, onScreen, covers)) animating = true;
	}
	for (const i of late) if (drawNode(ctx, s, i, SX, SY, onScreen, covers)) animating = true;

	// --- labels: the hovered and selected first, then lit, hubs, then titles by rating ---
	const sans = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', sans-serif";
	const serif = "ui-serif, 'New York', 'Iowan Old Style', Charter, Georgia, serif";
	ctx.textBaseline = "top";
	ctx.textAlign = "center";
	ctx.lineJoin = "round";
	const label = (text: string, cx: number, top: number, font: string, colour: string, alpha: number, force: boolean, pill = false): boolean => {
		ctx.font = font;
		const tw = ctx.measureText(text).width;
		const lh = parseFloat(/(\d+(\.\d+)?)px/.exec(font)?.[1] ?? "11") + 3;
		const bx = cx - tw / 2 - (pill ? 6 : 2);
		const bw = tw + (pill ? 12 : 4);
		const bh = lh + (pill ? 4 : 0);
		if (!force && !occupied.fits(bx, top, bw, bh)) return false;
		occupied.take(bx, top, bw, bh);
		ctx.globalAlpha = alpha;
		if (pill) {
			ctx.fillStyle = t.menu;
			ctx.beginPath();
			ctx.roundRect(bx, top, bw, bh, bh / 2);
			ctx.fill();
			ctx.strokeStyle = `rgba(${t.ink},0.1)`;
			ctx.lineWidth = 0.5;
			ctx.stroke();
			ctx.fillStyle = colour;
			ctx.fillText(text, cx, top + 3);
		} else {
			ctx.strokeStyle = t.bg;
			ctx.lineWidth = 3.5;
			ctx.strokeText(text, cx, top);
			ctx.fillStyle = colour;
			ctx.fillText(text, cx, top);
		}
		ctx.globalAlpha = 1;
		return true;
	};

	const titled = (i: number) => {
		const n = nodes[i]!;
		if (!vis.node[i] || fade[i]! < 0.5) return;
		const sx = SX(x[i]!);
		const sy = SY(y[i]!);
		if (!onScreen(sx, sy, 0)) return;
		const dim = lit && !lit.nodes[i];
		const strong = i === s.hover || i === s.selected;
		if (n.type === "work") {
			const half = covers ? (n.h * k) / 2 : Math.max(2, n.w * k * 0.55);
			ctx.font = `${strong ? 600 : 500} 11px ${sans}`;
			const text = fit(ctx, n.label, Math.max(90, n.w * k + 50));
			label(text, sx, sy + half + 4, ctx.font, strong ? t.text : t.text2, (dim ? 0.3 : 1) * fade[i]!, strong);
		} else {
			// A hub's name; hovering one of its works, the tie in full ("Directed by Christopher Nolan").
			const spoke = s.reasons && s.hover >= 0 && s.hover !== i && lit?.nodes[i] ? hubSpoke(model, vis, s.hover, i) : null;
			const text = spoke ?? n.label;
			const colour = lit?.nodes[i] || strong ? t.text : t.text2;
			label(text, sx, sy + 7, `${spoke || strong ? 600 : 500} 10.5px ${sans}`, colour, (dim ? 0.3 : 1) * fade[i]!, strong || spoke !== null, spoke !== null);
		}
	};
	if (s.hover >= 0) titled(s.hover);
	if (s.selected >= 0 && s.selected !== s.hover) titled(s.selected);
	const hubsShown = k >= 0.5 || s.focus;
	const titlesShown = k >= LOD.titles || s.focus;
	if (lit) for (const i of order) if (lit.nodes[i] && i !== s.hover && i !== s.selected && (nodes[i]!.type !== "work" || titlesShown || s.reasons)) titled(i);
	for (const i of [...order].reverse()) {
		const n = nodes[i]!;
		if (i === s.hover || i === s.selected || lit?.nodes[i]) continue;
		if (n.type !== "work" ? hubsShown || (n.count >= 5 && k >= 0.25) : titlesShown) titled(i);
	}

	// --- reasons along the lit ties (not a hub's spokes: the hub's own label says those) ---
	if (s.reasons && lit) {
		const centre = s.hover >= 0 ? s.hover : s.selected;
		let shown = 0;
		const own = centre >= 0 ? model.adj[centre]!.filter((ei) => vis.drawn[ei] && lit.edges[ei]) : [];
		own.sort((a, b) => edges[b]!.strength - edges[a]!.strength);
		for (const ei of own) {
			if (shown >= 12) break;
			const e = edges[ei]!;
			if (nodes[e.a]!.type !== "work" || nodes[e.b]!.type !== "work") continue;
			const x1 = SX(x[e.a]!);
			const y1 = SY(y[e.a]!);
			const x2 = SX(x[e.b]!);
			const y2 = SY(y[e.b]!);
			if (Math.hypot(x2 - x1, y2 - y1) < 70) continue;
			const [mx, my] = e.type === "note" ? [(x1 + x2) / 2 - (y2 - y1) * 0.08, (y1 + y2) / 2 + (x2 - x1) * 0.08] : [(x1 + x2) / 2, (y1 + y2) / 2];
			if (!onScreen(mx, my, 0)) continue;
			ctx.font = `500 10.5px ${sans}`;
			const text = fit(ctx, e.reason, 230);
			if (label(text, mx, my - 9, ctx.font, e.type === "note" ? t.accent : t.text2, 1, false, true)) shown++;
		}
	}

	// --- cluster names, far out ---
	const fadeOut = Math.min(1, Math.max(0, (LOD.clusterLabelsGone - k) / 0.3));
	if (fadeOut > 0 && !s.focus) {
		// Covers on screen, so a name can go where it covers none of another cluster's.
		const covered = new Occupied();
		for (let i = 0; i < nodes.length; i++) {
			const n = nodes[i]!;
			if (!vis.node[i] || fade[i]! < 0.5) continue;
			const sx = SX(x[i]!);
			const sy = SY(y[i]!);
			const hw = covers || n.type !== "work" ? Math.max(4, (n.w * k) / 2) : Math.max(2, n.w * k * 0.55);
			const hh = covers || n.type !== "work" ? Math.max(4, (n.h * k) / 2) : hw;
			if (!onScreen(sx, sy, 0)) continue;
			covered.take(sx - hw, sy - hh, 2 * hw, 2 * hh);
		}
		// Biggest first; a cluster too small on screen to need a name, or whose name would land on another's, goes without.
		const byCluster = clusterOrder(model);
		const shownIn = visibleInClusters(model, vis);
		for (const ci of byCluster) {
			const c = model.view.clusters[ci]!;
			if (!c.label || c.size < 4 || c.r * k < 34 || shownIn[ci]! < 2) continue;
			const top = s.clusterTop[ci]!;
			if (!Number.isFinite(top)) continue;
			const sx = SX(c.x);
			if (!onScreen(sx, SY(top), 200)) continue;
			const dim = lit ? 0.35 : 1;
			ctx.font = `600 14px ${serif}`;
			const name = fit(ctx, c.label, 240);
			ctx.font = `400 11px ${sans}`;
			const subW = ctx.measureText(c.sub).width;
			ctx.font = `600 14px ${serif}`;
			const w2 = Math.max(ctx.measureText(name).width, subW) + 8;
			// Always above its cluster, so a name never reads as its neighbour's; it slides sideways (up to
			// half its width) to clear another cluster's covers, and stays centred when nothing clears.
			const sy = SY(top) - 34;
			const free = (cx: number) => occupied.fits(cx - w2 / 2, sy, w2, 32);
			const clear = (cx: number) => free(cx) && covered.fits(cx - w2 / 2, sy, w2, 32);
			const cx = [0, -0.25, 0.25, -0.5, 0.5].map((f) => sx + f * w2).find(clear) ?? (free(sx) ? sx : null);
			if (cx === null) continue;
			label(name, cx, sy, ctx.font, t.text, fadeOut * dim * 0.92, true);
			label(c.sub, cx, sy + 17, `400 11px ${sans}`, t.text3, fadeOut * dim, true);
		}
	}

	return animating;
}

/** How many works of each cluster the filters leave showing. */
const shownCounts = new WeakMap<Visibility, Int32Array>();
function visibleInClusters(model: MapModel, vis: Visibility): Int32Array {
	let c = shownCounts.get(vis);
	if (!c) {
		c = new Int32Array(model.view.clusters.length);
		model.nodes.forEach((n, i) => {
			if (n.type === "work" && n.cluster >= 0 && vis.node[i]) c![n.cluster]!++;
		});
		shownCounts.set(vis, c);
	}
	return c;
}

/** Clusters, biggest first, for naming. */
const clusterOrders = new WeakMap<MapModel, number[]>();
function clusterOrder(model: MapModel): number[] {
	let o = clusterOrders.get(model);
	if (!o) {
		o = model.view.clusters.map((_, i) => i).sort((a, b) => model.view.clusters[b]!.size - model.view.clusters[a]!.size || a - b);
		clusterOrders.set(model, o);
	}
	return o;
}

/** Hubs last; among works, smaller (lower rated) first so bigger covers sit on top. */
const orders = new WeakMap<MapModel, number[]>();
function drawOrder(model: MapModel): number[] {
	let o = orders.get(model);
	if (!o) {
		o = model.nodes.map((_, i) => i);
		o.sort((a, b) => {
			const na = model.nodes[a]!;
			const nb = model.nodes[b]!;
			return Number(na.type !== "work") - Number(nb.type !== "work") || (na.rating ?? 0) - (nb.rating ?? 0) || a - b;
		});
		orders.set(model, o);
	}
	return o;
}

/** The spoke's reason from a work to a hub, if they're tied on screen. */
function hubSpoke(model: MapModel, vis: Visibility, work: number, hub: number): string | null {
	for (const ei of model.adj[work]!) {
		const e = model.edges[ei]!;
		if (vis.edge[ei] && (e.a === hub || e.b === hub)) return e.reason;
	}
	return null;
}

function drawNode(
	ctx: CanvasRenderingContext2D,
	s: Scene,
	i: number,
	SX: (x: number) => number,
	SY: (y: number) => number,
	onScreen: (x: number, y: number, r: number) => boolean,
	covers: boolean,
): boolean {
	const n = s.model.nodes[i]!;
	if (!s.vis.node[i] || s.fade[i]! <= 0.01) return false;
	const k = s.cam.k;
	const t = s.theme;
	const sx = SX(s.x[i]!);
	const sy = SY(s.y[i]!);
	const cw = n.w * k;
	const ch = n.h * k;
	if (!onScreen(sx, sy, Math.max(cw, ch))) return false;
	const dim = s.lit && !s.lit.nodes[i] ? 0.2 : 1;
	const quiet = n.type === "work" && n.rating === null && !n.loved ? 0.62 : 1;
	const alpha = s.fade[i]! * dim * (i === s.hover || i === s.selected ? 1 : quiet);
	let animating = false;

	if (n.type !== "work") {
		const r = Math.max(2.5, Math.min(4.5, 3.6 * Math.sqrt(k)));
		ctx.globalAlpha = alpha;
		ctx.fillStyle = t.bg;
		ctx.beginPath();
		ctx.arc(sx, sy, r + 1.5, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = n.type === "note" ? t.accent : n.type === "story" ? t.text : s.model.publisherHub[i] ? t.text3 : t.text2;
		ctx.beginPath();
		ctx.arc(sx, sy, r, 0, Math.PI * 2);
		ctx.fill();
		if (i === s.selected) ring(ctx, sx - r, sy - r, 2 * r, 2 * r, r + 3, t);
		ctx.globalAlpha = 1;
		return false;
	}

	ctx.globalAlpha = alpha;
	if (!covers) {
		// Far out: a dot in the cover's colour.
		const r = Math.max(1.6, cw * 0.55);
		ctx.fillStyle = colourOf(n);
		ctx.beginPath();
		ctx.arc(sx, sy, r, 0, Math.PI * 2);
		ctx.fill();
		if (n.loved) loveMark(ctx, sx + r * 0.75, sy - r * 0.75, 2, t);
		if (i === s.selected) {
			ctx.strokeStyle = t.accent;
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.arc(sx, sy, r + 3, 0, Math.PI * 2);
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
		return false;
	}

	const x0 = sx - cw / 2;
	const y0 = sy - ch / 2;
	const radius = Math.max(1, cw * 0.04);
	const square = Math.abs(n.w - n.h) < 1;
	const devicePx = cw * s.dpr;
	const tile = s.atlas.tile(n.id, n.thumb, square);
	const big = devicePx > 70 ? s.atlas.image(n.id, n.thumb) : null;
	const rounded = cw >= 18;
	if (rounded) {
		ctx.save();
		ctx.beginPath();
		ctx.roundRect(x0, y0, cw, ch, radius);
		ctx.clip();
	}
	const fadeIn = tile ? Math.min(1, (s.now - tile.at) / 180) : 0;
	if (!big && fadeIn < 1) placeholder(ctx, n, x0, y0, cw, ch, !n.thumb);
	if (big) {
		const iw = big.naturalWidth;
		const ih = big.naturalHeight;
		const scale = Math.max(cw / iw, ch / ih);
		const sw = cw / scale;
		const sh = ch / scale;
		ctx.drawImage(big, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x0, y0, cw, ch);
	} else if (tile) {
		if (fadeIn < 1) {
			ctx.globalAlpha = alpha * fadeIn;
			animating = true;
		}
		ctx.drawImage(tile.sheet, tile.sx, tile.sy, tile.sw, tile.sh, x0, y0, cw, ch);
		ctx.globalAlpha = alpha;
	}
	if (cw >= 12) {
		ctx.strokeStyle = t.coverEdge;
		ctx.lineWidth = 1;
		ctx.strokeRect(x0 + 0.5, y0 + 0.5, cw - 1, ch - 1);
	}
	if (rounded) ctx.restore();
	if (i === s.selected) ring(ctx, x0, y0, cw, ch, radius + 3, t);
	else if (i === s.hover) {
		ctx.strokeStyle = `rgba(${t.ink},0.55)`;
		ctx.lineWidth = 1.25;
		ctx.beginPath();
		ctx.roundRect(x0 - 2.5, y0 - 2.5, cw + 5, ch + 5, radius + 2.5);
		ctx.stroke();
	}
	if (n.loved) loveMark(ctx, x0 + cw, y0, Math.max(2.4, Math.min(4.2, cw * 0.11)), t);
	ctx.globalAlpha = 1;
	return animating;
}

/** "#rrggbb" lighter (amount > 0) or darker (< 0). */
function shade(hex: string, amount: number): string {
	const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
	const f = (c: number) => Math.round(amount > 0 ? c + (255 - c) * amount : c * (1 + amount));
	return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

const wrapped = new Map<string, string[]>();
/** A title broken into at most three lines that fit a width. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
	const key = `${ctx.font}|${max}|${text}`;
	const had = wrapped.get(key);
	if (had) return had;
	const lines: string[] = [];
	let line = "";
	for (const word of text.split(/\s+/)) {
		const next = line ? `${line} ${word}` : word;
		if (ctx.measureText(next).width <= max || !line) line = next;
		else {
			lines.push(line);
			line = word;
		}
	}
	if (line) lines.push(line);
	const out = lines.length > 3 ? [...lines.slice(0, 2), fit(ctx, lines.slice(2).join(" "), max)] : lines.map((l) => fit(ctx, l, max));
	if (wrapped.size > 2000) wrapped.clear();
	wrapped.set(key, out);
	return out;
}

/**
 * A cover not loaded yet, or a work with none: its colour (the app's placeholder colour when it has
 * no cover colour), softly shaded, and once it's big enough, its title, as the placeholder covers
 * elsewhere in the app carry theirs.
 */
function placeholder(ctx: CanvasRenderingContext2D, n: GraphNode, x0: number, y0: number, cw: number, ch: number, none: boolean) {
	const c = colourOf(n);
	if (cw < 22 || !c.startsWith("#")) {
		ctx.fillStyle = c;
		ctx.fillRect(x0, y0, cw, ch);
		return;
	}
	const g = ctx.createLinearGradient(0, y0, 0, y0 + ch);
	g.addColorStop(0, shade(c, 0.16));
	g.addColorStop(1, shade(c, -0.3));
	ctx.fillStyle = g;
	ctx.fillRect(x0, y0, cw, ch);
	if (!none || cw < 40) return;
	const v = parseInt(c.slice(1, 7), 16);
	const light = ((v >> 16) & 255) * 0.299 + ((v >> 8) & 255) * 0.587 + (v & 255) * 0.114 > 150;
	const size = Math.max(8, Math.min(15, cw * 0.13));
	ctx.font = `700 ${size}px -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', sans-serif`;
	ctx.fillStyle = light ? "rgba(20,20,20,0.85)" : "rgba(255,255,255,0.9)";
	ctx.textAlign = "left";
	ctx.textBaseline = "top";
	wrap(ctx, n.label, cw - size * 1.2).forEach((l, i) => ctx.fillText(l, x0 + size * 0.6, y0 + size * 0.7 + i * size * 1.15));
}

/** The selection: an accent ring with a gap in the window colour, as on covers elsewhere. */
function ring(ctx: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, r: number, t: Theme) {
	ctx.strokeStyle = t.bg;
	ctx.lineWidth = 3;
	ctx.beginPath();
	ctx.roundRect(x0 - 1.5, y0 - 1.5, w + 3, h + 3, Math.max(1, r - 1.5));
	ctx.stroke();
	ctx.strokeStyle = t.accent;
	ctx.lineWidth = 2.25;
	ctx.beginPath();
	ctx.roundRect(x0 - 3.5, y0 - 3.5, w + 7, h + 7, r);
	ctx.stroke();
}

/** ♥, as a small accent dot on the cover's corner. */
function loveMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, t: Theme) {
	ctx.fillStyle = t.bg;
	ctx.beginPath();
	ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = t.accent;
	ctx.beginPath();
	ctx.arc(cx, cy, r, 0, Math.PI * 2);
	ctx.fill();
}
