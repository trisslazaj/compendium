import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { api } from "../rpc";
import { autoQuickLook, quickLook, type QuickLookItem } from "../components/QuickLook";
import { centerX, dialogOpen, hoverPick, isTyping, layoutRows, neighbour, type Dir } from "./keys";

export { layoutRows, neighbour };
import { contentEl, reveal, setMorphTarget, viewTransition } from "./motion";

// The selection model for every grid (Photos and Finder style): single click selects, double-click
// or ↩ opens. The arrows move through the grid as it is laid out on screen: rows are read from the
// cards' positions, so ↑ ↓ keep the column (even across section headings and into shelves of a
// different length) and ← → walk the reading order. Space opens Quick Look. The mouse moves the
// same selection: pointing at a card selects it, so + acts on the card under the pointer. No letter
// keys: with the selection following the mouse, a stray letter would change whatever it rests on.
//
// Quick Look opens like a Mac's: the cover zooms out of its card into the panel while the panel and
// a light veil fade in, and closing plays the same backwards, the cover landing on its card (theme.css,
// "ql-open" and "ql-close"). A card that isn't on screen has nothing to zoom from or back to: the
// panel just fades. While Quick Look is open it keeps showing its work even if an edit there moves
// the card off the page (Home's shelves); the arrows move on from wherever the selection is.

const DIRS: Record<string, Dir> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

export interface GridSelectionOptions<T> {
	onOpen: (item: T) => void;
	/** Other keys on the selected item (+ on library cards). Return true when handled. */
	onKey?: (e: KeyboardEvent, item: T) => boolean;
	/** "list" rows ignore ← →. */
	layout?: "grid" | "list";
	/** Shelves and strips open on a single click. */
	openOnClick?: boolean;
	/** Remembers the selection per page; defaults to the current path. */
	id?: string;
	/** What Space shows. Library cards and source-hit-shaped items work without it. */
	quickLook?: (item: T) => QuickLookItem | null;
}

export interface GridSelection {
	selectedKey: string | null;
	select: (key: string | null) => void;
	bind: (key: string) => { "data-sel-key": string; "aria-selected": boolean; onClick: () => void; onDoubleClick: () => void };
	/** Quick Look is showing the selection. */
	quickLookOpen: boolean;
}

const remembered = new Map<string, string>();
// Pages where you have picked something yourself (hovered, clicked, arrowed). Until then the first
// card is only where the arrows will start from: it isn't drawn as selected, so a page you just
// opened has no ring on it that you didn't put there.
const picked = new Set<string>();

// One window listener remembers where the pointer last was, for every page (it stays on once
// added), so a grid can tell real movement from a move event at the same spot. Grids subscribe.
type Point = { x: number; y: number };
type PointerWatcher = (e: PointerEvent, from: Point | null) => void;
const watchers = new Set<PointerWatcher>();
let pointerAt: Point | null = null;
let watching = false;

function watchPointer(fn: PointerWatcher): () => void {
	if (!watching) {
		watching = true;
		window.addEventListener(
			"pointermove",
			(e) => {
				const from = pointerAt;
				pointerAt = { x: e.clientX, y: e.clientY };
				for (const w of watchers) w(e, from);
			},
			{ passive: true },
		);
	}
	watchers.add(fn);
	return () => {
		watchers.delete(fn);
	};
}

interface Placed {
	el: HTMLElement;
	key: string;
	r: DOMRect;
}

