import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { reducedMotion } from "../../lib/motion";
import { ease, fitBounds, lerpCamera, minZoom, toMap, zoomAt, type Camera } from "./camera";
import { CoverAtlas } from "./covers";
import { LOD, readTheme, render, type Scene } from "./draw";
import type { FocusLayout } from "./focus";
import { boundsOf, neighbourhood, type Lit, type MapModel, type Visibility } from "./model";

// The Map's canvas: draws the scene (draw.ts) and turns the trackpad and mouse into camera moves,
// hovers, clicks and drags. On a Mac trackpad two fingers pan and a pinch zooms (WebKit sends a
// pinch as gesture events, Chromium as ctrl+wheel; both work); ⌘-scroll zooms with a mouse wheel.
// Dragging empty space pans; dragging a work nudges it. Everything is drawn only when something
// changed, in one requestAnimationFrame.

export interface MapCanvasHandle {
	/** Shows the whole map (or the focus). */
	fit(animate?: boolean): void;
	zoomBy(factor: number): void;
	/** Flies to show these nodes, zooming in no further than maxK. */
	flyTo(nodes: number[], opts?: { maxK?: number; minK?: number }): void;
	/** Makes sure a node is on screen (and clear of `avoid`, a card's box in canvas pixels), panning only if it isn't. */
	reveal(node: number, avoid?: { left: number; top: number; right: number; bottom: number } | null): void;
	/** Where nodes are now (they move in focus and when dragged). */
	positions(): { x: Float32Array; y: Float32Array };
}

interface Props {
	model: MapModel;
	vis: Visibility;
	selected: number;
	selectedEdge: number;
	/** Lit from outside (a "worth a look" item), when nothing is hovered or selected. */
	lit: Lit | null;
	focus: FocusLayout | null;
	/** Remembers the camera across visits while this stays the same. */
	cameraKey: string;
	/** Screen pixels on the right taken by an open card: fits leave them free. */
	rightInset: number;
	onSelect: (node: number) => void;
	onSelectEdge: (edge: number) => void;
	onOpen: (node: number) => void;
}

const DURATION = 420;
/** Room kept under the map when it's fitted, for the legend. */
const FIT_BOTTOM = 56;
let rememberedCamera: { key: string; cam: Camera } | null = null;

interface CamAnim {
	from: Camera;
	to: Camera;
	t0: number;
}
interface NodeAnim {
	fx: Float32Array;
	fy: Float32Array;
	ff: Float32Array;
	tx: Float32Array;
	ty: Float32Array;
	tf: Float32Array;
	t0: number;
}

