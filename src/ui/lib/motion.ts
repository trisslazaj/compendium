import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

// Motion helpers (docs/design/README.md, "Motion"). One easing everywhere; nothing moves under
// Reduce Motion. Page changes and reflows use same-document View Transitions, which WKWebView
// supports; covers carry view-transition names so the same work morphs between views.
//
// Names are applied on demand rather than to every cover: each named element is snapshotted, and a
// library has hundreds of covers. Covers say what they would be called with data-vt="cv-<workId>";
// a reflow names only the ones on screen (plus wherever those land), and the selected card's cover
// is kept named so it morphs into its detail page and back. A work can be on a page twice (Home's
// Lately repeats shelf works), so two covers may want one name: only one ever gets it.
//
// Every [data-vt] element is positioned (theme.css, the first rule of the components layer). In
// WKWebView an element that was named and has no paint layer of its own can stay unpainted after
// the transition, until the pointer happens to repaint it; Chrome doesn't do this, so it only
// shows in the app.

export const EASE = "cubic-bezier(.2,.8,.2,1)";

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const canTransition = () => typeof document !== "undefined" && typeof document.startViewTransition === "function" && !reducedMotion();

/** The scrolling content area of the Shell. */
export const contentEl = () => document.querySelector<HTMLElement>("[data-content]");

// --- naming ----------------------------------------------------------------------------

const dynamic = new Set<HTMLElement>();
let morphEl: HTMLElement | null = null;

function onScreen(el: HTMLElement, margin = 160): boolean {
	const r = el.getBoundingClientRect();
	if (r.width === 0 && r.height === 0) return false;
	return r.bottom > -margin && r.top < window.innerHeight + margin && r.right > -margin && r.left < window.innerWidth + margin;
}

/** Inside a [data-vt-repeat] container: a second copy of a work that may also be elsewhere on the page (Home's Lately). */
const isRepeat = (el: HTMLElement) => el.closest("[data-vt-repeat]") !== null;

/** Names [data-vt] elements that are on screen, or whose name is in `also`. Returns the names used. */
function nameElements(also: Set<string>): Set<string> {
	const used = new Set<string>();
	// Repeats go last, so when a work is on a shelf and in Lately, the shelf's copy takes the name:
	// a card that changes shelf slides to its new shelf, not to Lately.
	// "body [data-vt]": <html> carries data-vt too, as the transition's mode flag (see viewTransition).
	// Naming it would turn the whole window into one more morphing element, which fades in over everything.
	const all = [...document.querySelectorAll<HTMLElement>("body [data-vt]")];
	const els = [...all.filter((el) => !isRepeat(el)), ...all.filter(isRepeat)];
	// Names something already carries (the morph target, a detail page cover) are taken.
	for (const el of els) if (el.style.viewTransitionName) used.add(el.style.viewTransitionName);
	for (const el of els) {
		const name = el.dataset.vt!;
		if (el.style.viewTransitionName || used.has(name)) continue;
		if (!also.has(name) && !onScreen(el)) continue;
		el.style.viewTransitionName = name;
		dynamic.add(el);
		used.add(name);
	}
	return used;
}

function clearDynamic() {
	for (const el of dynamic) if (el !== morphEl) el.style.viewTransitionName = "";
	dynamic.clear();
}

/**
 * Keeps one cover named for the cross-page morph (the selected card's), or none.
 * Pass the card element; its first [data-vt] child gets the name.
 */
export function setMorphTarget(card: Element | null) {
	const el = (card?.matches("[data-vt]") ? card : card?.querySelector("[data-vt]")) as HTMLElement | null | undefined;
	const next = el ?? null;
	if (next === morphEl && next?.style.viewTransitionName) return;
	if (morphEl && morphEl !== next && !dynamic.has(morphEl)) morphEl.style.viewTransitionName = "";
	morphEl = next;
	if (next) {
		const name = next.dataset.vt!;
		// Never two elements with one name: that would cancel the transition.
		document.querySelectorAll<HTMLElement>("body [data-vt]").forEach((o) => {
			if (o !== next && o.style.viewTransitionName === name) o.style.viewTransitionName = "";
		});
		next.style.viewTransitionName = name;
	}
}

// --- transitions -----------------------------------------------------------------------

export type TransitionKind = "reflow" | "ql-open" | "ql-close" | "nav" | "overlay" | "swap";
let generation = 0;

// A page change is its own view transition (router.tsx). Starting another one while it runs would
// cut it off, so for a moment after a navigation, reflows and overlay fades apply at once instead.
let navigatedAt = Number.NEGATIVE_INFINITY;
/** The router calls this when a page change starts and again when the new page has rendered. */
export function markNavigation() {
	navigatedAt = performance.now();
}
const navigating = () => performance.now() - navigatedAt < 420;
/** A Quick Look opening or closing: a reflow waits for it rather than cut it off. */
let quickLookMotion: Promise<void> | null = null;

