// System-wide shortcuts, for the floating command bar (src/bun/globalBar.ts): how one reads (⌃⌥K),
// how Electrobun spells it ("Control+Option+K"), and which ones Compendium refuses. Shared by the
// core (which validates the setting), the main process (which registers it) and Settings (which
// records it).
import type { Shortcut, ShortcutModifier } from "./rpc";

/** In the order macOS writes them: ⌃⌥⇧⌘. */
export const MODIFIERS: readonly ShortcutModifier[] = ["control", "option", "shift", "command"];

const SYMBOL: Record<ShortcutModifier, string> = { control: "⌃", option: "⌥", shift: "⇧", command: "⌘" };
const ACCELERATOR: Record<ShortcutModifier, string> = { control: "Control", option: "Option", shift: "Shift", command: "Command" };

/** Control+Option+K: it echoes ⌘K, and stays clear of ⌘Space and ⌥Space, which other apps often take. */
export const DEFAULT_SHORTCUT: Shortcut = { modifiers: ["control", "option"], key: "K" };

/** A letter, a digit or Space: keys every layout has, and that Electrobun knows by name. */
export const SHORTCUT_KEY = /^([A-Z0-9]|Space)$/;

/** Modifiers deduplicated and in macOS order, the key in capitals: one spelling per shortcut. */
export function normalizeShortcut(s: Shortcut): Shortcut {
	const key = s.key.length === 1 ? s.key.toUpperCase() : s.key;
	return { modifiers: MODIFIERS.filter((m) => s.modifiers.includes(m)), key };
}

/** The keycaps, in macOS order: ["⌃", "⌥", "K"]. */
export function shortcutCaps(s: Shortcut): string[] {
	const n = normalizeShortcut(s);
	return [...n.modifiers.map((m) => SYMBOL[m]), n.key];
}

/** "⌃⌥K", "⌃⌥Space". */
export const formatShortcut = (s: Shortcut): string => shortcutCaps(s).join("");

/** Electrobun's accelerator string: "Control+Option+K". */
export function toAccelerator(s: Shortcut): string {
	const n = normalizeShortcut(s);
	return [...n.modifiers.map((m) => ACCELERATOR[m]), n.key].join("+");
}

// Shortcuts the Mac (or nearly every Mac app) already uses. The bar's shortcut isn't exclusive: the
// app you're in still gets the keys, so one of these would do two things at once.
const TAKEN: Record<string, string> = {
	"Control+Command+Space": "the emoji picker",
	"Option+Command+Space": "Finder's search window",
	"Control+Command+Q": "Lock Screen",
	"Control+Command+F": "full screen",
	"Control+Command+D": "Look Up",
	"Option+Command+D": "show and hide the Dock",
	"Option+Command+H": "Hide Others",
	"Option+Command+M": "Minimize All",
	"Option+Command+W": "Close All",
};

/** Why a shortcut won't do, as a sentence to show; null when it's fine. */
export function shortcutProblem(s: Shortcut): string | null {
	const n = normalizeShortcut(s);
	if (!SHORTCUT_KEY.test(n.key)) return "Use a letter, a digit or Space, with modifier keys.";
	// macOS still passes the keys to the app you're in, so fewer than two of these could type
	// something there (⌥K types ˚) or trigger its own shortcut.
	if (n.modifiers.filter((m) => m !== "shift").length < 2) return "Hold at least two of ⌃ ⌥ ⌘, so the shortcut never types anything in the app you're in.";
	const taken = TAKEN[toAccelerator(n)];
	if (taken) return `${formatShortcut(n)} is ${taken} on a Mac. Pick another.`;
	return null;
}

/** The key a KeyboardEvent.code stands for ("KeyK" → "K", "Digit7" → "7"), or null for any other key. */
export function keyFromCode(code: string): string | null {
	if (/^Key[A-Z]$/.test(code)) return code.slice(3);
	if (/^Digit[0-9]$/.test(code)) return code.slice(5);
	if (code === "Space") return "Space";
	return null;
}

/** The modifiers held in a key event, in macOS order. */
export function modifiersOf(e: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): ShortcutModifier[] {
	const held: Record<ShortcutModifier, boolean> = { control: e.ctrlKey, option: e.altKey, shift: e.shiftKey, command: e.metaKey };
	return MODIFIERS.filter((m) => held[m]);
}