export const MapCanvas = forwardRef<MapCanvasHandle, Props>(function MapCanvas(props, ref) {
	const box = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const live = useRef(props);
	live.current = props;

	// Mutable scene state: drawing reads it, events change it, React never re-renders for it.
	const st = useRef<{
		w: number;
		h: number;
		dpr: number;
		cam: Camera;
		fitK: number;
		x: Float32Array;
		y: Float32Array;
		fade: Float32Array;
		homeX: Float32Array;
		homeY: Float32Array;
		clusterTop: Float32Array;
		clusterBottom: Float32Array;
		hover: number;
		hoverEdge: number;
		camAnim: CamAnim | null;
		nodeAnim: NodeAnim | null;
		raf: number;
		theme: ReturnType<typeof readTheme> | null;
		atlas: CoverAtlas | null;
		model: MapModel | null;
		beforeFocus: Camera | null;
		hoverLit: { key: string; lit: Lit } | null;
	}>({
		w: 0,
		h: 0,
		dpr: 1,
		cam: { x: 0, y: 0, k: 1 },
		fitK: 1,
		x: new Float32Array(0),
		y: new Float32Array(0),
		fade: new Float32Array(0),
		homeX: new Float32Array(0),
		homeY: new Float32Array(0),
		clusterTop: new Float32Array(0),
		clusterBottom: new Float32Array(0),
		hover: -1,
		hoverEdge: -1,
		camAnim: null,
		nodeAnim: null,
		raf: 0,
		theme: null,
		atlas: null,
		model: null,
		beforeFocus: null,
		hoverLit: null,
	});

	const schedule = () => {
		const s = st.current;
		if (!s.raf) s.raf = requestAnimationFrame(frame);
	};

	function frame(now: number) {
		const s = st.current;
		s.raf = 0;
		const c = canvas.current;
		const p = live.current;
		if (!c || !s.model || s.w === 0) return;
		let moving = false;
		if (s.camAnim) {
			const t = Math.min(1, (now - s.camAnim.t0) / DURATION);
			s.cam = lerpCamera(s.camAnim.from, s.camAnim.to, ease(t));
			if (t >= 1) s.camAnim = null;
			else moving = true;
		}
		if (s.nodeAnim) {
			const a = s.nodeAnim;
			const t = Math.min(1, (now - a.t0) / DURATION);
			const e = ease(t);
			for (let i = 0; i < s.x.length; i++) {
				s.x[i] = a.fx[i]! + (a.tx[i]! - a.fx[i]!) * e;
				s.y[i] = a.fy[i]! + (a.ty[i]! - a.fy[i]!) * e;
				s.fade[i] = a.ff[i]! + (a.tf[i]! - a.ff[i]!) * e;
			}
			if (t >= 1) s.nodeAnim = null;
			else moving = true;
		}
		const ctx = c.getContext("2d");
		if (!ctx) return;
		// A work faded out (by focus) can't stay hovered.
		if (s.hover >= 0 && s.fade[s.hover]! < 0.5) s.hover = -1;
		if (s.hoverEdge >= 0) {
			const e = s.model.edges[s.hoverEdge]!;
			if (Math.min(s.fade[e.a]!, s.fade[e.b]!) < 0.5) s.hoverEdge = -1;
		}
		const scene: Scene = {
			model: s.model,
			vis: p.vis,
			x: s.x,
			y: s.y,
			fade: s.fade,
			cam: s.cam,
			w: s.w,
			h: s.h,
			dpr: s.dpr,
			hover: s.hover,
			selected: p.selected,
			selectedEdge: p.selectedEdge,
			hoverEdge: s.hoverEdge,
			lit: currentLit(),
			reasons: s.hover >= 0 || p.selected >= 0 || s.hoverEdge >= 0,
			focus: p.focus !== null,
			theme: s.theme ?? (s.theme = readTheme()),
			atlas: s.atlas!,
			clusterTop: s.clusterTop,
			clusterBottom: s.clusterBottom,
			now,
		};
		const fading = render(ctx, scene);
		s.atlas!.pump();
		if (moving || fading) schedule();
	}

	/** What stays lit: the hovered node's neighbourhood, else the selection's, else what the page lit. */
	function currentLit(): Lit | null {
		const s = st.current;
		const p = live.current;
		const model = s.model!;
		if (s.hoverEdge >= 0) {
			const nodes = new Uint8Array(model.nodes.length);
			const edges = new Uint8Array(model.edges.length);
			const e = model.edges[s.hoverEdge]!;
			nodes[e.a] = 1;
			nodes[e.b] = 1;
			edges[s.hoverEdge] = 1;
			return { nodes, edges };
		}
		// In focus everything shown belongs together: only hovering dims the rest.
		const centre = s.hover >= 0 ? s.hover : p.focus ? -1 : p.selected;
		if (centre >= 0) {
			const key = `${centre}|${p.vis.edge.length}|${visKey(p.vis)}`;
			if (s.hoverLit?.key !== key) s.hoverLit = { key, lit: neighbourhood(model, p.vis, centre) };
			return s.hoverLit.lit;
		}
		if (p.selectedEdge >= 0) {
			const nodes = new Uint8Array(model.nodes.length);
			const edges = new Uint8Array(model.edges.length);
			const e = model.edges[p.selectedEdge]!;
			nodes[e.a] = 1;
			nodes[e.b] = 1;
			edges[p.selectedEdge] = 1;
			return { nodes, edges };
		}
		return p.lit;
	}

	// --- the model: positions start at the layout, the camera where you left it (or the whole map) ---
	useLayoutEffect(() => {
		const s = st.current;
		const m = props.model;
		if (s.model === m) return;
		const firstTime = s.model === null;
		s.model = m;
		const n = m.nodes.length;
		s.homeX = Float32Array.from(m.nodes, (x) => x.x);
		s.homeY = Float32Array.from(m.nodes, (x) => x.y);
		s.x = Float32Array.from(s.homeX);
		s.y = Float32Array.from(s.homeY);
		s.fade = new Float32Array(n).fill(1);
		s.clusterTop = new Float32Array(m.view.clusters.length).fill(Infinity);
		s.clusterBottom = new Float32Array(m.view.clusters.length).fill(-Infinity);
		m.nodes.forEach((x) => {
			if (x.cluster < 0 || x.type !== "work") return;
			s.clusterTop[x.cluster] = Math.min(s.clusterTop[x.cluster]!, x.y - x.h / 2);
			s.clusterBottom[x.cluster] = Math.max(s.clusterBottom[x.cluster]!, x.y + x.h / 2);
		});
		s.nodeAnim = null;
		s.hover = -1;
		s.hoverEdge = -1;
		s.hoverLit = null;
		if (!s.atlas) s.atlas = new CoverAtlas(schedule);
		if (firstTime) sizeToBox();
		const fitted = fitBounds(m.bounds, s.w || 800, s.h || 600, 48, 1.6, FIT_BOTTOM, props.rightInset);
		s.fitK = fitted.k;
		// Opening the map: where you left it, else the whole map. A refresh while it's open stays put.
		if (firstTime) s.cam = rememberedCamera?.key === props.cameraKey ? rememberedCamera.cam : fitted;
		schedule();
	}, [props.model]);

	// Anything the page changed: draw again.
	useEffect(() => {
		st.current.hoverLit = null;
		schedule();
	});

	// Remember where you were, for next time.
	useEffect(
		() => () => {
			const s = st.current;
			cancelAnimationFrame(s.raf);
			s.raf = 0;
			if (!live.current.focus) rememberedCamera = { key: live.current.cameraKey, cam: s.cam };
			else if (s.beforeFocus) rememberedCamera = { key: live.current.cameraKey, cam: s.beforeFocus };
		},
		[],
	);

	// --- focus: the neighbourhood moves into its own layout; the rest fades away ---
	useLayoutEffect(() => {
		const s = st.current;
		if (!s.model) return;
		const f = props.focus;
		const n = s.model.nodes.length;
		const tx = Float32Array.from(s.homeX);
		const ty = Float32Array.from(s.homeY);
		const tf = new Float32Array(n).fill(f ? 0 : 1);
		if (f) {
			for (const i of f.nodes) {
				tx[i] = f.x.get(i)!;
				ty[i] = f.y.get(i)!;
				tf[i] = 1;
			}
		}
		const same = s.x.every((v, i) => v === tx[i]) && s.y.every((v, i) => v === ty[i]) && s.fade.every((v, i) => v === tf[i]);
		if (same) return;
		if (f && !s.beforeFocus) s.beforeFocus = s.cam;
		s.hover = -1;
		s.hoverEdge = -1;
		const target = f ? fitBounds(boundsOf(s.model.nodes, f.nodes, tx, ty), s.w, s.h, 70, 1.5, FIT_BOTTOM, live.current.rightInset) : (s.beforeFocus ?? s.cam);
		if (!f) s.beforeFocus = null;
		if (reducedMotion()) {
			s.x = tx;
			s.y = ty;
			s.fade = tf;
			s.cam = target;
		} else {
			const now = performance.now();
			s.nodeAnim = { fx: Float32Array.from(s.x), fy: Float32Array.from(s.y), ff: Float32Array.from(s.fade), tx, ty, tf, t0: now };
			s.camAnim = { from: s.cam, to: target, t0: now };
		}
		schedule();
	}, [props.focus]);

	// --- size and theme ---
	function sizeToBox() {
		const s = st.current;
		const el = box.current;
		const c = canvas.current;
		if (!el || !c) return;
		const r = el.getBoundingClientRect();
		s.dpr = window.devicePixelRatio || 1;
		s.w = Math.max(1, Math.round(r.width));
		s.h = Math.max(1, Math.round(r.height));
		c.width = Math.round(s.w * s.dpr);
		c.height = Math.round(s.h * s.dpr);
		c.style.width = `${s.w}px`;
		c.style.height = `${s.h}px`;
		if (s.model) s.fitK = fitBounds(s.model.bounds, s.w, s.h, 48, 1.6, FIT_BOTTOM).k;
	}

	useEffect(() => {
		const ro = new ResizeObserver(() => {
			sizeToBox();
			schedule();
		});
		if (box.current) ro.observe(box.current);
		const mo = new MutationObserver(() => {
			st.current.theme = readTheme();
			schedule();
		});
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
		return () => {
			ro.disconnect();
			mo.disconnect();
		};
	}, []);

	// --- finding what's under the pointer ---
	function nodeAt(px: number, py: number): number {
		const s = st.current;
		const m = s.model;
		if (!m) return -1;
		const { vis } = live.current;
		const [mx, my] = toMap(s.cam, s.w, s.h, px, py);
		const k = s.cam.k;
		const covers = k >= LOD.covers;
		let best = -1;
		let bestD = Infinity;
		for (let i = m.nodes.length - 1; i >= 0; i--) {
			if (!vis.node[i] || s.fade[i]! < 0.5) continue;
			const n = m.nodes[i]!;
			const dx = Math.abs(mx - s.x[i]!);
			const dy = Math.abs(my - s.y[i]!);
			let hit: boolean;
			if (n.type !== "work") hit = Math.hypot(dx, dy) * k <= 9;
			else if (covers) hit = dx <= n.w / 2 + 2 / k && dy <= n.h / 2 + 2 / k;
			else hit = Math.hypot(dx, dy) * k <= Math.max(5, n.w * k * 0.55 + 2);
			if (!hit) continue;
			// Hubs are small: when one sits on top of a cover, the nearer centre wins.
			const d = Math.hypot(dx, dy) - (n.type === "work" ? 0 : 6 / k);
			if (d < bestD) {
				bestD = d;
				best = i;
			}
		}
		return best;
	}

	function edgeAt(px: number, py: number): number {
		const s = st.current;
		const m = s.model;
		if (!m) return -1;
		const { vis } = live.current;
		const lit = currentLit();
		const k = s.cam.k;
		const [mx, my] = toMap(s.cam, s.w, s.h, px, py);
		let best = -1;
		let bestD = 5 / k;
		m.edges.forEach((e, i) => {
			if (!vis.drawn[i] || Math.min(s.fade[e.a]!, s.fade[e.b]!) < 0.5) return;
			if (lit && !lit.edges[i] && s.hover < 0) return;
			const ax = s.x[e.a]!;
			const ay = s.y[e.a]!;
			const bx = s.x[e.b]!;
			const by = s.y[e.b]!;
			const vx = bx - ax;
			const vy = by - ay;
			const len2 = vx * vx + vy * vy || 1;
			const t = Math.max(0, Math.min(1, ((mx - ax) * vx + (my - ay) * vy) / len2));
			let d = Math.hypot(ax + vx * t - mx, ay + vy * t - my);
			if (e.type === "note") {
				// Note ties bow: measure from the curve's middle too.
				const cxm = (ax + bx) / 2 - vy * 0.08;
				const cym = (ay + by) / 2 + vx * 0.08;
				d = Math.min(d, Math.hypot(cxm - mx, cym - my));
			}
			if (d < bestD) {
				bestD = d;
				best = i;
			}
		});
		return best;
	}

	// --- pointer, wheel and pinch ---
	useEffect(() => {
		const c = canvas.current;
		if (!c) return;
		const s = st.current;
		let down: { x: number; y: number; node: number; moved: boolean; cam: Camera; id: number; nx: number; ny: number } | null = null;
		let gesture: { k: number; x: number; y: number } | null = null;
		const local = (e: { clientX: number; clientY: number }) => {
			const r = c.getBoundingClientRect();
			return [e.clientX - r.left, e.clientY - r.top] as const;
		};
		const stopAnims = () => {
			s.camAnim = null;
		};

		const onPointerDown = (e: PointerEvent) => {
			if (e.button !== 0) return;
			const [px, py] = local(e);
			const node = nodeAt(px, py);
			down = { x: px, y: py, node, moved: false, cam: s.cam, id: e.pointerId, nx: node >= 0 ? s.x[node]! : 0, ny: node >= 0 ? s.y[node]! : 0 };
			c.setPointerCapture(e.pointerId);
			stopAnims();
		};
		const onPointerMove = (e: PointerEvent) => {
			const [px, py] = local(e);
			if (down && e.pointerId === down.id) {
				if (!down.moved && Math.hypot(px - down.x, py - down.y) < 4) return;
				down.moved = true;
				c.style.cursor = "grabbing";
				const k = s.cam.k;
				if (down.node >= 0 && live.current.model.nodes[down.node]!.type === "work" && !live.current.focus) {
					// Nudge a work: it moves alone, and keeps clear of the others when dropped.
					s.x[down.node] = down.nx + (px - down.x) / k;
					s.y[down.node] = down.ny + (py - down.y) / k;
					s.homeX[down.node] = s.x[down.node]!;
					s.homeY[down.node] = s.y[down.node]!;
				} else {
					s.cam = { ...down.cam, x: down.cam.x - (px - down.x) / k, y: down.cam.y - (py - down.y) / k };
				}
				schedule();
				return;
			}
			const node = nodeAt(px, py);
			const edgeIdx = node < 0 ? edgeAt(px, py) : -1;
			if (node !== s.hover || edgeIdx !== s.hoverEdge) {
				s.hover = node;
				s.hoverEdge = edgeIdx;
				schedule();
			}
		};
		const onPointerUp = (e: PointerEvent) => {
			if (!down || e.pointerId !== down.id) return;
			const was = down;
			down = null;
			c.style.cursor = "";
			if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
			if (was.moved) {
				if (was.node >= 0) nudgeClear(was.node);
				return;
			}
			const [px, py] = local(e);
			const node = nodeAt(px, py);
			if (node >= 0) live.current.onSelect(node);
			else {
				const edgeIdx = edgeAt(px, py);
				if (edgeIdx >= 0) live.current.onSelectEdge(edgeIdx);
				else live.current.onSelect(-1);
			}
		};
		const onLeave = () => {
			if (s.hover >= 0 || s.hoverEdge >= 0) {
				s.hover = -1;
				s.hoverEdge = -1;
				schedule();
			}
		};
		const onDouble = (e: MouseEvent) => {
			const [px, py] = local(e);
			const node = nodeAt(px, py);
			if (node >= 0) live.current.onOpen(node);
		};

		const minK = () => minZoom(s.fitK);
		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			stopAnims();
			const [px, py] = local(e);
			const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? s.h : 1;
			if (e.ctrlKey || e.metaKey) {
				// A pinch (Chromium sends it as ctrl+wheel) or ⌘-scroll with a mouse.
				if (gesture) return;
				const dy = e.deltaY * unit;
				s.cam = zoomAt(s.cam, s.w, s.h, px, py, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0025)), minK());
			} else {
				s.cam = { ...s.cam, x: s.cam.x + (e.deltaX * unit) / s.cam.k, y: s.cam.y + (e.deltaY * unit) / s.cam.k };
			}
			s.hover = -1;
			s.hoverEdge = -1;
			schedule();
		};
		// WebKit's pinch: gesture events with a running scale.
		type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };
		const onGestureStart = (e: Event) => {
			e.preventDefault();
			const g = e as GestureEvent;
			const [px, py] = local(g);
			gesture = { k: s.cam.k, x: px, y: py };
			stopAnims();
		};
		const onGestureChange = (e: Event) => {
			e.preventDefault();
			const g = e as GestureEvent;
			if (!gesture) return;
			const target = gesture.k * g.scale;
			s.cam = zoomAt(s.cam, s.w, s.h, gesture.x, gesture.y, target / s.cam.k, minK());
			schedule();
		};
		const onGestureEnd = (e: Event) => {
			e.preventDefault();
			gesture = null;
		};

		c.addEventListener("pointerdown", onPointerDown);
		c.addEventListener("pointermove", onPointerMove);
		c.addEventListener("pointerup", onPointerUp);
		c.addEventListener("pointercancel", onPointerUp);
		c.addEventListener("pointerleave", onLeave);
		c.addEventListener("dblclick", onDouble);
		c.addEventListener("wheel", onWheel, { passive: false });
		c.addEventListener("gesturestart", onGestureStart);
		c.addEventListener("gesturechange", onGestureChange);
		c.addEventListener("gestureend", onGestureEnd);
		return () => {
			c.removeEventListener("pointerdown", onPointerDown);
			c.removeEventListener("pointermove", onPointerMove);
			c.removeEventListener("pointerup", onPointerUp);
			c.removeEventListener("pointercancel", onPointerUp);
			c.removeEventListener("pointerleave", onLeave);
			c.removeEventListener("dblclick", onDouble);
			c.removeEventListener("wheel", onWheel);
			c.removeEventListener("gesturestart", onGestureStart);
			c.removeEventListener("gesturechange", onGestureChange);
			c.removeEventListener("gestureend", onGestureEnd);
		};
	}, []);

	/** After a drag, push the dropped work out of anything it landed on (the others stay put). */
	function nudgeClear(i: number) {
		const s = st.current;
		const m = s.model!;
		const me = m.nodes[i]!;
		for (let pass = 0; pass < 30; pass++) {
			let moved = false;
			for (let j = 0; j < m.nodes.length; j++) {
				if (j === i || !live.current.vis.node[j]) continue;
				const o = m.nodes[j]!;
				const dx = s.x[i]! - s.x[j]!;
				const dy = s.y[i]! - s.y[j]!;
				const ox = (me.w + o.w) / 2 + 4 - Math.abs(dx);
				const oy = (me.h + o.h) / 2 + 4 - Math.abs(dy);
				if (ox <= 0 || oy <= 0) continue;
				moved = true;
				if (ox < oy) s.x[i]! += (dx >= 0 ? 1 : -1) * ox;
				else s.y[i]! += (dy >= 0 ? 1 : -1) * oy;
			}
			if (!moved) break;
		}
		s.homeX[i] = s.x[i]!;
		s.homeY[i] = s.y[i]!;
		schedule();
	}

	const flyCam = (to: Camera) => {
		const s = st.current;
		if (reducedMotion()) {
			s.cam = to;
			s.camAnim = null;
		} else s.camAnim = { from: s.cam, to, t0: performance.now() };
		schedule();
	};

	useImperativeHandle(ref, () => ({
		fit(animate = true) {
			const s = st.current;
			if (!s.model) return;
			const f = live.current.focus;
			const b = f ? boundsOf(s.model.nodes, f.nodes, s.x, s.y) : s.model.bounds;
			const to = fitBounds(b, s.w, s.h, f ? 70 : 48, f ? 1.5 : 1.6, FIT_BOTTOM, live.current.rightInset);
			if (animate) flyCam(to);
			else {
				s.cam = to;
				schedule();
			}
		},
		zoomBy(factor) {
			const s = st.current;
			flyCam(zoomAt(s.cam, s.w, s.h, s.w / 2, s.h / 2, factor, minZoom(s.fitK)));
		},
		flyTo(nodes, opts = {}) {
			const s = st.current;
			if (!s.model || !nodes.length) return;
			const b = boundsOf(s.model.nodes, nodes, s.x, s.y);
			const to = fitBounds(b, s.w, s.h, 90, opts.maxK ?? 1.4, 0, live.current.rightInset);
			if (opts.minK && to.k < opts.minK) to.k = opts.minK;
			flyCam(to);
		},
		reveal(node, avoid) {
			const s = st.current;
			if (!s.model) return;
			// From where the camera is headed, if it's moving.
			const cam = { ...(s.camAnim ? s.camAnim.to : s.cam) };
			const n = s.model.nodes[node]!;
			const hw = (n.w * cam.k) / 2 + 6;
			const hh = (n.h * cam.k) / 2 + 6;
			let sx = (s.x[node]! - cam.x) * cam.k + s.w / 2;
			let sy = (s.y[node]! - cam.y) * cam.k + s.h / 2;
			const m = 70;
			const startX = sx;
			const startY = sy;
			if (sx < m || sx > s.w - m || sy < m || sy > s.h - m) {
				sx = Math.min(Math.max(sx, m), s.w - m);
				sy = Math.min(Math.max(sy, m), s.h - m);
			}
			// Not under the card: to its left, or under it when there's no room on the left.
			const gap = 24;
			if (avoid && sx + hw > avoid.left - gap && sx - hw < avoid.right + gap && sy + hh > avoid.top - gap && sy - hh < avoid.bottom + gap) {
				const left = avoid.left - gap - hw;
				if (left >= m) sx = Math.min(sx, left);
				else sy = Math.max(sy, avoid.bottom + gap + hh);
			}
			if (sx === startX && sy === startY) return;
			flyCam({ ...cam, x: cam.x - (sx - startX) / cam.k, y: cam.y - (sy - startY) / cam.k });
		},
		positions() {
			return { x: st.current.x, y: st.current.y };
		},
	}));

	return (
		<div ref={box} className="map-canvas">
			<canvas ref={canvas} aria-label="Map of your library" role="img" />
		</div>
	);
});

/** A cheap fingerprint of what's visible, so a neighbourhood is worked out again only when it changes. */
const visKeys = new WeakMap<Visibility, string>();
let visSeq = 0;
function visKey(v: Visibility): string {
	let key = visKeys.get(v);
	if (!key) visKeys.set(v, (key = String(++visSeq)));
	return key;
}
