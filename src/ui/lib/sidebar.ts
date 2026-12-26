import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";

// The sidebar can be put away to give a page the whole window (the button at the left of the toolbar,
// or ⌘B). While it's away it slides out over the page when the pointer rests on the window's left edge
// or on that button, so changing view never means bringing it back first.

/** Whether it's put away, remembered on this Mac like the theme. */
const KEY = "compendium-sidebar-hidden";

/** Long enough that passing over the edge, or leaving the window across it, doesn't bring it out. */
const REST = 140;
/** On the way to Back or Forward the pointer crosses the button, so that takes a little longer. */
const REST_BUTTON = 320;
/** How long the pointer can stray off it before it slips away again. */
const STRAY = 260;

export function useSidebar() {
	const [hidden, setHidden] = useState(() => {
		try {
			return localStorage.getItem(KEY) === "1";
		} catch {
			return false;
		}
	});
	const [out, setOut] = useState(false);
	const timer = useRef(0);
	const later = useCallback((to: boolean, ms: number) => {
		clearTimeout(timer.current);
		timer.current = window.setTimeout(() => setOut(to), ms);
	}, []);
	useEffect(() => () => clearTimeout(timer.current), []);

	const toggle = useCallback(() => {
		clearTimeout(timer.current);
		setOut(false);
		setHidden((h) => {
			try {
				localStorage.setItem(KEY, h ? "0" : "1");
			} catch {
				// Private storage can refuse; the choice then lasts until the window closes.
			}
			return !h;
		});
	}, []);
	/** You picked something in it: out of the way at once. */
	const away = useCallback(() => {
		clearTimeout(timer.current);
		setOut(false);
	}, []);

	return {
		hidden,
		/** Slid out over the page while it's put away. */
		out: hidden && out,
		toggle,
		away,
		/** For whatever brings it out, and for the sidebar itself, which stays while the pointer is on it. */
		edge: { onPointerEnter: (e: PointerEvent) => hidden && !e.buttons && later(true, REST), onPointerLeave: () => hidden && later(false, STRAY) },
		button: { onPointerEnter: (e: PointerEvent) => hidden && !e.buttons && later(true, REST_BUTTON), onPointerLeave: () => hidden && later(false, STRAY) },
		panel: { onPointerEnter: () => hidden && out && later(true, 0), onPointerLeave: () => hidden && later(false, STRAY) },
	};
}
