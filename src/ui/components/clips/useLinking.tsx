import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ClipView } from "../../../shared/rpc";
import { edgePoint, hang, threadBetween, type Box } from "./map/layout";

// Relating two notes in the list by hand (docs/SPEC.md, "Commonplace", Related notes). A note's
// relate button starts it: a thread comes out of that note and follows the pointer, and the next
// note you click is tied to it. Dragging from the button to the other note and letting go does the
// same in one move. Esc, or a click on anything that isn't a note, puts the thread away. From the
// keyboard: the button, then Tab to the other note and ↩.
//
// The list's notes are found in the page by the id their cell carries (NoteList.tsx, data-cell), so
// the notes themselves don't re-render while the thread moves.

const cellAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-cell]") ?? null;
const cardOf = (cell: Element | null) => cell?.querySelector<HTMLElement>(".clip") ?? null;
const cellOf = (id: string) => document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`);
const boxOf = (el: Element): Box => {
	const r = el.getBoundingClientRect();
	return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
};

/** A ring out from a note, once: the note you jumped to, or the two just tied. */
export function flashCard(id: string) {
	const card = cardOf(cellOf(id));
	if (!card) return false;
	card.classList.remove("flash");
	void card.offsetWidth;
	card.classList.add("flash");
	setTimeout(() => card.classList.remove("flash"), 1500);
	return true;
}

export function useLinking(relate: (from: ClipView, to: string) => Promise<boolean>): {
	/** The note a thread is out from, if any. */
	from: string | null;
	begin: (clip: ClipView, e: ReactPointerEvent | null) => void;
	/** The thread itself, drawn over the page. */
	overlay: ReactNode;
} {
	const [from, setFrom] = useState<ClipView | null>(null);
	const thread = useRef<SVGGElement>(null);
	const tip = useRef<HTMLDivElement>(null);
	/** The press that started it (so a drag can end it on release), and where the pointer is. */
	const press = useRef({ held: false, x: 0, y: 0, atX: -1, atY: -1 });
	const live = useRef(relate);
	live.current = relate;

	const begin = useCallback((clip: ClipView, e: ReactPointerEvent | null) => {
		if (e) {
			e.preventDefault();
			e.stopPropagation();
		}
		press.current = { held: e !== null, x: e?.clientX ?? 0, y: e?.clientY ?? 0, atX: e?.clientX ?? -1, atY: e?.clientY ?? -1 };
		setFrom(clip);
	}, []);

	useEffect(() => {
		if (!from) return;
		const p = press.current;
		const source = cardOf(cellOf(from.id));
		const page = source?.closest<HTMLElement>(".commonplace") ?? null;
		source?.classList.add("link-from");
		page?.classList.add("linking");
		let over: HTMLElement | null = null;
		/** The press that started this is followed by its own click: that one isn't an answer. */
		let ownClick = p.held;

		const target = (cell: HTMLElement | null) => (cell && cell.dataset.cell !== from.id ? cell : null);
		const draw = () => {
			const g = thread.current;
			if (!g || !source?.isConnected) return;
			const hit = p.atX < 0 ? null : target(cellAt(p.atX, p.atY));
			const card = cardOf(hit);
			if (card !== over) {
				over?.classList.remove("link-over");
				card?.classList.add("link-over");
				over = card;
			}
			const a = boxOf(source);
			const t = card ? threadBetween(a, boxOf(card)) : p.atX < 0 ? null : hang(...edgePoint(a, p.atX, p.atY), p.atX, p.atY);
			const [path, start, end] = g.children as unknown as [SVGPathElement, SVGCircleElement, SVGCircleElement];
			g.setAttribute("visibility", t ? "visible" : "hidden");
			g.setAttribute("class", card ? "tied" : "");
			if (t) {
				path.setAttribute("d", t.d);
				start.setAttribute("cx", String(t.x1));
				start.setAttribute("cy", String(t.y1));
				end.setAttribute("cx", String(t.x2));
				end.setAttribute("cy", String(t.y2));
			}
			if (tip.current) {
				const already = hit ? from.related.some((r) => r.id === hit.dataset.cell) : false;
				tip.current.textContent = already ? "Already related" : hit ? "Relate to this note" : "Click the note it goes with";
				tip.current.style.transform = `translate(${Math.max(8, p.atX + 14)}px, ${Math.max(8, p.atY + 18)}px)`;
				tip.current.style.visibility = p.atX < 0 ? "hidden" : "visible";
			}
		};
		const end = () => setFrom(null);
		/** Swallows the click that follows a release, so the note under it doesn't open. */
		const swallowClick = () => {
			const swallow = (e: Event) => {
				e.preventDefault();
				e.stopPropagation();
			};
			window.addEventListener("click", swallow, { capture: true, once: true });
			setTimeout(() => window.removeEventListener("click", swallow, true), 0);
		};
		const tie = (cell: HTMLElement | null) => {
			const to = target(cell)?.dataset.cell;
			end();
			if (!to) return;
			void live.current(from, to).then((ok) => {
				if (!ok) return;
				// Once the list has drawn the relation under both notes.
				setTimeout(() => {
					flashCard(from.id);
					flashCard(to);
				}, 120);
			});
		};

		const onMove = (e: PointerEvent) => {
			p.atX = e.clientX;
			p.atY = e.clientY;
			draw();
		};
		const onUp = (e: PointerEvent) => {
			if (!p.held) return;
			p.held = false;
			// A press and release in place leaves the thread out, waiting for a click.
			if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
			swallowClick();
			tie(cellAt(e.clientX, e.clientY));
		};
		const onClick = (e: MouseEvent) => {
			e.preventDefault();
			e.stopPropagation();
			if (ownClick) {
				ownClick = false;
				return;
			}
			tie(cellAt(e.clientX, e.clientY));
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				end();
			} else if (e.key === "Enter" || e.key === " ") {
				const cell = (document.activeElement as Element | null)?.closest<HTMLElement>("[data-cell]") ?? null;
				if (!target(cell)) return;
				e.preventDefault();
				e.stopPropagation();
				tie(cell);
			}
		};
		window.addEventListener("pointermove", onMove, true);
		window.addEventListener("pointerup", onUp, true);
		window.addEventListener("click", onClick, true);
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("scroll", draw, true);
		draw();
		return () => {
			window.removeEventListener("pointermove", onMove, true);
			window.removeEventListener("pointerup", onUp, true);
			window.removeEventListener("click", onClick, true);
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("scroll", draw, true);
			source?.classList.remove("link-from");
			page?.classList.remove("linking");
			over?.classList.remove("link-over");
		};
	}, [from]);

	const overlay = from
		? createPortal(
				<>
					<svg className="link-thread" aria-hidden="true">
						<g ref={thread} visibility="hidden">
							<path />
							<circle r="3" />
							<circle r="3" />
						</g>
					</svg>
					<div ref={tip} className="link-tip" role="status" />
				</>,
				document.body,
			)
		: null;
	return { from: from?.id ?? null, begin, overlay };
}
