// Sidebar views, in their own module so Shell and router don't import each other
// (that cycle made NAV undefined when the Shell module first ran).
/** Sidebar views, in order. ⌘1–⌘8 come from the menu bar (src/bun/index.ts). */
export const NAV = [
	{ to: "/", label: "Home", key: "1", action: "home" },
	{ to: "/library", label: "Library", key: "2", action: "library" },
	{ to: "/tiers", label: "Tiers", key: "3", action: "tiers" },
	{ to: "/browse", label: "Browse", key: "4", action: "browse" },
	{ to: "/stats", label: "Stats", key: "5", action: "stats" },
	{ to: "/review", label: "Review", key: "6", action: "review" },
	{ to: "/import", label: "Import", key: "7", action: "import" },
	{ to: "/settings", label: "Settings", key: "8", action: "settings" },
] as const;

/**
 * The sidebar's bottom group, in order. "hotkeys" isn't a view: it opens the Hotkeys overlay
 * (components/Hotkeys.tsx) over whatever view you're on, and is never the highlighted item.
 */
export const SIDEBAR_BOTTOM = ["review", "import", "hotkeys", "settings"] as const;

/** The Hotkeys item: `?` opens it from anywhere but a text field. */
export const HOTKEYS = { label: "Hotkeys", key: "?" } as const;
