// Sidebar views, in their own module so Shell and router don't import each other
// (that cycle made NAV undefined when the Shell module first ran).
/**
 * Sidebar views, in order. Their ⌘ keys come from the menu bar (src/bun/index.ts): ⌘1–⌘9 for the
 * nine that had them first, ⌘0 for Pick (added later, so the others keep their numbers), and
 * Settings on the standard Mac ⌘, (Compendium → Settings…).
 */
export const NAV = [
	{ to: "/", label: "Home", key: "1", action: "home" },
	{ to: "/library", label: "Library", key: "2", action: "library" },
	{ to: "/tiers", label: "Tiers", key: "3", action: "tiers" },
	{ to: "/commonplace", label: "Commonplace", key: "4", action: "commonplace" },
	{ to: "/map", label: "Map", key: "5", action: "map" },
	{ to: "/browse", label: "Browse", key: "6", action: "browse" },
	{ to: "/pick", label: "Pick", key: "0", action: "pick" },
	{ to: "/stats", label: "Stats", key: "7", action: "stats" },
	{ to: "/review", label: "Review", key: "8", action: "review" },
	{ to: "/import", label: "Import", key: "9", action: "import" },
	{ to: "/settings", label: "Settings", key: ",", action: "settings" },
] as const;

/** The views with a ⌘-number, in order: ⌘1 to ⌘9. */
export const NUMBERED_VIEWS = NAV.filter((n) => /^[1-9]$/.test(n.key));

/**
 * The sidebar's bottom group, in order. "hotkeys" isn't a view: it opens the Hotkeys overlay
 * (components/Hotkeys.tsx) over whatever view you're on, and is never the highlighted item.
 */
export const SIDEBAR_BOTTOM = ["review", "import", "hotkeys", "settings"] as const;

/** The Hotkeys item: `?` opens it from anywhere but a text field. */
export const HOTKEYS = { label: "Hotkeys", key: "?" } as const;
