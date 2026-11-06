// Sidebar views, in their own module so Shell and router don't import each other
// (that cycle made NAV undefined when the Shell module first ran).
/** Sidebar views, in order. ⌘1–⌘7 come from the menu bar (src/bun/index.ts). */
export const NAV = [
	{ to: "/", label: "Home", key: "1", action: "home" },
	{ to: "/library", label: "Library", key: "2", action: "library" },
	{ to: "/tiers", label: "Tiers", key: "3", action: "tiers" },
	{ to: "/browse", label: "Browse", key: "4", action: "browse" },
	{ to: "/stats", label: "Stats", key: "5", action: "stats" },
	{ to: "/import", label: "Import", key: "6", action: "import" },
	{ to: "/settings", label: "Settings", key: "7", action: "settings" },
] as const;