/**
 * Runs a DOM update inside a view transition. "reflow" and the Quick Look kinds keep the page still
 * and move only the named covers (theme.css styles each by html[data-vt]); "nav" fades the page like
 * a navigation. React state set inside `update` is flushed synchronously so the new snapshot is the
 * new state.
 *
 * Starting a transition skips the one running, so a reflow that lands while Quick Look is opening or
 * closing (an edit made in it, the Library letting its cards move once it closes) waits until that
 * motion is done.
 */
export function viewTransition(update: () => void | Promise<void>, kind: TransitionKind = "reflow"): Promise<void> {
	if (kind === "reflow" && quickLookMotion) return quickLookMotion.then(() => viewTransition(update, kind));
	const run = async () => {
		await update();
	};
	if (!canTransition()) return run();
	if ((kind === "reflow" || kind === "overlay" || kind === "swap") && navigating()) return run();
	const root = document.documentElement;
	const mine = ++generation;
	const before = kind === "reflow" ? nameElements(new Set()) : new Set<string>();
	root.dataset.vt = kind;
	const t = document.startViewTransition(async () => {
		await run();
		// Cards React re-created (moved to another section) need their names again in the new DOM.
		if (kind === "reflow") nameElements(before);
	});
	t.ready.catch(() => {}); // a newer transition skipped this one: not an error
	const finished = t.finished
		.catch(() => {})
		.finally(() => {
			if (quickLookMotion === finished) quickLookMotion = null;
			// Only the latest transition tidies up; an older one finishing mustn't strip a newer one's names.
			if (mine !== generation) return;
			if (root.dataset.vt === kind) delete root.dataset.vt;
			clearDynamic();
		});
	if (kind === "ql-open" || kind === "ql-close") quickLookMotion = finished;
	return finished;
}

/**
 * Closes an overlay (palette, dialog, sheet) so it fades out instead of vanishing: the page stays
 * still and only the element marked data-overlay fades (theme.css, html[data-vt="overlay"]).
 * For a plain dismissal (Esc, a click outside, Cancel). When closing is followed by a page change or
 * an edit that moves cards, close directly: that motion is the feedback.
 */
export function closeOverlay(close: () => void): void {
	void viewTransition(() => flushSync(close), "overlay");
}

/**
 * Sets React state while one region of the page cross-fades (200 ms) and everything around it stays
 * still: for when what a region shows is replaced rather than rearranged (another tab's wall, the
 * next pick, list or map). Mark the region data-swap; only one element on the page may carry it.
 */
export function swap(set: () => void): void {
	void viewTransition(() => flushSync(set), "swap");
}

/** Sets React state inside a reflow transition: tabs, sort, filters, toggles. */
export function reflow(set: () => void): void {
	void viewTransition(() => flushSync(set), "reflow");
}

/**
 * Shows `items`, but when their layout changes (the signature: order, sections, view mode) the
 * switch happens inside a reflow transition, so cards slide to their new places. Data that changes
 * without moving anything (a progress bump) and changes with `animate` false (typing in the filter)
 * apply at once.
 */
export function useReflow<T>(items: T[], signature: string, animate = true): T[] {
	const [shown, setShown] = useState({ items, signature });
	const changed = !sameItems(shown.items, items);
	const instant = changed && (!animate || shown.signature === signature || shown.items.length === 0 || !canTransition() || navigating());
	if (instant) setShown({ items, signature });
	useEffect(() => {
		if (sameItems(shown.items, items)) return;
		void viewTransition(() => flushSync(() => setShown({ items, signature })), "reflow");
	}, [items, signature, shown]);
	return instant || !changed ? items : shown.items;
}

const sameItems = <T,>(a: T[], b: T[]) => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));

// --- small moments ---------------------------------------------------------------------

/** ♥ pop: scale 1 → 1.45 → 0.9 → 1 over 420 ms. */
export function pop(el: Element | null | undefined, delay = 0) {
	if (!el || reducedMotion() || typeof el.animate !== "function") return;
	el.animate(
		[{ transform: "scale(1)" }, { transform: "scale(1.45)", offset: 0.3 }, { transform: "scale(0.9)", offset: 0.6 }, { transform: "scale(1)" }],
		{ duration: 420, delay, easing: EASE },
	);
}

/** The + button bump. */
export function bump(el: Element | null | undefined) {
	if (!el || reducedMotion() || typeof el.animate !== "function") return;
	el.animate([{ transform: "scale(1)" }, { transform: "scale(1.12)", offset: 0.4 }, { transform: "scale(1)" }], { duration: 300, easing: EASE });
}

/** A number that changed rolls up into place, like an odometer (260 ms). */
export function roll(el: Element | null | undefined) {
	if (!el || reducedMotion() || typeof el.animate !== "function") return;
	el.animate(
		[
			{ transform: "translateY(55%)", opacity: 0 },
			{ transform: "none", opacity: 1 },
		],
		{ duration: 260, easing: EASE },
	);
}

/** Scrolls an element into view, smoothly unless Reduce Motion is on (or `instant`: a held arrow key). */
export function reveal(el: Element | null | undefined, instant = false) {
	el?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: instant || reducedMotion() ? "auto" : "smooth" });
}
