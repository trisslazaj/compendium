import { Fragment, useEffect, useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../rpc";
import { COMMAND_EXAMPLES, COMMAND_SHAPE, hotkeyRows, keyCaps } from "../lib/shortcuts";
import { formatShortcut } from "../../shared/shortcut";
import { HOTKEYS } from "../nav";
import { closeOverlay } from "../lib/motion";
import { scaleIn } from "./Dialog";

// The Hotkeys overlay: the app's few keys and a command bar cheat sheet on one small frosted card
// (the list is lib/shortcuts.ts, less its own ? row). Opened from the sidebar or with ? (Shell.tsx);
// Esc, ? again or a click outside closes it, fading out. While it's open it owns the keyboard, like the palette: `data-dialog`
// makes page keys stand down (lib/keys.ts dialogOpen), and a capture-phase listener keeps every
// other key from the page.

export function Hotkeys({ onClose }: { onClose: () => void }) {
	const panel = useRef<HTMLDivElement>(null);
	const close = useRef(onClose);
	close.current = onClose;

	// The system-wide command bar's shortcut, listed only while it is switched on (same query key as Settings).
	const bar = useQuery({ queryKey: ["settings", "globalBar"], queryFn: () => api.getGlobalBar({}) });
	const globalShortcut = bar.data?.available && bar.data.enabled ? formatShortcut(bar.data.shortcut) : null;
	// The sheet doesn't list the key that opens it: you're already here.
	const rows = hotkeyRows({ globalShortcut }).filter((row) => row.keys !== HOTKEYS.key);

	useLayoutEffect(() => scaleIn(panel.current, { from: 0.97, duration: 180 }), []);
	useEffect(() => {
		const prev = document.activeElement as HTMLElement | null;
		const el = panel.current;
		// Focused, so the page under it can't keep the keyboard.
		el?.focus({ preventScroll: true });
		const onKey = (e: KeyboardEvent) => {
			// ⌘ keys belong to the menu bar; any menu command closes the sheet (Shell.tsx).
			if (e.metaKey || e.ctrlKey) return;
			e.stopPropagation();
			if (e.key === "Escape" || e.key === HOTKEYS.key) {
				e.preventDefault();
				closeOverlay(() => close.current());
			} else if (e.key === "Tab") e.preventDefault(); // nothing in here to tab to
		};
		window.addEventListener("keydown", onKey, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			// Give focus back, unless what replaced the sheet (the palette after ⌘K) has already taken it.
			const now = document.activeElement;
			if (prev?.isConnected && (!now || now === document.body || el?.contains(now))) prev.focus({ preventScroll: true });
		};
	}, []);

	return (
		<div className="hk" data-dialog data-overlay onMouseDown={(e) => e.target === e.currentTarget && closeOverlay(() => close.current())}>
			<div ref={panel} className="hkp" role="dialog" aria-modal="true" aria-label={HOTKEYS.label} tabIndex={-1}>
				<header className="hk-head">
					<h2>{HOTKEYS.label}</h2>
				</header>
				{/* Two grid cells a row: what to press, then what it does. */}
				<div className="hk-rows">
					{rows.map((row) => (
						<Fragment key={row.label}>
							<span className="hk-keys">
								{keyCaps(row.keys).map((cap) => (
									<kbd key={cap} className="hk-cap">
										{cap}
									</kbd>
								))}
							</span>
							<span>{row.label}</span>
						</Fragment>
					))}
				</div>
				{/* What people come back for: how a command reads, and a few to copy. */}
				<section className="hk-bar">
					<h3>In the command bar</h3>
					<p className="hk-shape">
						<code className="hk-ex">{COMMAND_SHAPE}</code>
					</p>
					<div className="hk-rows">
						{COMMAND_EXAMPLES.map((row) => (
							<Fragment key={row.example}>
								<code className="hk-ex">{row.example}</code>
								<span>{row.label}</span>
							</Fragment>
						))}
					</div>
				</section>
			</div>
		</div>
	);
}
