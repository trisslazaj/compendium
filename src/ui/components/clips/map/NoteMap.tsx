import { openThread } from "../../Thread";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ClipView } from "../../../../shared/rpc";
import { api } from "../../../rpc";
import { useUiActions } from "../../../state";
import { CLIP_KEYS, clipImageSrc } from "../../../lib/clips";
import { relDay } from "../../../lib/format";
import { useKeys } from "../../../lib/keys";
import { isSquare } from "../../../lib/kinds";
import { Cover } from "../../Cover";
import { WorkLine } from "../ClipRow";
import { ClipText } from "../ClipText";
import { Composer, XIcon, type PickedWork } from "../Composer";
import { Lightbox } from "../Lightbox";
import { NotePicker } from "../NotePicker";
import { ENTRY_LABEL, RelatedGlyph, relatedMeta, relatedTitle } from "../related";
import { useClipActions } from "../useClipActions";
import { ease, fitBounds, lerpCamera, minZoom, toMap, toScreen, zoomAt, type Bounds, type Camera } from "./camera";
import { distanceToThread, edgePoint, fold, guessHeight, guessMini, hang, layoutNoteMap, nearestInDirection, noteShape, threadBetween, type Box, type Dir, type NoteShape, type Size, type Thread } from "./layout";
import "./notemap.css";

// The Commonplace's map (docs/SPEC.md, "Commonplace", The map): the same notes as the list, gathered
// into one cluster by what you've related. Every thread is one you tied. Notes you've related sit
// together in the middle; the rest are packed around them. A card is as big as what it says. Drag
// one note onto another to relate them; click one to read it, see what it's related to and change
// that; point at a thread to cut it. Search and the work filter don't move anything: they keep the
// matching notes lit and dim the rest. Collapsed (the switch bottom right), every card is one line,
// its first words, and the same map takes a fraction of the room.
//
// Cards are ordinary elements in one layer that the camera moves and scales, so text stays text
// (sharp, selectable by assistive tech) and a card reads like the list's notes. Each is measured once it's
// drawn (its height follows its words), and the map is laid out from those sizes before it paints.
// Only the camera is kept out of React state: panning and pinching write the layer's transform
// directly.

const EMPTY: ClipView[] = [];
const DIRS: Record<string, Dir> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
/** Room the open card takes on the right (its 320 px and the gaps), kept free when the map frames something. */
const CARD_INSET = 344;
const PAD = 44;

