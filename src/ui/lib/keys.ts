import { useEffect, useRef } from "react";

/** Page keys (+, ?, the arrows on covers) never fire while you're typing in a field. */
export function isTyping(target: EventTarget | null): boolean {
	const el = target as HTMLElement | null;
	if (!el) return false;
	const tag = el.tagName;
	return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

/** Is a modal dialog, menu or the palette open? Page keys stand down while one is. */
export const dialogOpen = () => document.querySelector('[data-dialog], [role="dialog"]') !== null;

/** Registers a keydown handler for the lifetime of the component, skipping typing and open dialogs. */
export function useKeys(handler: (e: KeyboardEvent) => void, { allowInDialog = false } = {}) {
	const ref = useRef(handler);
	ref.current = handler;
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
			if (isTyping(e.target)) return;
			if (!allowInDialog && dialogOpen()) return;
			ref.current(e);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [allowInDialog]);
}

// --- grid geometry (used by lib/selection.ts; kept here, free of React, so it can be tested) ---

export type Dir = "left" | "right" | "up" | "down";

/** Splits cards (in document order) into the rows you see: a row ends where the next card wraps back left or drops below. */
export function layoutRows<P extends { r: { left: number; top: number; bottom: number } }>(placed: P[]): P[][] {
	const rows: P[][] = [];
	let prev: P | null = null;
	for (const p of placed) {
		if (!prev || p.r.left <= prev.r.left + 1 || p.r.top >= prev.r.bottom - 1) rows.push([p]);
		else rows[rows.length - 1]!.push(p);
		prev = p;
	}
	return rows;
}

export const centerX = (r: { left: number; width: number }) => r.left + r.width / 2;

/** The next card from `current` in a direction, given the rows on screen. goalX keeps the column on ↑ ↓. */
export function neighbour<P extends { key: string; r: { left: number; width: number; top: number; bottom: number } }>(
	rows: P[][],
	current: string,
	dir: Dir,
	goalX: number | null,
	layout: "grid" | "list" = "grid",
): P | null {
	const flat = rows.flat();
	const i = flat.findIndex((p) => p.key === current);
	if (i < 0) return flat[0] ?? null;
	if (dir === "left" || dir === "right") {
		if (layout === "list") return null;
		return flat[i + (dir === "right" ? 1 : -1)] ?? null;
	}
	const ri = rows.findIndex((row) => row.some((p) => p.key === current));
	const row = rows[ri + (dir === "down" ? 1 : -1)];
	if (!row) return null;
	const x = goalX ?? centerX(flat[i]!.r);
	return row.reduce((best, p) => (Math.abs(centerX(p.r) - x) < Math.abs(centerX(best.r) - x) ? p : best));
}

// --- the mouse selects too (also used by lib/selection.ts) ---

export interface PointerMove {
	/** Where the pointer was at the previous move event (null: none seen yet), and where it is now. */
	from: { x: number; y: number } | null;
	to: { x: number; y: number };
	/** PointerEvent.pointerType and .buttons. */
	pointerType: string;
	buttons: number;
	/** The selection key of the card under the pointer, and of the selected card. */
	over: string | null;
	selected: string | null;
	/** Does something else have the interaction (Quick Look, the palette, a menu or dialog, a text field)? Asked last: it reads the DOM. */
	busy: () => boolean;
}

/**
 * The card a pointer move selects, or null. Moving the mouse onto a card selects it, as the arrows
 * would. Only a mouse that really moved counts: when the arrows scroll the page, or the wheel
 * does, the content slides under a still pointer and WebKit may send move events for whatever is
 * now beneath it, at the same spot. Those must not take the selection back.
 */
export function hoverPick(m: PointerMove): string | null {
	// Touch and pen select by tapping, as before. A held button is a drag (Tiers) or a text selection.
	if (m.pointerType !== "mouse" || m.buttons !== 0) return null;
	if (!m.from || (m.from.x === m.to.x && m.from.y === m.to.y)) return null;
	// Off every card (a gap, a heading) the selection stays where it was, so keys still have a target.
	if (!m.over || m.over === m.selected) return null;
	return m.busy() ? null : m.over;
}

