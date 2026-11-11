import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Palette } from "../components/Palette";
import { api, onMenu } from "../rpc";
import { applyTheme, storedTheme } from "./settings/Appearance";

// The system-wide command bar's page (#/bar): the palette alone, on a transparent floating window.
// The main process (src/bun/globalBar.ts) shows and hides the window; this page tells it when you're
// done, and which page you asked to see. Pages open in the main window, never here.

/** True in the command bar's own window, which loads the app's page at #/bar. */
export const IN_BAR = typeof location !== "undefined" && location.hash.startsWith("#/bar");

// Transparent all around the palette (theme.css, html.bar).
if (IN_BAR) document.documentElement.classList.add("bar");

export function BarPage() {
	const router = useRouter();
	const qc = useQueryClient();
	// A new palette each time the bar opens: an empty, focused field and fresh results.
	const [round, setRound] = useState(0);
	const opened = useRef<string | null>(null);
	const settling = useRef(false);

	// The palette closes first and navigates right after, so the decision waits a tick: a page you
	// asked for opens in the main window; otherwise (Esc, or a command that recorded something) the
	// bar just hides and focus goes back to the app you were in.
	const settle = useCallback(() => {
		if (settling.current) return;
		settling.current = true;
		setTimeout(() => {
			settling.current = false;
			const to = opened.current;
			opened.current = null;
			void (to ? api.openInMainWindow({ to }) : api.hideBar({})).catch((e) => console.error("[command bar]", e));
			setRound((r) => r + 1);
		}, 0);
	}, []);

	// The bar stays on #/bar: a navigation is stopped here and passed to the main window.
	useEffect(
		() =>
			router.history.block({
				blockerFn: ({ nextLocation }) => {
					if (nextLocation.pathname === "/bar") return false;
					opened.current = nextLocation.pathname + nextLocation.search;
					settle();
					return true;
				},
				enableBeforeUnload: false,
			}),
		[router, settle],
	);

	// The main process asks for the palette each time it shows the bar: start fresh, in the theme
	// the main window last chose, with current data.
	useEffect(
		() =>
			onMenu((action) => {
				if (action !== "palette") return;
				applyTheme(storedTheme(), false);
				void qc.invalidateQueries();
				setRound((r) => r + 1);
			}),
		[qc],
	);

	return <Palette key={round} onClose={settle} />;
}