/** Where you were, kept while the app is open: the camera (for the same notes and relations) and the selection. */
const remembered = { cam: null as Camera | null, sig: "", selected: null as string | null };
/** Card sizes measured on any visit, by note and by whether it was collapsed: coming back, the map is laid out right in its first frame. */
const measured = new Map<string, Size>();
const sizeKey = (mini: boolean, id: string) => `${mini ? "mini" : "full"}:${id}`;
/** Whether the cards are collapsed, remembered on this Mac like the theme. */
const MINI_KEY = "compendium-map-collapsed";
/** Collapsed cards sit this much closer together than full ones. */
const MINI_SPACING = 0.6;
/** How near the pointer comes to a thread to pick it out, and how far it can stray before letting go (screen pixels). */
const THREAD_NEAR = 9;
const THREAD_FAR = 30;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function NoteMap({
	workId,
	query,
	focusNote,
	filterWork,
	onOpenWork,
	onShowList,
}: {
	/** /commonplace?work=<id>: that work's notes stay lit. */
	workId: string | null;
	/** "Search notes": the notes saying it stay lit. */
	query: string;
	/** A note to open on (the list's "show on the map", the work page's "2 related"). */
	focusNote: string | null;
	/** The work a new note starts attached to, when the map is kept to one. */
	filterWork: PickedWork | null;
	onOpenWork: (workId: string) => void;
	/** Back to the list, where two notes are related (the empty map's one button). */
	onShowList: () => void;
}) {
	const actions = useClipActions();
	const { toast } = useUiActions();
	const map = useQuery({ queryKey: CLIP_KEYS.map, queryFn: () => api.getClipMap({}), placeholderData: keepPreviousData });
	const notes = map.data?.notes ?? EMPTY;
	const index = useMemo(() => new Map(notes.map((n, i) => [n.id, i])), [notes]);
	const pairs = useMemo(() => {
		const out: [number, number][] = [];
		for (const [a, b] of map.data?.relations ?? []) {
			const i = index.get(a);
			const j = index.get(b);
			if (i !== undefined && j !== undefined) out.push([i, j]);
		}
		return out;
	}, [map.data, index]);
	const [mini, setMini] = useState(() => localStorage.getItem(MINI_KEY) === "1");
	// A card is as wide as its words ask (noteShape) and as tall as it turns out, measured below.
	// Collapsed, it's one line as long as its first words: both ways measured.
	const shapes = useMemo(() => notes.map(noteShape), [notes]);
	const [known, setKnown] = useState<ReadonlyMap<string, Size>>(() => new Map(measured));
	const sizes = useMemo(
		() => notes.map((n, i) => known.get(sizeKey(mini, n.id)) ?? (mini ? guessMini(n) : { w: shapes[i]!.width, h: guessHeight(n, shapes[i]!) })),
		[notes, shapes, known, mini],
	);
	const layout = useMemo(() => layoutNoteMap(sizes, pairs, mini ? MINI_SPACING : 1), [sizes, pairs, mini]);
	const threads = useMemo(() => {
		const box = (i: number): Box => ({ x: layout.x[i]!, y: layout.y[i]!, w: layout.w[i]!, h: layout.h[i]! });
		return pairs.map(([a, b]) => ({ a, b, ...threadBetween(box(a), box(b)) }));
	}, [pairs, layout]);
	const sig = `${notes.length}:${pairs.map((p) => p.join("-")).join(",")}`;

	const [selectedId, setSelectedId] = useState<string | null>(focusNote ?? remembered.selected);
	const [editing, setEditing] = useState(false);
	const [composing, setComposing] = useState(false);
	const [relating, setRelating] = useState(false);
	const [hoverId, setHoverId] = useState<string | null>(null);
	const [dragFrom, setDragFrom] = useState<string | null>(null);
	const [dropOn, setDropOn] = useState<string | null>(null);
	/** The thread under the pointer, and where its scissors sit on screen. */
	const [hot, setHot] = useState<{ a: string; b: string; sx: number; sy: number } | null>(null);
	/** The relation just made ("a|b"): its thread and its two cards show it for a moment. */
	const [fresh, setFresh] = useState<string | null>(null);
	/** Cards glide to a new place only once the map has been on screen for a frame. */
	const [settled, setSettled] = useState(false);
	const [big, setBig] = useState<NonNullable<ClipView["image"]> | null>(null);
	const selected = selectedId ? (index.get(selectedId) ?? -1) : -1;
	const note = selected >= 0 ? notes[selected]! : null;
	useEffect(() => {
		remembered.selected = selectedId;
	}, [selectedId]);

	const select = useCallback((id: string | null) => {
		setSelectedId(id);
		setEditing(false);
		setComposing(false);
		setRelating(false);
	}, []);

	// --- what's lit: the search and the work filter dim everything else, and move nothing ---
	const lit = useMemo(() => {
		const q = fold(query.trim());
		if (!q && !workId) return null;
		const set = new Set<number>();
		notes.forEach((n, i) => {
			if (workId && !n.works.some((w) => w.workId === workId)) return;
			if (q && !fold(n.body).includes(q)) return;
			set.add(i);
		});
		return set;
	}, [notes, query, workId]);

	// --- the camera ---
	const stage = useRef<HTMLDivElement>(null);
	const layer = useRef<HTMLDivElement>(null);
	const band = useRef<SVGGElement>(null);
	const view = useRef({ cam: { x: 0, y: 0, k: 1 } as Camera, w: 0, h: 0, raf: 0, ready: false });
	const live = useRef({ layout, notes, index, threads, cardOpen: false, picking: null as string | null, hot: false });
	const cardOpen = note !== null || composing;
	live.current = { layout, notes, index, threads, cardOpen, picking: relating && note ? note.id : null, hot: hot !== null };

	const apply = useCallback(() => {
		const { cam, w, h } = view.current;
		if (layer.current) layer.current.style.transform = `translate(${w / 2 - cam.x * cam.k}px, ${h / 2 - cam.y * cam.k}px) scale(${cam.k})`;
		// The scissors are placed on screen: when the map moves under them, they go.
		if (live.current.hot) setHot(null);
	}, []);

	// Every card's size, read before the map paints; one that changed lays the map out again, still
	// before paint. (A card's size depends only on its note and on whether it's collapsed, so this
	// runs when either changes.)
	useLayoutEffect(() => {
		const el = layer.current;
		if (!el) return;
		let next: Map<string, Size> | null = null;
		for (const card of el.querySelectorAll<HTMLElement>("[data-note]")) {
			const key = sizeKey(mini, card.dataset.note!);
			const size = { w: card.offsetWidth, h: card.offsetHeight };
			if (!size.h) continue;
			const was = known.get(key);
			if (was?.w === size.w && was.h === size.h) continue;
			measured.set(key, size);
			(next ??= new Map(known)).set(key, size);
		}
		if (next) setKnown(next);
	}, [notes, known, mini]);

	// Collapsing or opening the cards changes the whole map's size: once it has been laid out from
	// the cards as they now are, show it from where it opens.
	const reframe = useRef(false);
	const toggleMini = (to: boolean) => {
		if (to === mini) return;
		localStorage.setItem(MINI_KEY, to ? "1" : "0");
		reframe.current = true;
		setMini(to);
	};
	useEffect(() => {
		if (!reframe.current || !view.current.ready || !notes.every((n) => known.has(sizeKey(mini, n.id)))) return;
		reframe.current = false;
		const i = selectedId ? index.get(selectedId) : undefined;
		fly(home(), 420);
		if (i !== undefined) setTimeout(() => reveal(i), 440);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [layout]);
	useEffect(() => {
		if (!notes.length) return;
		let inner = 0;
		const outer = requestAnimationFrame(() => {
			inner = requestAnimationFrame(() => setSettled(true));
		});
		return () => {
			cancelAnimationFrame(outer);
			cancelAnimationFrame(inner);
		};
	}, [notes.length > 0]);
	const stopFly = useCallback(() => {
		cancelAnimationFrame(view.current.raf);
	}, []);
	const fly = useCallback(
		(to: Camera, ms = 420) => {
			const v = view.current;
			stopFly();
			if (ms <= 0 || reducedMotion()) {
				v.cam = to;
				apply();
				return;
			}
			const from = v.cam;
			const t0 = performance.now();
			const step = (now: number) => {
				const t = Math.min(1, (now - t0) / ms);
				v.cam = lerpCamera(from, to, ease(t));
				apply();
				if (t < 1) v.raf = requestAnimationFrame(step);
			};
			v.raf = requestAnimationFrame(step);
		},
		[apply, stopFly],
	);
	const inset = () => (live.current.cardOpen ? CARD_INSET : 0);
	const fitK = () => fitBounds(live.current.layout.bounds, view.current.w, view.current.h, PAD).k;

	/** The camera the map opens on: all of it while that's still readable, else the threads, else its middle (the newest notes). */
	const home = useCallback((): Camera => {
		const { w, h } = view.current;
		const l = live.current.layout;
		const whole = fitBounds(l.bounds, w, h, PAD, 1, 0, inset());
		if (whole.k >= 0.45) return whole;
		if (l.threads.length) {
			const box = l.threads.reduce<Bounds>(
				(b, t) => ({ minX: Math.min(b.minX, t.bounds.minX), minY: Math.min(b.minY, t.bounds.minY), maxX: Math.max(b.maxX, t.bounds.maxX), maxY: Math.max(b.maxY, t.bounds.maxY) }),
				{ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
			);
			return fitBounds(box, w, h, PAD + 40, 0.9, 0, inset());
		}
		const k = 0.66;
		return { k, x: (l.bounds.minX + l.bounds.maxX) / 2 + inset() / (2 * k), y: (l.bounds.minY + l.bounds.maxY) / 2 };
	}, []);

	/** Frames these notes (leaving the open card's width free), no closer than maxK and no further out than they need. */
	const frame = useCallback(
		(indices: Iterable<number>, maxK = 1) => {
			const l = live.current.layout;
			const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
			for (const i of indices) {
				b.minX = Math.min(b.minX, l.x[i]! - l.w[i]! / 2);
				b.maxX = Math.max(b.maxX, l.x[i]! + l.w[i]! / 2);
				b.minY = Math.min(b.minY, l.y[i]! - l.h[i]! / 2);
				b.maxY = Math.max(b.maxY, l.y[i]! + l.h[i]! / 2);
			}
			if (b.minX === Infinity) return;
			fly(fitBounds(b, view.current.w, view.current.h, PAD + 28, maxK, 0, inset()));
		},
		[fly],
	);

	/** Brings a note into view if it isn't (or is under the open card), without changing the zoom unless it's too far out to read. */
	const reveal = useCallback(
		(i: number) => {
			const v = view.current;
			const l = live.current.layout;
			if (i < 0 || i >= l.x.length) return;
			const k = Math.max(v.cam.k, 0.6);
			const cam = { ...v.cam, k };
			const [sx, sy] = toScreen(cam, v.w, v.h, l.x[i]!, l.y[i]!);
			const halfW = (l.w[i]! / 2) * k + 24;
			const halfH = (l.h[i]! / 2) * k + 24;
			const right = v.w - inset();
			let dx = 0;
			let dy = 0;
			if (sx - halfW < 0) dx = sx - halfW;
			else if (sx + halfW > right) dx = sx + halfW - right;
			if (sy - halfH < 0) dy = sy - halfH;
			else if (sy + halfH > v.h) dy = sy + halfH - v.h;
			if (!dx && !dy && k === v.cam.k) return;
			fly({ k, x: cam.x + dx / k, y: cam.y + dy / k }, 320);
		},
		[fly],
	);

	// The stage's size; the first time it's known (and the notes are), the camera goes home, or back
	// to where you left it if nothing has changed since.
	useLayoutEffect(() => {
		const el = stage.current;
		if (!el) return;
		const measure = () => {
			const v = view.current;
			v.w = el.clientWidth;
			v.h = el.clientHeight;
			if (!v.ready && v.w > 0 && live.current.notes.length) {
				v.ready = true;
				v.cam = remembered.cam && remembered.sig === sig && !focusNote ? remembered.cam : home();
			}
			apply();
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
		// sig: a camera is only restored for the notes it was left on.
	}, [apply, home, sig, focusNote, notes.length > 0]);
	useEffect(
		() => () => {
			remembered.cam = view.current.ready ? view.current.cam : null;
			remembered.sig = sig;
			stopFly();
		},
		[sig, stopFly],
	);

	// A note to show once the map has it and has been laid out: the one the list sent you to, one just
	// made, or one whose relations just changed.
	const pending = useRef<{ id: string; how: "thread" | "reveal" } | null>(focusNote ? { id: focusNote, how: "thread" } : null);
	// A selection that's gone (deleted, or its entry's text emptied) closes its card. Not one that's
	// on its way: a note just made is selected before the map has heard of it.
	useEffect(() => {
		if (map.data && !map.isFetching && selectedId && !index.has(selectedId) && pending.current?.id !== selectedId) setSelectedId(null);
	}, [map.data, map.isFetching, selectedId, index]);
	useEffect(() => {
		const p = pending.current;
		if (!p || !view.current.ready) return;
		const i = index.get(p.id);
		if (i === undefined) return;
		pending.current = null;
		const t = layout.thread[i]!;
		if (p.how === "thread" && t >= 0) frame(layout.threads[t]!.members);
		else reveal(i);
	}, [index, layout, frame, reveal]);
	useEffect(() => {
		if (focusNote) {
			pending.current = { id: focusNote, how: "thread" };
			setSelectedId(focusNote);
		}
	}, [focusNote]);

	// The search and the work filter fly to what they keep lit.
	const litKey = lit ? [...lit].join(",") : "";
	const firstLit = useRef(true);
	useEffect(() => {
		// Not on opening: the camera is where you left it (or on the note the list sent you to).
		if (firstLit.current) {
			firstLit.current = false;
			if (!query.trim()) return;
		}
		if (lit?.size && view.current.ready) frame(lit);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [litKey]);

	// --- relating by hand, and the things a card does ---
	const relate = useCallback(
		async (from: string, to: string) => {
			const a = live.current.notes[live.current.index.get(from) ?? -1];
			if (a?.related.some((r) => r.id === to)) return toast("Those two are already related.");
			pending.current = { id: from, how: "thread" };
			if (await actions.relate(from, to)) {
				setSelectedId(from);
				setRelating(false);
				setFresh([from, to].sort().join("|"));
			} else pending.current = null;
		},
		[actions, toast],
	);
	useEffect(() => {
		if (!fresh) return;
		const t = setTimeout(() => setFresh(null), 1600);
		return () => clearTimeout(t);
	}, [fresh]);

	const open = useCallback(
		(id: string) => {
			const n = live.current.notes[live.current.index.get(id) ?? -1];
			if (!n) return;
			if (n.source === "clip") {
				setSelectedId(id);
				setComposing(false);
				setRelating(false);
				setEditing(true);
			} else if (n.works[0]) onOpenWork(n.works[0].workId);
		},
		[onOpenWork],
	);

	// --- pointer, wheel and pinch ---
	const handlers = useRef({ select, open, relate });
	handlers.current = { select, open, relate };
	useEffect(() => {
		const el = stage.current;
		if (!el) return;
		const v = view.current;
		type Down = { id: number; x: number; y: number; cam: Camera; note: string | null; moved: boolean; pick: string | null };
		let down: Down | null = null;
		let gesture: { k: number; x: number; y: number } | null = null;
		let lastTap = { id: "", at: 0 };
		let over: string | null = null;
		const local = (e: { clientX: number; clientY: number }) => {
			const r = el.getBoundingClientRect();
			return [e.clientX - r.left, e.clientY - r.top] as const;
		};
		const noteAt = (target: EventTarget | null) => (target as Element | null)?.closest?.("[data-note]")?.getAttribute("data-note") ?? null;
		const minK = () => minZoom(fitK());
		const endDrag = () => {
			cancelAnimationFrame(edging);
			edging = 0;
			band.current?.setAttribute("visibility", "hidden");
			el.classList.remove("panning", "relating");
			over = null;
			setDragFrom(null);
			setDropOn(null);
		};

		/** A card as it is on screen right now. */
		const onScreen = (i: number): Box => {
			const l = live.current.layout;
			const [x, y] = toScreen(v.cam, v.w, v.h, l.x[i]!, l.y[i]!);
			return { x, y, w: l.w[i]! * v.cam.k, h: l.h[i]! * v.cam.k };
		};
		// Relating: a thread from the note you picked up to the pointer. Over another note it ties
		// itself to that note's edge, and the note lights.
		let at = { x: 0, y: 0, clientX: 0, clientY: 0 };
		const track = () => {
			if (!down?.note) return;
			const i = live.current.index.get(down.note);
			if (i === undefined) return;
			const hit = noteAt(document.elementFromPoint(at.clientX, at.clientY));
			const target = hit && hit !== down.note ? hit : null;
			const j = target ? live.current.index.get(target) : undefined;
			const from = onScreen(i);
			const t = j !== undefined ? threadBetween(from, onScreen(j)) : hang(...edgePoint(from, at.x, at.y), at.x, at.y);
			const g = band.current;
			if (g) {
				const [path, start, end] = g.children as unknown as [SVGPathElement, SVGCircleElement, SVGCircleElement];
				path.setAttribute("d", t.d);
				start.setAttribute("cx", String(t.x1));
				start.setAttribute("cy", String(t.y1));
				end.setAttribute("cx", String(t.x2));
				end.setAttribute("cy", String(t.y2));
				g.setAttribute("class", j !== undefined ? "tied" : "");
				g.setAttribute("visibility", "visible");
			}
			if (target !== over) {
				over = target;
				setDropOn(target);
			}
		};
		// Pointing at a thread picks it out and shows its scissors, halfway along. It stays picked
		// while the pointer is anywhere near it or them, so they can be reached.
		let picked: (Thread & { a: number; b: number }) | null = null;
		const pickThread = (e: PointerEvent) => {
			const target = e.target as Element | null;
			if (target?.closest?.("[data-ui]")) return;
			const [sx, sy] = local(e);
			const [mx, my] = toMap(v.cam, v.w, v.h, sx, sy);
			let next: typeof picked = null;
			if (!noteAt(target)) {
				if (picked && live.current.threads.includes(picked) && (distanceToThread(picked, mx, my) < THREAD_FAR / v.cam.k || Math.hypot(mx - picked.mx, my - picked.my) < THREAD_FAR / v.cam.k)) next = picked;
				else {
					let best = THREAD_NEAR / v.cam.k;
					for (const t of live.current.threads) {
						if (mx < Math.min(t.x1, t.x2) - best || mx > Math.max(t.x1, t.x2) + best || my < Math.min(t.y1, t.y2, t.cy) - best || my > Math.max(t.y1, t.y2, t.cy) + best) continue;
						const d = distanceToThread(t, mx, my);
						if (d < best) {
							best = d;
							next = t;
						}
					}
				}
			}
			if (next === picked) return;
			picked = next;
			if (!next) return setHot(null);
			const [hx, hy] = toScreen(v.cam, v.w, v.h, next.mx, next.my);
			setHot({ a: live.current.notes[next.a]!.id, b: live.current.notes[next.b]!.id, sx: hx, sy: hy });
		};
		const onLeave = () => {
			picked = null;
			if (live.current.hot) setHot(null);
		};
		// Held near an edge, the map slides under the pointer, so a note can be carried to one that's off screen.
		const EDGE = 56;
		let edging = 0;
		const edge = () => {
			edging = 0;
			if (!down?.moved || !down.note) return;
			const push = (d: number, size: number) => (d < EDGE ? d - EDGE : d > size - EDGE ? d - (size - EDGE) : 0);
			const dx = push(at.x, v.w);
			const dy = push(at.y, v.h);
			if (dx || dy) {
				v.cam = { ...v.cam, x: v.cam.x + (dx * 0.22) / v.cam.k, y: v.cam.y + (dy * 0.22) / v.cam.k };
				apply();
				track();
			}
			edging = requestAnimationFrame(edge);
		};

		const onDown = (e: PointerEvent) => {
			// The scissors are a button of their own.
			if (e.button !== 0 || (e.target as Element | null)?.closest?.("[data-ui]")) return;
			const [x, y] = local(e);
			// "Relate to…" is open in the card: a click on a note answers it. Read now, since the
			// click takes the keyboard from the list, which closes it.
			down = { id: e.pointerId, x, y, cam: v.cam, note: noteAt(e.target), moved: false, pick: live.current.picking };
			el.setPointerCapture(e.pointerId);
			stopFly();
			onLeave();
		};
		const onMove = (e: PointerEvent) => {
			if (!down) return pickThread(e);
			if (e.pointerId !== down.id) return;
			const [x, y] = local(e);
			if (!down.moved && Math.hypot(x - down.x, y - down.y) < 5) return;
			if (!down.moved) {
				down.moved = true;
				el.classList.add(down.note ? "relating" : "panning");
				if (down.note) setDragFrom(down.note);
			}
			if (!down.note) {
				v.cam = { ...down.cam, x: down.cam.x - (x - down.x) / v.cam.k, y: down.cam.y - (y - down.y) / v.cam.k };
				apply();
				return;
			}
			at = { x, y, clientX: e.clientX, clientY: e.clientY };
			track();
			if (!edging) edging = requestAnimationFrame(edge);
		};
		const onUp = (e: PointerEvent) => {
			if (!down || e.pointerId !== down.id) return;
			const d = down;
			down = null;
			if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
			const target = over;
			endDrag();
			if (d.moved) {
				if (d.note && target) void handlers.current.relate(d.note, target);
				return;
			}
			if (!d.note) return handlers.current.select(null);
			if (d.pick && d.pick !== d.note) return void handlers.current.relate(d.pick, d.note);
			// A second click on the same note soon after opens it.
			const now = performance.now();
			if (lastTap.id === d.note && now - lastTap.at < 400) {
				lastTap = { id: "", at: 0 };
				handlers.current.open(d.note);
			} else {
				lastTap = { id: d.note, at: now };
				handlers.current.select(d.note);
			}
		};
		const onCancel = () => {
			down = null;
			endDrag();
		};

		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			stopFly();
			const [px, py] = local(e);
			const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? v.h : 1;
			if (e.ctrlKey || e.metaKey) {
				// A pinch (Chromium sends it as ctrl+wheel) or ⌘-scroll with a mouse.
				if (gesture) return;
				v.cam = zoomAt(v.cam, v.w, v.h, px, py, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0025)), minK());
			} else {
				v.cam = { ...v.cam, x: v.cam.x + (e.deltaX * unit) / v.cam.k, y: v.cam.y + (e.deltaY * unit) / v.cam.k };
			}
			apply();
		};
		// WebKit's pinch: gesture events with a running scale.
		type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };
		const onGestureStart = (e: Event) => {
			e.preventDefault();
			const [px, py] = local(e as GestureEvent);
			gesture = { k: v.cam.k, x: px, y: py };
			stopFly();
		};
		const onGestureChange = (e: Event) => {
			e.preventDefault();
			if (!gesture) return;
			v.cam = zoomAt(v.cam, v.w, v.h, gesture.x, gesture.y, (gesture.k * (e as GestureEvent).scale) / v.cam.k, minK());
			apply();
		};
		const onGestureEnd = (e: Event) => {
			e.preventDefault();
			gesture = null;
		};

		el.addEventListener("pointerdown", onDown);
		el.addEventListener("pointermove", onMove);
		el.addEventListener("pointerup", onUp);
		el.addEventListener("pointercancel", onCancel);
		el.addEventListener("pointerleave", onLeave);
		el.addEventListener("wheel", onWheel, { passive: false });
		el.addEventListener("gesturestart", onGestureStart);
		el.addEventListener("gesturechange", onGestureChange);
		el.addEventListener("gestureend", onGestureEnd);
		return () => {
			el.removeEventListener("pointerdown", onDown);
			el.removeEventListener("pointermove", onMove);
			el.removeEventListener("pointerup", onUp);
			el.removeEventListener("pointercancel", onCancel);
			el.removeEventListener("pointerleave", onLeave);
			el.removeEventListener("wheel", onWheel);
			el.removeEventListener("gesturestart", onGestureStart);
			el.removeEventListener("gesturechange", onGestureChange);
			el.removeEventListener("gestureend", onGestureEnd);
		};
		// The stage is there once there are notes to draw.
	}, [apply, stopFly, notes.length > 0]);

	// --- keys: the arrows hop along the map, ↩ opens, Esc steps back out ---
	useKeys((e) => {
		const dir = DIRS[e.key];
		if (dir) {
			if (!notes.length) return;
			e.preventDefault();
			if (selected < 0) {
				// Nothing picked yet: the newest note in the biggest thread, else the newest note.
				const first = layout.threads[0]?.members[0] ?? 0;
				select(notes[first]!.id);
				reveal(first);
				return;
			}
			const related = new Set(notes[selected]!.related.map((r) => index.get(r.id)).filter((i): i is number => i !== undefined));
			const next = nearestInDirection(layout.x, layout.y, selected, dir, related);
			if (next >= 0) {
				select(notes[next]!.id);
				reveal(next);
			}
			return;
		}
		if (e.key === "Enter" && note) {
			e.preventDefault();
			open(note.id);
		} else if (e.key === "Escape" && (note || composing)) {
			e.preventDefault();
			select(null);
			// The card that was clicked keeps the keyboard, and a key pressed since would ring it.
			const active = document.activeElement;
			if (active instanceof HTMLElement && active.matches(".ncard")) active.blur();
		}
	});

	// The open card covers part of the map: keep the selected note out from under it.
	useEffect(() => {
		if (selected >= 0 && view.current.ready && !pending.current) reveal(selected);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [selectedId]);

	if (!map.data) return <div className="nmap" />;
	// The map is drawn from threads. With none, it would be every note at once, too small to read.
	if (pairs.length === 0) {
		return (
			<div className="nmap">
				<div className="empty">
					<b>{notes.length === 0 ? "Nothing kept yet" : "No threads yet"}</b>
					{notes.length === 0 ? "Notes you write in the list show up here." : "In the list, relate one note to another with the button beside it, and they're drawn here."}
					<div className="actions">
						<button type="button" className="btn" onClick={onShowList}>
							Show the List
						</button>
					</div>
				</div>
			</div>
		);
	}

	// What the selected note and the one under the pointer are related to: their threads and those
	// notes show it.
	const kin = new Set<string>();
	for (const id of [selectedId, hoverId, dragFrom]) for (const r of (id ? notes[index.get(id) ?? -1] : undefined)?.related ?? []) kin.add(r.id);
	const threadClass = (a: number, b: number) => {
		const ia = notes[a]!.id;
		const ib = notes[b]!.id;
		const pair = [ia, ib].sort().join("|");
		if (hot && [hot.a, hot.b].sort().join("|") === pair) return "hot";
		if (pair === fresh) return "lit fresh";
		if (ia === selectedId || ib === selectedId || ia === hoverId || ib === hoverId) return "lit";
		return lit && !lit.has(a) && !lit.has(b) ? "dim" : "";
	};

	return (
		<div className="nmap">
			<div className={`nmap-stage${relating && note ? " picking" : ""}`} ref={stage}>
				<div className={`nmap-layer${settled ? " settled" : ""}`} ref={layer}>
					<svg className="nmap-lines" aria-hidden="true">
						{threads.map((t) => (
							// Keyed by where it runs, so a thread that moved fades in once the cards have.
							<g key={`${notes[t.a]!.id}|${notes[t.b]!.id}|${t.d}`} className={threadClass(t.a, t.b)}>
								<path d={t.d} />
								<circle cx={t.x1} cy={t.y1} r="2.75" />
								<circle cx={t.x2} cy={t.y2} r="2.75" />
							</g>
						))}
					</svg>
					{notes.map((n, i) => (
						<MapCard
							key={n.id}
							note={n}
							shape={shapes[i]!}
							mini={mini}
							left={layout.x[i]! - layout.w[i]! / 2}
							top={layout.y[i]! - layout.h[i]! / 2}
							selected={n.id === selectedId}
							kin={kin.has(n.id)}
							tied={fresh !== null && fresh.split("|").includes(n.id)}
							dim={lit !== null && !lit.has(i)}
							dragging={n.id === dragFrom}
							drop={n.id === dropOn}
							onHover={setHoverId}
							onFocusKey={select}
							onOpenKey={open}
						/>
					))}
				</div>
				<svg className="nmap-band" aria-hidden="true">
					<g ref={band} visibility="hidden">
						<path />
						<circle r="3" />
						<circle r="3" />
					</g>
				</svg>
				{hot && (
					<button
						type="button"
						data-ui
						className="nmap-cut"
						style={{ transform: `translate(${hot.sx}px, ${hot.sy}px)` }}
						title="No longer related"
						aria-label="These two are no longer related"
						onClick={() => {
							setHot(null);
							void actions.unrelate(hot.a, hot.b);
						}}
					>
						<XIcon />
					</button>
				)}
			</div>

			<div className="nmap-tl">
				<button
					type="button"
					className="nmap-new"
					onClick={() => {
						select(null);
						setComposing(true);
					}}
				>
					<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
						<path d="M6 2v8M2 6h8" />
					</svg>
					New Note
				</button>
			</div>

			{(note || composing) && (
				<aside className="nmap-card" aria-label={composing ? "New note" : "Note"}>
					{composing ? (
						<div className="nc-edit">
							<Composer
								key="new"
								variant="edit"
								autoFocus
								placeholder="Something worth keeping…"
								initial={filterWork ? { body: "", works: [filterWork], image: null } : undefined}
								onSave={async (d) => {
									const made = await actions.create(d);
									if (!made) return false;
									pending.current = { id: made.id, how: made.related.length ? "thread" : "reveal" };
									select(made.id);
									return true;
								}}
								onCancel={() => select(null)}
							/>
						</div>
					) : note && editing ? (
						<div className="nc-edit">
							<Composer
								key={note.id}
								variant="edit"
								autoFocus
								selfId={note.id}
								placeholder="Something worth keeping…"
								initial={{ body: note.body, works: note.works, image: note.image, related: note.related }}
								onSave={async (d) => {
									pending.current = { id: note.id, how: "reveal" };
									const ok = await actions.update(note.id, d);
									if (ok) setEditing(false);
									else pending.current = null;
									return ok;
								}}
								onCancel={() => setEditing(false)}
								onDelete={() => {
									select(null);
									void actions.remove(note);
								}}
							/>
						</div>
					) : note ? (
						<>
							<button type="button" className="nc-close" title="Close (Esc)" aria-label="Close" onClick={() => select(null)}>
								<XIcon />
							</button>
							<div className="nc-scroll">
								<div className="nc-when">{note.source === "clip" ? relDay(note.createdAt) : ENTRY_LABEL[note.source]}</div>
								{note.image && (
									<button type="button" className="nc-pic" aria-label="Show the picture large" onClick={() => setBig(note.image)}>
										<img src={clipImageSrc(note.image)} alt="" draggable={false} />
									</button>
								)}
								{note.body && (
									<ClipText
										text={note.body}
										className={`nc-body serif${note.source === "entry_why" ? " why" : ""}`}
										onLink={(url) => void actions.openLink(note.id, url)}
									/>
								)}
								{note.works.length > 0 && (
									<div className="nc-works">
										{note.works.map((w) => (
											<WorkLine key={w.workId} work={w} onOpen={onOpenWork} />
										))}
									</div>
								)}

								<button className="intent-link thread-link" onClick={() => openThread(note.id)}>
									Follow thread ↗
								</button>
								<div className="nc-sec">
									<h3>
										<RelatedGlyph />
										Related
									</h3>
									{note.related.length === 0 && !relating && <p className="nc-none">Nothing yet. This note stands on its own.</p>}
									{note.related.map((r) => (
										<div key={r.id} className="nc-row">
											<button
												type="button"
												className="nc-row-main"
												title="Show this note"
												onClick={() => {
													const i = index.get(r.id);
													select(r.id);
													if (i !== undefined) reveal(i);
												}}
											>
												{r.image && <img src={clipImageSrc({ url: r.image })} alt="" draggable={false} />}
												<span className="nc-row-text">
													<span className="nc-row-title">{relatedTitle(r)}</span>
													{relatedMeta(r) && <span className="nc-row-meta">{relatedMeta(r)}</span>}
												</span>
											</button>
											<button
												type="button"
												className="nc-row-x"
												title="No longer related"
												aria-label={`No longer related to “${relatedTitle(r)}”`}
												onClick={() => void actions.unrelate(note.id, r.id)}
											>
												<XIcon />
											</button>
										</div>
									))}
									<div className="nc-relate">
										{relating ? (
											<NotePicker
												exclude={[note.id, ...note.related.map((r) => r.id)]}
												onPick={(other) => {
													setRelating(false);
													void relate(note.id, other.id);
												}}
												onClose={() => setRelating(false)}
											/>
										) : (
											<button type="button" className="composer-relate" onClick={() => setRelating(true)}>
												Relate to…
											</button>
										)}
										{relating && <p className="nc-pick">Or click a note on the map.</p>}
									</div>
								</div>
							</div>
							<div className="nc-actions">
								{note.source === "clip" ? (
									<button type="button" className="btn" onClick={() => setEditing(true)} title="Edit (↩)">
										Edit
									</button>
								) : (
									note.works[0] && (
										<button
											type="button"
											className="btn"
											onClick={() => onOpenWork(note.works[0]!.workId)}
											title={`Edit it on ${note.works[0].title}'s page (↩)`}
										>
											Open {note.works[0].title}
										</button>
									)
								)}
							</div>
						</>
					) : null}
				</aside>
			)}

			<div className="nmap-size" role="group" aria-label="Cards">
				<button type="button" aria-pressed={!mini} title="Show each note in full" aria-label="Show each note in full" onClick={() => toggleMini(false)}>
					<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
						<rect x="2.5" y="3" width="11" height="10" rx="2" />
						<path d="M5 6.3h6M5 8.7h4" />
					</svg>
				</button>
				<button
					type="button"
					aria-pressed={mini}
					title="Collapse each note to one line"
					aria-label="Collapse each note to one line"
					onClick={() => toggleMini(true)}
				>
					<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
						<rect x="2.5" y="3.2" width="8" height="3.6" rx="1.8" />
						<rect x="5.5" y="9.2" width="8" height="3.6" rx="1.8" />
					</svg>
				</button>
			</div>
			<div className="nmap-zoom" role="group" aria-label="Zoom">
				<button
					type="button"
					title="Zoom out"
					onClick={() => fly(zoomAt(view.current.cam, view.current.w, view.current.h, view.current.w / 2, view.current.h / 2, 1 / 1.5, minZoom(fitK())), 200)}
				>
					<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
						<path d="M4 8h8" />
					</svg>
				</button>
				<button type="button" title="Show the whole map" onClick={() => fly(fitBounds(layout.bounds, view.current.w, view.current.h, PAD, 1, 0, inset()))}>
					<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
						<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
					</svg>
				</button>
				<button
					type="button"
					title="Zoom in"
					onClick={() => fly(zoomAt(view.current.cam, view.current.w, view.current.h, view.current.w / 2, view.current.h / 2, 1.5, minZoom(fitK())), 200)}
				>
					<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
						<path d="M4 8h8M8 4v8" />
					</svg>
				</button>
			</div>
			{big && <Lightbox image={big} onClose={() => setBig(null)} />}
		</div>
	);
}

/**
 * A note on the map: a card as big as what it says. Its picture at its own shape, its words in the
 * serif (a few words are set larger), and a quiet foot: the work it's on, or when it was written,
 * and what it is when it's an entry's text. Collapsed, it's one line: the work's tiny cover (or the
 * picture's) and the note's first words.
 */
const MapCard = memo(function MapCard({
	note,
	shape,
	mini,
	left,
	top,
	selected,
	kin,
	tied,
	dim,
	dragging,
	drop,
	onHover,
	onFocusKey,
	onOpenKey,
}: {
	note: ClipView;
	shape: NoteShape;
	/** Collapsed: one line, the note's first words. */
	mini: boolean;
	/** The card's top left corner on the map. */
	left: number;
	top: number;
	selected: boolean;
	/** Related to the note that's selected or under the pointer. */
	kin: boolean;
	/** One end of the relation just made. */
	tied: boolean;
	dim: boolean;
	dragging: boolean;
	drop: boolean;
	onHover: (id: string | null) => void;
	onFocusKey: (id: string) => void;
	onOpenKey: (id: string) => void;
}) {
	const work = note.works[0];
	// As in the list: "What it changed" is said; an entry's take is just your words.
	const label = note.source === "entry_why" ? ENTRY_LABEL.entry_why : null;
	const flags = [mini ? "mini" : shape.big && "big", note.image && !note.body && "only", note.source === "entry_why" && "why", selected && "sel", kin && "kin", tied && "tied", dim && "dim", dragging && "from", drop && "drop"];
	const first = note.body.trim().split("\n")[0] ?? "";
	return (
		<div
			data-note={note.id}
			role="button"
			tabIndex={0}
			aria-pressed={selected}
			aria-label={`${label ? `${label}: ` : ""}${note.body ? note.body.slice(0, 120) : "A picture"}${work ? `, on ${work.title}` : ""}${note.related.length ? `, related to ${note.related.length}` : ""}`}
			className={["ncard", ...flags.filter(Boolean)].join(" ")}
			// Collapsed, the whole note is a pause of the pointer away.
			title={mini && note.body.length > first.length ? (note.body.length > 400 ? `${note.body.slice(0, 400)}…` : note.body) : undefined}
			style={{ width: mini ? undefined : shape.width, transform: `translate(${left}px, ${top}px)` }}
			onPointerEnter={() => onHover(note.id)}
			onPointerLeave={() => onHover(null)}
			onKeyDown={(e) => {
				if (e.target !== e.currentTarget) return;
				if (e.key === " ") {
					e.preventDefault();
					onFocusKey(note.id);
				} else if (e.key === "Enter") {
					e.preventDefault();
					e.stopPropagation();
					onOpenKey(note.id);
				}
			}}
		>
			{mini ? (
				<>
					{note.image ? (
						<img className="ncard-thumb" src={clipImageSrc(note.image)} alt="" loading="lazy" decoding="async" draggable={false} />
					) : (
						work && <Cover title={work.title} kind={work.kind} src={work.thumb} width={isSquare(work.kind) ? 14 : 11} className="flat" />
					)}
					<span className="ncard-line serif">{first || (note.image ? "A picture" : "")}</span>
				</>
			) : (
				<>
					{note.image && <img className="ncard-pic" style={{ height: shape.picture }} src={clipImageSrc(note.image)} alt="" loading="lazy" decoding="async" draggable={false} />}
					{note.body && (
						<p className="ncard-body serif" style={{ WebkitLineClamp: shape.lines }}>
							{note.body.length > 640 ? `${note.body.slice(0, 640)}…` : note.body}
						</p>
					)}
					{(note.body || work) && (
						<div className="ncard-foot">
							{work ? (
								<>
									<Cover title={work.title} kind={work.kind} src={work.thumb} width={isSquare(work.kind) ? 14 : 11} className="flat" />
									<span className="ncard-work">{work.title}</span>
									{note.works.length > 1 && <span className="ncard-more">+{note.works.length - 1}</span>}
								</>
							) : (
								<span className="ncard-work">{relDay(note.createdAt)}</span>
							)}
							{label && <span className="ncard-label">{label}</span>}
						</div>
					)}
				</>
			)}
		</div>
	);
});
