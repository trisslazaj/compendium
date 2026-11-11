import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { estimateCardHeight, layoutWall } from "./layout";

// The wall's columns. Cards are placed absolutely, each in the shortest column so far (layout.ts),
// so the newest run along the top in reading order. Every card is measured before the wall paints
// (a first guess, then its real height in a layout effect), and again whenever it changes size (a
// note opened for editing, "More"). Cards already on screen slide to a new place (a note added at
// the top, a column more or less); new ones simply appear, and the newest note rises in.

export interface WallItem {
	id: string;
	body: string;
	image: { width: number; height: number } | null;
	works: unknown[];
}

const GAP = 18;

/**
 * Heights measured on any wall, by column width and card, and the wall's last width: coming back
 * to the page, it's laid out in its first frame (so the window can put the scroll back where it was).
 */
const measured = new Map<string, number>();
let lastWidth = 0;

export function Wall<T extends WallItem>({
	items,
	render,
	raised,
	entering,
}: {
	items: T[];
	render: (item: T) => ReactNode;
	/** A card drawn over its neighbours (the one being edited, so its @ picker isn't covered). */
	raised?: string | null;
	/** The note just added: it rises into place. */
	entering?: string | null;
}) {
	const box = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(lastWidth);
	const [, setVersion] = useState(0);
	// Cards that have been on screen for a frame: only they slide when their place changes. A card's
	// first placement (and its correction once measured) mustn't animate from somewhere else.
	const settled = useRef(new Set<string>());

	// The wall's width, now and whenever the window or sidebar changes it.
	useLayoutEffect(() => {
		const el = box.current;
		if (!el) return;
		const read = () => {
			lastWidth = el.clientWidth;
			setWidth(lastWidth);
		};
		read();
		const ro = new ResizeObserver(read);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	const columnWidth = layoutWall([], width, { gap: GAP }).columnWidth;
	const key = (id: string) => `${columnWidth}:${id}`;
	const layout = layoutWall(
		items.map((it) => measured.get(key(it.id)) ?? estimateCardHeight(it, columnWidth)),
		width,
		{ gap: GAP },
	);

	/** Reads cards' heights; true when one changed. */
	const remeasure = (cells: Iterable<HTMLElement>) => {
		let changed = false;
		for (const cell of cells) {
			const id = cell.dataset.cell;
			if (!id) continue;
			const h = cell.offsetHeight;
			if (measured.get(key(id)) !== h) {
				measured.set(key(id), h);
				changed = true;
			}
		}
		return changed;
	};
	const live = useRef(remeasure);
	live.current = remeasure;

	// Measure every card before paint; a changed height lays the wall out again, still before paint.
	useLayoutEffect(() => {
		const el = box.current;
		if (!el || !width) return;
		if (remeasure(el.querySelectorAll<HTMLElement>("[data-cell]"))) setVersion((v) => v + 1);
	});

	// Later changes of size (editing, More, a picture arriving at a new width) follow as they happen.
	useEffect(() => {
		const el = box.current;
		if (!el) return;
		const ro = new ResizeObserver((entries) => {
			if (live.current(entries.map((e) => e.target as HTMLElement))) setVersion((v) => v + 1);
		});
		el.querySelectorAll<HTMLElement>("[data-cell]").forEach((cell) => ro.observe(cell));
		return () => ro.disconnect();
	}, [items, width]);

	// After a frame on screen, a card may slide.
	useEffect(() => {
		const ids = items.map((it) => it.id);
		let inner = 0;
		const outer = requestAnimationFrame(() => {
			inner = requestAnimationFrame(() => ids.forEach((id) => settled.current.add(id)));
		});
		return () => {
			cancelAnimationFrame(outer);
			cancelAnimationFrame(inner);
		};
	}, [items, width]);

	return (
		<div ref={box} className="clip-wall" style={{ height: layout.height }}>
			{width > 0 &&
				items.map((it, i) => {
					const p = layout.places[i]!;
					return (
						<div
							key={it.id}
							data-cell={it.id}
							className={`wall-cell${settled.current.has(it.id) ? " settled" : ""}${raised === it.id ? " raised" : ""}`}
							style={{ width: layout.columnWidth, transform: `translate(${p.x}px, ${p.y}px)` }}
						>
							<div className={entering === it.id ? "wall-enter" : undefined}>{render(it)}</div>
						</div>
					);
				})}
		</div>
	);
}
