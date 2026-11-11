// Every shortcut the app has, grouped for the Hotkeys overlay (components/Hotkeys.tsx), which reads
// only this. Nothing here drives a handler: the keys live where they act (lib/selection.ts,
// lib/cardKeys.ts, the useKeys callers, onKeyDown handlers, the palette, the menu bar in
// src/bun/index.ts).
//
// ADDING, CHANGING OR REMOVING A KEY? Update this list in the same change, or the sheet lies.
// List only what the code really handles. tests/shortcuts.test.ts checks the shape.

import { HOTKEYS, NAV } from "../nav";

/**
 * A key row. `keys` is what to press: caps separated by spaces ("b s c", "← → ↑ ↓"), with "or"
 * between alternatives ("= or +"). A combination is one cap: "⌥←", "⌘↩", "⇧L".
 */
export interface KeyRow {
	keys: string;
	label: string;
}
/** A command typed into the command bar, shown as typed text. */
export interface ExampleRow {
	example: string;
	label: string;
}
/** Something done with the mouse, in a few words. */
export interface MouseRow {
	mouse: string;
	label: string;
}
export type ShortcutRow = KeyRow | ExampleRow | MouseRow;

export interface ShortcutGroup {
	title: string;
	rows: ShortcutRow[];
	/** One quiet line under the rows: where the keys apply, or what else to know. */
	note?: string;
	/** Short rows two to a line (the kind prefixes). */
	paired?: boolean;
}

export interface ShortcutContext {
	/** The saved palette prefixes with their kinds' labels, in kind order ("mg" → "Manga"). */
	prefixes?: { prefix: string; label: string }[];
	/** The system-wide command bar shortcut as one cap ("⌥Space"), when Settings has one. */
	globalShortcut?: string | null;
}

/** "= or +" → [["="], ["+"]]; "← → ↑ ↓" → [["←", "→", "↑", "↓"]]. */
export function keyAlternatives(keys: string): string[][] {
	return keys
		.split(/\s+or\s+/)
		.map((alt) => alt.split(/\s+/).filter(Boolean))
		.filter((alt) => alt.length > 0);
}

// --- the list ---------------------------------------------------------------------------------------

