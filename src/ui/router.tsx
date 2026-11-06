import type React from "react";
import { createHashHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { Shell } from "./components/Shell";
import { BrowsePage } from "./routes/Browse";
import { CataloguePage } from "./routes/Catalogue";
import { HomePage } from "./routes/Home";
import { ImportPage } from "./routes/Import";
import { LibraryPage } from "./routes/Library";
import { SettingsPage } from "./routes/Settings";
import { StatsPage } from "./routes/Stats";
import { TiersPage } from "./routes/Tiers";
import { WorkPage } from "./routes/Work";

const rootRoute = createRootRoute({ component: Shell });

const route = <P extends string>(path: P, component: () => React.ReactNode) => createRoute({ getParentRoute: () => rootRoute, path, component });

const routeTree = rootRoute.addChildren([
	route("/", HomePage),
	route("/library", LibraryPage),
	route("/tiers", TiersPage),
	route("/browse", BrowsePage),
	route("/stats", StatsPage),
	route("/import", ImportPage),
	route("/settings", SettingsPage),
	route("/work/$workId", WorkPage),
	// A Browse or palette hit that isn't (necessarily) in your library yet.
	route("/c/$source/$kind/$sourceId", CataloguePage),
]);

// Hash history: the app is served from views://mainview/index.html, so routes live after the #.
export const router = createRouter({ routeTree, history: createHashHistory() });

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}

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
