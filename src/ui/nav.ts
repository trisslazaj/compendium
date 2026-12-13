// Sidebar views, in their own module so Shell and router don't import each other
// (that cycle made NAV undefined when the Shell module first ran).
/** All menu destinations keep their familiar Mac shortcuts. */
export const NAV = [
	{ to: "/", label: "Now", key: "1", action: "home" },
	{ to: "/library", label: "Library", key: "2", action: "library" },
	{ to: "/tiers", label: "Tiers", key: "3", action: "tiers" },
	{ to: "/commonplace", label: "Commonplace", key: "4", action: "commonplace" },
	{ to: "/browse", label: "Browse", key: "5", action: "browse" },
	{ to: "/pick", label: "Pick", key: "6", action: "pick" },
	{ to: "/stats", label: "Stats", key: "7", action: "stats" },
	{ to: "/review", label: "Review", key: "8", action: "review" },
	{ to: "/import", label: "Import", key: "9", action: "import" },
	{ to: "/settings", label: "Settings", key: ",", action: "settings" },
] as const;

/** The views with a ⌘-number, in order: ⌘1 to ⌘9. */
export const NUMBERED_VIEWS = NAV.filter((n) => /^[1-9]$/.test(n.key));

export const PRIMARY_ACTIONS = ["home", "library", "commonplace", "stats"] as const;
export const SIDEBAR_BOTTOM = ["review", "settings", "hotkeys"] as const;

/** The Hotkeys item: `?` opens it from anywhere but a text field. */
export const HOTKEYS = { label: "Hotkeys", key: "?" } as const;
