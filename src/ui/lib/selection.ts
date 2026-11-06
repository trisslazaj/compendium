import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import type { EntryCard } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { autoQuickLook, quickLook, type QuickLookItem } from "../components/QuickLook";
import { centerX, dialogOpen, isTyping, layoutRows, neighbour, type Dir } from "./keys";

export { layoutRows, neighbour };
import { reveal, setMorphTarget, viewTransition } from "./motion";

// The selection model for every grid (Photos and Finder style): single click selects, double-click
// or ↩ opens. Arrows and h j k l move through the grid as it is laid out on screen: rows are read
// from the cards' positions, so ↑ ↓ keep the column (even across section headings and into shelves
// of a different length) and ← → walk the reading order. Space opens Quick Look.

const DIRS: Record<string, Dir> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", h: "left", l: "right", k: "up", j: "down" };

export interface GridSelectionOptions<T> {
	onOpen: (item: T) => void;
	/** Extra keys on the selected item (= + . b s c …). Return true when handled. */
	onKey?: (e: KeyboardEvent, item: T) => boolean;
	/** "list" rows ignore ← →. */
	layout?: "grid" | "list";
	/** Shelves and strips open on a single click. */
	openOnClick?: boolean;
	/** Remembers the selection per page; defaults to the current path. */
	id?: string;
	/** What Space shows. Library cards and source-hit-shaped items work without it. */
	quickLook?: (item: T) => QuickLookItem | null;
	/** A status bar line for items that aren't library cards. */
	statusText?: (item: T) => string | null;
}

export interface GridSelection {
	selectedKey: string | null;
	select: (key: string | null) => void;
	bind: (key: string) => { "data-sel-key": string; "aria-selected": boolean; onClick: () => void; onDoubleClick: () => void };
	/** Quick Look is showing the selection. */
	quickLookOpen: boolean;
}

const remembered = new Map<string, string>();

interface Placed {
	el: HTMLElement;
	key: string;
	r: DOMRect;
}

export function useGridSelection<T extends { key: string }>(items: T[], opts: GridSelectionOptions<T>): GridSelection {
	const path = useRouterState({ select: (s) => s.location.pathname });
	const page = opts.id ?? path;
	const ui = useUiActions();
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const [chosen, setChosen] = useState<string | null>(() => remembered.get(page) ?? null);
	const [qlOpen, setQlOpen] = useState(false);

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
	// Adopt the fallback, so the selection doesn't jump back if the old card reappears later.
	useEffect(() => {
		if (selectedKey && selectedKey !== chosen) {
			setChosen(selectedKey);
			remembered.set(page, selectedKey);
		}
	}, [selectedKey, chosen, page]);
	const selected = useMemo(() => items.find((x) => x.key === selectedKey) ?? null, [items, selectedKey]);

	const goalX = useRef<number | null>(null);
	const live = useRef({ items, selectedKey, selected, opts, qlOpen, page });
	live.current = { items, selectedKey, selected, opts, qlOpen, page };

	const select = useCallback((key: string | null) => {
		setChosen(key);
		if (key) remembered.set(live.current.page, key);
		else remembered.delete(live.current.page);
	}, []);

	const cardEl = (key: string | null) => (key ? document.querySelector<HTMLElement>(`[data-sel-key="${CSS.escape(key)}"]`) : null);

	const closeQuickLook = useCallback((animate = true) => {
		const done = () =>
			flushSync(() => {
				setQlOpen(false);
				quickLook.set(null);
			});
		if (animate) void viewTransition(done, "ql");
		else done();
	}, []);

	const open = useCallback(
		(item: T) => {
			if (live.current.qlOpen) closeQuickLook(false);
			setMorphTarget(cardEl(item.key));
			live.current.opts.onOpen(item);
		},
		[closeQuickLook],
	);

	// The selected card's cover keeps its view-transition name (so it morphs into its page and
	// back), except while Quick Look shows it.
	// (No cleanup on unmount: the next page's layout effect has already taken the name by then.)
	useLayoutEffect(() => {
		setMorphTarget(qlOpen ? null : cardEl(selectedKey));
	});

	// Status bar: library cards describe themselves; anything else can pass a line.
	useEffect(() => {
		const it = selected as unknown as Partial<EntryCard> | null;
		if (it && typeof it.entryId === "string" && typeof it.workId === "string") {
			ui.setFocused(it as EntryCard);
			ui.setStatusText(null);
		} else {
			ui.setFocused(null);
			ui.setStatusText(selected && live.current.opts.statusText ? live.current.opts.statusText(selected) : null);
		}
	}, [selected, ui]);
	useEffect(
		() => () => {
			ui.setFocused(null);
			ui.setStatusText(null);
		},
		[ui],
	);

	// --- Quick Look ---
	const qlItem = useCallback((item: T): QuickLookItem | null => {
		const make = live.current.opts.quickLook ?? ((x: T) => autoQuickLook(x as T & Record<string, unknown>, meta.data?.tiers ?? []));
		const q = make(item);
		if (!q) return null;
		const vt = cardEl(item.key)?.querySelector<HTMLElement>("[data-vt]")?.dataset.vt;
		return { ...q, vt: q.vt ?? vt };
	}, [meta.data]);

	const openQuickLook = useCallback(() => {
		const item = live.current.selected;
		const q = item && qlItem(item);
		if (!item || !q) return;
		void viewTransition(
			() =>
				flushSync(() => {
					setQlOpen(true);
					setMorphTarget(null);
					quickLook.set({ item: q, onOpen: () => open(live.current.selected ?? item), onClose: () => closeQuickLook() });
				}),
			"ql",
		);
	}, [qlItem, open, closeQuickLook]);

	// Quick Look follows the selection while it's open.
	useLayoutEffect(() => {
		if (!qlOpen || !selected) return;
		const q = qlItem(selected);
		if (q) quickLook.set({ item: q, onOpen: () => open(selected), onClose: () => closeQuickLook() });
	}, [qlOpen, selected, qlItem, open, closeQuickLook]);
	useEffect(() => () => quickLook.set(null), []);

	// --- moving ---
	const move = useCallback(
		(dir: Dir) => {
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
			if (vertical && cur && goalX.current === null) goalX.current = centerX(cur.r);
			const next = cur ? neighbour(rows, cur.key, dir, goalX.current, opts.layout) : placed[0]!;
			if (!vertical) goalX.current = null;
			if (!next) return;
			select(next.key);
			reveal(next.el);
		},
		[select],
	);

	// --- keys ---
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
			if (isTyping(e.target) || dialogOpen()) return;
			const { selected, qlOpen, opts } = live.current;
			const dir = DIRS[e.key];
			if (dir) {
				e.preventDefault();
				move(dir);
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
			if (!selected) return;
			if (e.key === "Enter") {
				e.preventDefault();
				open(selected);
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
			return { "data-sel-key": key, "aria-selected": key === selectedKey, ...h };
		},
		[selectedKey, select, open],
	);

	return { selectedKey, select, bind, quickLookOpen: qlOpen };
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
