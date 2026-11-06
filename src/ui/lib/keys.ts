import { useEffect, useRef } from "react";

/** Single-letter shortcuts never fire while you're typing in a field. */
export function isTyping(target: EventTarget | null): boolean {
	const el = target as HTMLElement | null;
	if (!el) return false;
	const tag = el.tagName;
	return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

/** Is a modal dialog open? Page shortcuts stand down while one is. */
export const dialogOpen = () => document.querySelector("[data-dialog]") !== null;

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

/** Moves focus between [data-card] elements like a grid: left/right in order, up/down to the nearest card in the next row. */
export function moveCardFocus(dir: "left" | "right" | "up" | "down") {
	const cards = Array.from(document.querySelectorAll<HTMLElement>("main [data-card]"));
	if (!cards.length) return;
	const current = document.activeElement as HTMLElement | null;
	const i = current ? cards.indexOf(current) : -1;
	if (i < 0) return cards[0]!.focus();
	if (dir === "left") return cards[Math.max(0, i - 1)]!.focus();
	if (dir === "right") return cards[Math.min(cards.length - 1, i + 1)]!.focus();
	const r = current!.getBoundingClientRect();
	const cx = r.left + r.width / 2;
	const candidates = cards
		.map((el) => ({ el, rect: el.getBoundingClientRect() }))
		.filter(({ rect }) => (dir === "down" ? rect.top > r.top + 4 : rect.top < r.top - 4));
	if (!candidates.length) return;
	const rowTop = dir === "down" ? Math.min(...candidates.map((c) => c.rect.top)) : Math.max(...candidates.map((c) => c.rect.top));
	const row = candidates.filter((c) => Math.abs(c.rect.top - rowTop) < 4);
	const best = row.reduce((a, b) =>
		Math.abs(b.rect.left + b.rect.width / 2 - cx) < Math.abs(a.rect.left + a.rect.width / 2 - cx) ? b : a,
	);
	best.el.focus();
	best.el.scrollIntoView({ block: "nearest" });
}