/** Every group, in the order the sheet shows them. */
export function shortcutGroups(ctx: ShortcutContext = {}): ShortcutGroup[] {
	const groups: ShortcutGroup[] = [
		{
			// Menu bar items (src/bun/index.ts); the browser preview listens for the same keys in Shell.tsx.
			title: "Everywhere",
			rows: [
				{ keys: "⌘K", label: "Command bar" },
				// The system-wide bar's shortcut (Settings → Command Bar), passed in only while it is switched on.
				...(ctx.globalShortcut ? [{ keys: ctx.globalShortcut, label: "Open the command bar from any app" }] : []),
				{ keys: "⌘N", label: "Add manually" },
				...NAV.map((n) => ({ keys: `⌘${n.key}`, label: n.label })),
				{ keys: "⌘[", label: "Back" },
				{ keys: "⌘]", label: "Forward" },
				{ keys: HOTKEYS.key, label: HOTKEYS.label },
				{ keys: "Esc", label: "Leave a field, or close what’s open" },
				{ keys: "↑ ↓ ↩", label: "Choose in a menu" },
			],
		},
		{
			// lib/selection.ts (moving, ↩, Space) and lib/cardKeys.ts (the rest); / is Library.tsx.
			title: "Covers and grids",
			rows: [
				{ keys: "← → ↑ ↓", label: "Move" },
				{ keys: "h j k l", label: "Move" },
				{ keys: "↩", label: "Open" },
				{ keys: "Space", label: "Quick Look" },
				{ keys: "= or +", label: "Next unit" },
				{ keys: ".", label: "Half a unit" },
				{ keys: "−", label: "Back one unit" },
				{ keys: "⇧L", label: "Love" },
				{ keys: "p", label: "Provisional rating" },
				{ keys: "b s c", label: "Backlog, In Progress, Completed" },
				{ keys: "r", label: "Rate, on the work page" },
				{ keys: "e", label: "Note, on the work page" },
				{ keys: "/", label: "Filter the Library" },
			],
			note: "Browse: b s c add the selected result. Stats: move, open and Quick Look only. In the filter, ↩ or ↓ goes back to the covers.",
		},
		{
			// lib/selection.ts drives it; components/QuickLook.tsx draws it.
			title: "Quick Look",
			rows: [
				{ keys: "Space or Esc", label: "Close" },
				{ keys: "← → ↑ ↓", label: "Flip through" },
				{ keys: "↩", label: "Open" },
			],
			note: "The keys for covers work on it too.",
		},
		{
			// routes/Tiers.tsx.
			title: "Tiers",
			rows: [
				{ keys: "⌥← ⌥→", label: "Move one place in its row" },
				{ keys: "Esc", label: "Cancel a drag" },
			],
		},
		{
			// routes/work/EntryRow.tsx and Journal.tsx; Work.tsx and Catalogue.tsx for Esc, b s c and ↩.
			title: "Work page",
			rows: [
				{ keys: "b s c", label: "Backlog, In Progress, Completed" },
				{ keys: "= or +", label: "Next unit" },
				{ keys: ".", label: "Half a unit" },
				{ keys: "−", label: "Back one unit" },
				{ keys: "l", label: "Love" },
				{ keys: "p", label: "Provisional rating" },
				{ keys: "r", label: "Rate" },
				{ keys: "e", label: "Write a note" },
				{ keys: "⌘↩", label: "Done with the note" },
				{ keys: "Esc", label: "Back" },
			],
			note: "On a work you don’t have, b s c add it. On a search result you have, ↩ opens yours.",
		},
		{
			// components/RatingPicker.tsx, once r (or a click) has focused the stars.
			title: "Rating",
			rows: [
				{ keys: "← →", label: "Half a star" },
				{ keys: "0", label: "Clear" },
				{ keys: "↩", label: "Save" },
				{ keys: "Esc", label: "Cancel, then leave" },
			],
		},
		{
			// The ⌘K command grammar (components/Palette.tsx and its command modules).
			title: "Command bar",
			rows: [
				{ example: "action media quantifier", label: "Type it like this" },
				{ keys: "Tab", label: "Accept the suggestion" },
				{ keys: "↑ ↓", label: "Pick which title it means" },
				{ keys: "↩", label: "Run it" },
				{ keys: "⌘Z", label: "Undo the last command" },
				{ keys: "Esc", label: "Close" },
				{ example: "read tbate 250", label: "Up to Ch. 250" },
				{ example: "watched severance +3", label: "Three more" },
				{ example: "watched severance", label: "The next one" },
				{ example: "finish dune 4.5 2019", label: "Completed, ★★★★½, finished in 2019" },
				{ example: "rate dune 4", label: "Rate it ★★★★" },
				{ example: "love dune", label: "Love" },
				{ example: "start mr robot", label: "In progress" },
				{ example: "add blood meridian", label: "To the backlog" },
				{ example: "hold frieren", label: "On Hold" },
				{ example: "drop boruto", label: "Dropped" },
				{ example: "open dune", label: "Open its page" },
			],
			note: "Undo appears on the confirmation. Without an action word, it searches and adds as below.",
		},
		{
			// components/Palette.tsx, plain text.
			title: "Search and add",
			rows: [
				{ keys: "↓", label: "Into the results, and down" },
				{ keys: "↑", label: "Up, and back to typing" },
				{ keys: "↩", label: "Open" },
				{ keys: "⌘↩", label: "Add and open" },
				{ keys: "b s c", label: "Backlog, Start, Completed" },
				{ keys: "Tab or ⇧Tab", label: "Scope" },
				{ keys: "Esc", label: "Close" },
			],
			note: "In the results, any other key goes back to typing.",
		},
	];

	// Your own prefixes (Settings → Palette Prefixes), so the sheet never shows stale ones.
	if (ctx.prefixes?.length) {
		groups.push({
			title: "Kind prefixes",
			rows: ctx.prefixes.map((p) => ({ keys: `${p.prefix}:`, label: p.label })),
			paired: true,
			note: "Start a search with one to look in that kind only, as in “mg: berserk”.",
		});
	}

	groups.push(
		{
			// routes/RoughlyWhen.tsx.
			title: "Roughly When?",
			rows: [
				{ keys: "↩", label: "Save, then next" },
				{ keys: "← →", label: "Year before or after" },
				{ keys: "↑ ↓", label: "Row above or below" },
				{ keys: "Esc", label: "Leave the field" },
			],
			note: "Type 2019, Mar 2019 or 3/2019; an empty ↩ skips. Out of the field, j k move and ↩ or a digit goes back in.",
		},
		{
			// routes/Import.tsx (review step) and routes/Review.tsx.
			title: "Import and Review",
			rows: [
				{ keys: "↑ ↓ or j k", label: "Move between lines" },
				{ keys: "1–5", label: "Pick that match" },
				{ keys: "m", label: "Add by hand" },
				{ keys: "x", label: "Skip" },
				{ keys: "s or /", label: "Search sources (Review)" },
				{ keys: "r", label: "Re-match (Review)" },
			],
		},
		{
			// lib/selection.ts (pointing, clicks), routes/Tiers.tsx (drag), components/CoverCard.tsx (+).
			title: "Mouse",
			rows: [
				{ mouse: "Point at a cover", label: "Select it" },
				{ mouse: "Double-click", label: "Open, in Library, Tiers and Browse" },
				{ mouse: "Click", label: "Open, on Home and Stats" },
				{ mouse: "Drag a cover", label: "Rank it, in Tiers" },
				{ mouse: "+ on a cover", label: "Next unit" },
				{ mouse: "Click outside", label: "Close what’s open" },
			],
		},
	);
	return groups;
}
