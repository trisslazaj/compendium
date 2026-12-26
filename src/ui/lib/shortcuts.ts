// Every shortcut the app has, for the Hotkeys overlay (components/Hotkeys.tsx), which reads only
// this. Nothing here drives a handler: the keys live where they act (lib/selection.ts and
// lib/cardKeys.ts for covers, the Shell and the menu bar in src/bun/index.ts, the palette).
//
// ADDING, CHANGING OR REMOVING A KEY? Update this list in the same change, or the sheet lies.
// The cap is ten rows (MAX_KEYS, checked by tests/shortcuts.test.ts): the command bar does what
// letter keys used to, so a new action gets a command word, not a key. Keys that are simply how a
// focused control works (typing, arrows in a menu, ↩ in a field) aren't listed, nor are ⌘N, ⌘B and ⌘,,
// which the menu bar and their own buttons show.

import { HOTKEYS, NUMBERED_VIEWS } from "../nav";

/** What to press, as caps separated by spaces ("← → ↑ ↓ ↩"); a combination is one cap ("⌘Z"). */
export interface KeyRow {
	keys: string;
	label: string;
}

/** A command typed into the command bar, shown as typed text. */
export interface ExampleRow {
	example: string;
	label: string;
}

/** The most rows the sheet may have. */
export const MAX_KEYS = 10;

/** "← → ↑ ↓ ↩" → ["←", "→", "↑", "↓", "↩"]. */
export const keyCaps = (keys: string): string[] => keys.split(/\s+/).filter(Boolean);

/**
 * The keys, in the order the sheet shows them. `globalShortcut` is the system-wide command bar's
 * shortcut as one cap ("⌃⌥K"), passed in only while Settings → Command Bar has it switched on.
 */
export function hotkeyRows({ globalShortcut }: { globalShortcut?: string | null } = {}): KeyRow[] {
	// ⌘1 to ⌘9, down the sidebar. Settings is on ⌘, (Compendium → Settings…), the standard Mac key, so it isn't listed.
	const first = NUMBERED_VIEWS[0]!;
	const last = NUMBERED_VIEWS[NUMBERED_VIEWS.length - 1]!;
	return [
		// Menu bar items (src/bun/index.ts); the browser preview listens for the same keys in Shell.tsx.
		{ keys: "⌘K", label: "Command bar" },
		...(globalShortcut ? [{ keys: globalShortcut, label: "Command bar from any app" }] : []),
		// lib/selection.ts: covers, shelves and lists; Quick Look follows the selection.
		{ keys: "← → ↑ ↓ ↩", label: "Move and open" },
		{ keys: "Space", label: "Quick Look" },
		// lib/cardKeys.ts on covers, work/EntryRow.tsx on the work page. = is the same key and works too.
		{ keys: "+", label: "Next chapter or episode" },
		{ keys: "Esc", label: "Back, or close what’s open" },
		{ keys: HOTKEYS.key, label: HOTKEYS.label },
		// The palette, right after a command, while its confirmation is up.
		{ keys: "⌘Z", label: "Undo the last command" },
		{ keys: `⌘${first.key}–⌘${last.key}`, label: "Switch view" },
		{ keys: "⌘[ ⌘]", label: "Back and forward" },
	];
}

/** How a command reads, for the sheet's command bar block. */
export const COMMAND_SHAPE = "action media quantifier";

/** A few commands to copy, each with a few words on what it records (the grammar: src/shared/command.ts). */
export const COMMAND_EXAMPLES: ExampleRow[] = [
	{ example: "read tbate 250", label: "Up to Ch. 250" },
	{ example: "watched severance +3", label: "Three more" },
	{ example: "finish dune 4.5 2019", label: "Done, ★★★★½, in 2019" },
	{ example: "add blood meridian", label: "To the Backlog" },
	// A note takes anything after the word; @ attaches a work.
	{ example: "note what a panel @berserk", label: "A note on Berserk" },
	{ example: "delete dune", label: "Out of your library" },
];