export function useGridSelection<T extends { key: string }>(items: T[], opts: GridSelectionOptions<T>): GridSelection {
	const path = useRouterState({ select: (s) => s.location.pathname });
	const page = opts.id ?? path;
	const [chosen, setChosen] = useState<string | null>(() => remembered.get(page) ?? null);
	const [qlOpen, setQlOpen] = useState(false);
	const [shows, setShows] = useState(() => picked.has(page));

	// The selection must be something on the page. If it vanished (filtered out, moved to another
	// tab), take the card that sat in its place; with nothing chosen, the first card.
	const prevItems = useRef<T[]>(items);
	const selectedKey = useMemo(() => {
		if (chosen && items.some((x) => x.key === chosen)) return chosen;
		if (!items.length) return null;
		const was = chosen ? prevItems.current.findIndex((x) => x.key === chosen) : -1;
		return items[Math.max(0, Math.min(was, items.length - 1))]!.key;
	}, [chosen, items]);
	useEffect(() => {
		prevItems.current = items;
	}, [items]);
	// Adopt the fallback, so the selection doesn't jump back if the old card reappears later. Not
	// while Quick Look is open: it's still showing the chosen work.
	useEffect(() => {
		if (selectedKey && selectedKey !== chosen && !qlOpen) {
			setChosen(selectedKey);
			remembered.set(page, selectedKey);
		}
	}, [selectedKey, chosen, page, qlOpen]);
	const selected = useMemo(() => items.find((x) => x.key === selectedKey) ?? null, [items, selectedKey]);

	const goalX = useRef<number | null>(null);
	const live = useRef({ items, selectedKey, selected, opts, qlOpen, page, path, shows });
	live.current = { items, selectedKey, selected, opts, qlOpen, page, path, shows };
	/** The item Quick Look is showing (it can outlive its card: see above). */
	const qlShown = useRef<T | null>(null);

	const select = useCallback((key: string | null) => {
		setChosen(key);
		if (key) {
			remembered.set(live.current.page, key);
			picked.add(live.current.page);
			setShows(true);
		} else remembered.delete(live.current.page);
	}, []);

	const cardEl = (key: string | null) => (key ? document.querySelector<HTMLElement>(`[data-sel-key="${CSS.escape(key)}"]`) : null);

	const closeQuickLook = useCallback((animate = true) => {
		const done = () =>
			flushSync(() => {
				setQlOpen(false);
				quickLook.set(null);
			});
		if (!animate) return done();
		// The cover zooms back only to a card that's on screen; otherwise it fades with the panel.
		const shown = quickLook.get()?.item.key ?? null;
		if (!onScreen(cardEl(shown))) {
			const cover = document.querySelector<HTMLElement>("[data-quicklook] .cover");
			if (cover) cover.style.viewTransitionName = "";
		}
		void viewTransition(done, "ql-close");
	}, []);

	const open = useCallback((item: T) => {
		// From Quick Look the panel's cover morphs straight into the work page: Quick Look stays up for
		// the page change's first picture and is gone from the next (it closes with the page).
		if (!live.current.qlOpen) setMorphTarget(cardEl(item.key));
		live.current.opts.onOpen(item);
	}, []);

	// The selected card's cover keeps its view-transition name (so it morphs into its page and
	// back), except while Quick Look shows it.
	// (No cleanup on unmount: the next page's layout effect has already taken the name by then.)
	useLayoutEffect(() => {
		setMorphTarget(qlOpen ? null : cardEl(selectedKey));
	});

	// --- Quick Look ---
	const qlItem = useCallback((item: T): QuickLookItem | null => {
		const make = live.current.opts.quickLook ?? ((x: T) => autoQuickLook(x as T & Record<string, unknown>));
		const q = make(item);
		if (!q) return null;
		const vt = cardEl(item.key)?.querySelector<HTMLElement>("[data-vt]")?.dataset.vt;
		return { ...q, vt: q.vt ?? vt };
	}, []);

	const show = useCallback(
		(item: T, q: QuickLookItem) => {
			qlShown.current = item;
			quickLook.set({ item: q, path: live.current.path, onOpen: () => open(item), onClose: () => closeQuickLook() });
		},
		[open, closeQuickLook],
	);

	const openQuickLook = useCallback(() => {
		const item = live.current.selected;
		const q = item && qlItem(item);
		if (!item || !q) return;
		if (!live.current.shows) select(item.key);
		// Zoom out of the card only when it's on screen; a card scrolled away has nothing to zoom from.
		const from = onScreen(cardEl(item.key)) ? q.vt : undefined;
		void viewTransition(
			() =>
				flushSync(() => {
					setQlOpen(true);
					setMorphTarget(null);
					show(item, { ...q, vt: from });
				}),
			"ql-open",
		);
	}, [qlItem, show, select]);

	// Quick Look follows the selection while it's open; when its own card has left the page (the
	// selection has fallen back to a neighbour), it stays on its work until the arrows move on.
	// (Opening already showed it, with or without a cover to zoom from: that isn't redone here.)
	useLayoutEffect(() => {
		if (!qlOpen || !selected || selected.key !== chosen || selected === qlShown.current) return;
		const q = qlItem(selected);
		if (q) show(selected, q);
	}, [qlOpen, selected, chosen, qlItem, show]);
	useEffect(() => () => quickLook.set(null), []);

	// --- moving ---
	const move = useCallback(
		(dir: Dir, repeat = false) => {
			const { items, selectedKey, opts } = live.current;
			const keys = new Set(items.map((x) => x.key));
			const placed: Placed[] = [];
			document.querySelectorAll<HTMLElement>("[data-sel-key]").forEach((el) => {
				const key = el.dataset.selKey!;
				if (!keys.has(key)) return;
				const r = el.getBoundingClientRect();
				if (r.width || r.height) placed.push({ el, key, r });
			});
			if (!placed.length) return;
			const rows = layoutRows(placed);
			const vertical = dir === "up" || dir === "down";
			const cur = placed.find((p) => p.key === selectedKey);
			// The first arrow on a page shows where you are; the next one moves.
			if (cur && !live.current.shows) {
				select(cur.key);
				reveal(cur.el);
				return;
			}
			// A selection scrolled out of sight comes back into view first, as in Finder. Not for a held
			// key: its own smooth scroll hasn't caught up yet, and reading that as "scrolled away"
			// swallowed most of the repeats.
			if (cur && !live.current.qlOpen && !repeat && !onScreen(cur.el)) {
				reveal(cur.el);
				return;
			}
			if (vertical && cur && goalX.current === null) goalX.current = centerX(cur.r);
			const next = cur ? neighbour(rows, cur.key, dir, goalX.current, opts.layout) : placed[0]!;
			if (!vertical) goalX.current = null;
			if (!next) return;
			select(next.key);
			reveal(next.el, repeat);
		},
		[select],
	);

	// --- keys ---
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
			if (isTyping(e.target) || dialogOpen()) return;
			const { selected, qlOpen, opts, shows } = live.current;
			// A control you tabbed to keeps its own Enter and Space (a tab, a pop-up button, a sidebar link).
			if (e.key === "Enter" || e.key === " ") {
				const control = e.target instanceof Element ? e.target.closest("button, a[href], select, summary, [role=button], [role=tab], [role=menuitem]") : null;
				if (control && !control.closest("[data-sel-key]") && control.matches(":focus-visible")) return;
			}
			const dir = DIRS[e.key];
			if (dir) {
				e.preventDefault();
				move(dir, e.repeat);
				return;
			}
			if (e.key === " ") {
				e.preventDefault();
				if (qlOpen) closeQuickLook();
				else openQuickLook();
				return;
			}
			if (e.key === "Escape" && qlOpen) {
				e.preventDefault();
				closeQuickLook();
				return;
			}
			// Nothing is drawn as selected yet, so Enter and the card keys have nothing to act on.
			if (!selected || (!shows && !qlOpen)) return;
			if (e.key === "Enter") {
				e.preventDefault();
				open(qlOpen ? (qlShown.current ?? selected) : selected);
				return;
			}
			if (opts.onKey?.(e, selected)) e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [move, open, openQuickLook, closeQuickLook]);

	// --- mouse ---
	// Handlers are cached per key, so memoised cards only re-render when their selection changes.
	const handlers = useRef(new Map<string, { onClick: () => void; onDoubleClick: () => void }>());
	const bind = useCallback(
		(key: string) => {
			let h = handlers.current.get(key);
			if (!h) {
				h = {
					onClick: () => {
						goalX.current = null;
						select(key);
						const item = live.current.items.find((x) => x.key === key);
						if (item && live.current.opts.openOnClick) open(item);
					},
					onDoubleClick: () => {
						const item = live.current.items.find((x) => x.key === key);
						if (item && !live.current.opts.openOnClick) open(item);
					},
				};
				handlers.current.set(key, h);
			}
			return { "data-sel-key": key, "aria-selected": shows && key === selectedKey, ...h };
		},
		[selectedKey, shows, select, open],
	);

	// Pointing at a card selects it, as the arrows would, but never scrolls: a half-visible card at
	// the edge of a shelf mustn't jump under the cursor. hoverPick (lib/keys.ts) decides; a move that
	// stays on the selected card costs one closest(). List rows keep their plain hover: a table row
	// is picked by clicking, as in Finder.
	useEffect(
		() =>
			watchPointer((e, from) => {
				const { opts, selectedKey, items } = live.current;
				if (opts.layout === "list") return;
				const over = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-sel-key]") : null;
				const key = hoverPick({
					from,
					to: { x: e.clientX, y: e.clientY },
					pointerType: e.pointerType,
					buttons: e.buttons,
					over: over?.dataset.selKey ?? null,
					selected: selectedKey,
					busy: () => live.current.qlOpen || dialogOpen() || isTyping(document.activeElement),
				});
				if (!key || !items.some((x) => x.key === key)) return;
				goalX.current = null;
				select(key);
			}),
		[select],
	);

	return { selectedKey: shows ? selectedKey : null, select, bind, quickLookOpen: qlOpen };
}

/** Is (most of) this card inside the scrolling content area, where the eye can follow a cover from it? */
function onScreen(el: Element | null | undefined): boolean {
	if (!el) return false;
	const r = el.getBoundingClientRect();
	const view = contentEl()?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
	if (!r.width || !r.height) return false;
	const midY = r.top + r.height / 2;
	const midX = r.left + r.width / 2;
	return midY > view.top && midY < view.bottom && midX > view.left && midX < view.right;
}

/**
 * Opens a work page. The work is fetched first (briefly), so the page renders complete inside the
 * navigation's view transition and the cover can morph into place.
 */
export function useOpenWork() {
	const navigate = useNavigate();
	const qc = useQueryClient();
	return useCallback(
		async (workId: string) => {
			const fetch = qc.prefetchQuery({ queryKey: ["work", workId], queryFn: () => api.getWork({ workId }) });
			await Promise.race([fetch, new Promise((r) => setTimeout(r, 150))]);
			void navigate({ to: "/work/$workId", params: { workId } });
		},
		[navigate, qc],
	);
}
