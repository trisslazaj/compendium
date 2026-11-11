import { Fragment, useEffect, useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../rpc";
import { kindLabel, libraryMetaQuery, useKinds } from "../lib/kinds";
import { keyAlternatives, shortcutGroups, type ShortcutRow } from "../lib/shortcuts";
import { formatShortcut } from "../../shared/shortcut";
import { HOTKEYS } from "../nav";
import { scaleIn } from "./Dialog";

// The Hotkeys overlay: every shortcut on one frosted sheet (the list is lib/shortcuts.ts). Opened
// from the sidebar or with ? (Shell.tsx); Esc, ? again or a click outside closes it. While it's
// open it owns the keyboard, like the palette: `data-dialog` makes page shortcuts stand down
// (lib/keys.ts dialogOpen), and a capture-phase listener keeps every other key from the page.

export function Hotkeys({ onClose }: { onClose: () => void }) {
	const panel = useRef<HTMLDivElement>(null);
	const close = useRef(onClose);
	close.current = onClose;

	const meta = useQuery(libraryMetaQuery);
	const kinds = useKinds();
	// The system-wide command bar's shortcut, listed only while it is switched on (same query key as Settings).
	const bar = useQuery({ queryKey: ["settings", "globalBar"], queryFn: () => api.getGlobalBar({}) });
	const globalShortcut = bar.data?.available && bar.data.enabled ? formatShortcut(bar.data.shortcut) : null;

	// Prefixes in the order Settings lists the kinds.
	const order = new Map(kinds.all.map((k, i) => [k.id, i]));
	const prefixes = Object.entries(meta.data?.prefixes ?? {})
		.sort(([, a], [, b]) => (order.get(a) ?? 999) - (order.get(b) ?? 999))
		.map(([prefix, kind]) => ({ prefix, label: kindLabel(kind) }));
	const groups = shortcutGroups({ prefixes, globalShortcut });

	useLayoutEffect(() => scaleIn(panel.current, { from: 0.97, duration: 180 }), []);
	useEffect(() => {
		const prev = document.activeElement as HTMLElement | null;
		const el = panel.current;
		// Focused, so arrows, Space and the page keys scroll the sheet.
		el?.focus({ preventScroll: true });
		const onKey = (e: KeyboardEvent) => {
			// ⌘ keys belong to the menu bar; any menu command closes the sheet (Shell.tsx).
			if (e.metaKey || e.ctrlKey) return;
			e.stopPropagation();
			if (e.key === "Escape" || e.key === HOTKEYS.key) {
				e.preventDefault();
				close.current();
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
		<div className="hk" data-dialog onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
			<div ref={panel} className="hkp" role="dialog" aria-modal="true" aria-label={HOTKEYS.label} tabIndex={-1}>
				<header className="hk-head">
					<h2>{HOTKEYS.label}</h2>
					<span>
						<kbd className="hk-cap">{HOTKEYS.key}</kbd> or <kbd className="hk-cap">Esc</kbd> to close
					</span>
				</header>
				<div className="hk-cols">
					{groups.map((g) => (
						<section key={g.title} className="hk-group">
							<h3>{g.title}</h3>
							<div className={g.paired ? "hk-rows paired" : "hk-rows"}>
								{g.rows.map((row, i) => (
									<Row key={i} row={row} />
								))}
							</div>
							{g.note && <p className="hk-note">{g.note}</p>}
						</section>
					))}
				</div>
			</div>
		</div>
	);
}

/** Two grid cells: what to press (or do), then what it does. A typed command takes the full width. */
function Row({ row }: { row: ShortcutRow }) {
	if ("example" in row) {
		return (
			<div className="hk-exrow">
				<code className="hk-ex">{row.example}</code>
				<span className="hk-label">{row.label}</span>
			</div>
		);
	}
	let what;
	if ("keys" in row) {
		what = (
			<span className="hk-keys">
				{keyAlternatives(row.keys).map((alt, i) => (
					<Fragment key={i}>
						{i > 0 && <span className="hk-or">or</span>}
						{alt.map((cap) => (
							<kbd key={cap} className="hk-cap">
								{cap}
							</kbd>
						))}
					</Fragment>
				))}
			</span>
		);
	} else what = <span className="hk-mouse">{row.mouse}</span>;
	return (
		<>
			{what}
			<span className="hk-label">{row.label}</span>
		</>
	);
}
