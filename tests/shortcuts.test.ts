import { describe, expect, test } from "bun:test";
import { NAV, NUMBERED_VIEWS } from "../src/ui/nav";
import { COMMAND_EXAMPLES, hotkeyRows, keyCaps, MAX_KEYS } from "../src/ui/lib/shortcuts";
import { readCommand } from "../src/shared/command";

// The Hotkeys sheet's list (src/ui/lib/shortcuts.ts): its shape, not the handlers behind it.

describe("shortcut registry", () => {
	test("never more than ten keys, with the system-wide shortcut listed", () => {
		expect(MAX_KEYS).toBe(10);
		expect(hotkeyRows({ globalShortcut: "⌃⌥K" }).length).toBeLessThanOrEqual(MAX_KEYS);
		expect(hotkeyRows().length).toBeLessThanOrEqual(MAX_KEYS);
	});

	test("every row has keys and a label, and no key is listed twice", () => {
		const seen = new Map<string, string>();
		const clashes: string[] = [];
		for (const row of hotkeyRows({ globalShortcut: "⌃⌥K" })) {
			expect(row.label.trim()).not.toBe("");
			expect(keyCaps(row.keys).length).toBeGreaterThan(0);
			for (const cap of keyCaps(row.keys)) {
				const before = seen.get(cap);
				if (before) clashes.push(`${cap} is both "${before}" and "${row.label}"`);
				seen.set(cap, row.label);
			}
		}
		expect(clashes).toEqual([]);
	});

	test("no single letter is a shortcut: the command bar does what they did", () => {
		const caps = hotkeyRows({ globalShortcut: "⌃⌥K" }).flatMap((r) => keyCaps(r.keys));
		expect(caps.filter((cap) => /^[a-z]$/i.test(cap))).toEqual([]);
	});

	test("the system-wide shortcut shows only while it's switched on", () => {
		const anyApp = (rows: ReturnType<typeof hotkeyRows>) => rows.find((r) => r.label === "Command bar from any app");
		expect(anyApp(hotkeyRows())).toBeUndefined();
		expect(anyApp(hotkeyRows({ globalShortcut: null }))).toBeUndefined();
		expect(anyApp(hotkeyRows({ globalShortcut: "⌃⌥K" }))?.keys).toBe("⌃⌥K");
	});

	test("the view row follows the sidebar: ⌘1–⌘9 in its order, Settings on ⌘, and not listed; the map isn't a view", () => {
		const views = hotkeyRows().find((r) => r.label === "Switch view")!;
		expect(views.keys).toBe(`⌘${NUMBERED_VIEWS[0]!.key}–⌘${NUMBERED_VIEWS[NUMBERED_VIEWS.length - 1]!.key}`);
		expect(views.keys).toBe("⌘1–⌘9");
		expect(NAV.map((n) => n.label)).toEqual(["Home", "Library", "Tiers", "Commonplace", "Browse", "Pick", "Stats", "Review", "Import", "Settings"]);
		// Every view but Settings has a number, and the numbers run down the sidebar.
		expect(NUMBERED_VIEWS.map((n) => n.label)).toEqual(["Home", "Library", "Tiers", "Commonplace", "Browse", "Pick", "Stats", "Review", "Import"]);
		expect(NUMBERED_VIEWS.map((n) => n.key)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
		expect(NAV.find((n) => n.action === "settings")?.key).toBe(",");
		expect(hotkeyRows().some((r) => r.keys.includes("⌘,"))).toBe(false);
	});

	test("every command bar example reads as a command", () => {
		expect(COMMAND_EXAMPLES.length).toBeGreaterThan(0);
		for (const ex of COMMAND_EXAMPLES) expect(readCommand(ex.example)).not.toBeNull();
	});
});

describe("key caps", () => {
	test("spaces separate caps; a combination is one cap", () => {
		expect(keyCaps("← → ↑ ↓ ↩")).toEqual(["←", "→", "↑", "↓", "↩"]);
		expect(keyCaps("⌘[ ⌘]")).toEqual(["⌘[", "⌘]"]);
		expect(keyCaps("⌘1–⌘9")).toEqual(["⌘1–⌘9"]);
		expect(keyCaps("Space")).toEqual(["Space"]);
	});
});
