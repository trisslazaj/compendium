import { describe, expect, test } from "bun:test";
import { NAV } from "../src/ui/nav";
import { keyAlternatives, shortcutGroups, type ShortcutGroup } from "../src/ui/lib/shortcuts";

// The Hotkeys sheet's list (src/ui/lib/shortcuts.ts): its shape, not the handlers behind it.

const PREFIXES = [
	{ prefix: "m", label: "Movie" },
	{ prefix: "mg", label: "Manga" },
	{ prefix: "b", label: "Book" },
];
const caps = (keys: string) => keyAlternatives(keys).flat();

function everyGroup(): ShortcutGroup[] {
	return shortcutGroups({ prefixes: PREFIXES, globalShortcut: "⌥Space" });
}

describe("shortcut registry", () => {
	test("every group has a unique title and rows, and every row a label", () => {
		const groups = everyGroup();
		expect(new Set(groups.map((g) => g.title)).size).toBe(groups.length);
		for (const g of groups) {
			expect(g.title.trim()).not.toBe("");
			expect(g.rows.length).toBeGreaterThan(0);
			for (const row of g.rows) {
				expect(row.label.trim()).not.toBe("");
				const what = "keys" in row ? row.keys : "example" in row ? row.example : row.mouse;
				expect(what.trim()).not.toBe("");
			}
		}
	});

	test("no key appears twice in a group", () => {
		const clashes: string[] = [];
		for (const g of everyGroup()) {
			const seen = new Map<string, string>();
			for (const row of g.rows) {
				if (!("keys" in row)) continue;
				for (const cap of caps(row.keys)) {
					const before = seen.get(cap);
					if (before) clashes.push(`${g.title}: ${cap} is both "${before}" and "${row.label}"`);
					seen.set(cap, row.label);
				}
			}
		}
		expect(clashes).toEqual([]);
	});

	test("the view shortcuts follow the sidebar, ⌘1 to ⌘8", () => {
		const everywhere = everyGroup().find((g) => g.title === "Everywhere")!;
		for (const n of NAV) expect(everywhere.rows).toContainEqual({ keys: `⌘${n.key}`, label: n.label });
	});

	test("the system-wide shortcut and the prefixes show only when there are some", () => {
		const bare = shortcutGroups();
		expect(bare.find((g) => g.title === "Kind prefixes")).toBeUndefined();
		expect(bare.flatMap((g) => g.rows).some((r) => r.label.includes("any app"))).toBe(false);

		const full = everyGroup();
		expect(full.find((g) => g.title === "Everywhere")!.rows).toContainEqual({ keys: "⌥Space", label: "Open the command bar from any app" });
		expect(full.find((g) => g.title === "Kind prefixes")!.rows).toEqual([
			{ keys: "m:", label: "Movie" },
			{ keys: "mg:", label: "Manga" },
			{ keys: "b:", label: "Book" },
		]);
	});
});

describe("key caps", () => {
	test("spaces separate caps, and 'or' separates alternatives", () => {
		expect(keyAlternatives("= or +")).toEqual([["="], ["+"]]);
		expect(keyAlternatives("← → ↑ ↓")).toEqual([["←", "→", "↑", "↓"]]);
		expect(keyAlternatives("↑ ↓ or j k")).toEqual([
			["↑", "↓"],
			["j", "k"],
		]);
		expect(keyAlternatives("⌥← ⌥→")).toEqual([["⌥←", "⌥→"]]);
		expect(keyAlternatives("Space")).toEqual([["Space"]]);
	});
});
