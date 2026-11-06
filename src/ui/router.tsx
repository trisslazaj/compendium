import { createHashHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { Shell } from "./components/Shell";
import { LibraryPage } from "./routes/Library";
import { Placeholder } from "./routes/Placeholder";
import { SettingsPage } from "./routes/Settings";
import { TiersPage } from "./routes/Tiers";
import { WorkPage } from "./routes/Work";

const rootRoute = createRootRoute({ component: Shell });

const placeholder = (path: string, title: string, milestone: string, blurb: string) =>
	createRoute({
		getParentRoute: () => rootRoute,
		path,
		component: () => <Placeholder title={title} milestone={milestone} blurb={blurb} />,
	});

const routeTree = rootRoute.addChildren([
	createRoute({ getParentRoute: () => rootRoute, path: "/", component: LibraryPage }),
	createRoute({ getParentRoute: () => rootRoute, path: "/tiers", component: TiersPage }),
	createRoute({ getParentRoute: () => rootRoute, path: "/work/$workId", component: WorkPage }),
	placeholder("/browse", "Browse", "M6", "Titles you haven't touched yet."),
	placeholder("/stats", "Stats", "M5", "What the text note could never tell you."),
	placeholder("/import", "Import", "M3", "Bring in the COMPENDIUM note, Letterboxd and Backloggd."),
	createRoute({ getParentRoute: () => rootRoute, path: "/settings", component: SettingsPage }),
]);

// Hash history: the app is served from views://mainview/index.html, so routes live after the #.
export const router = createRouter({ routeTree, history: createHashHistory() });

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}

export const NAV = [
	{ to: "/", label: "Library", key: "1", action: "library" },
	{ to: "/tiers", label: "Tiers", key: "2", action: "tiers" },
	{ to: "/browse", label: "Browse", key: "3", action: "browse" },
	{ to: "/stats", label: "Stats", key: "4", action: "stats" },
	{ to: "/import", label: "Import", key: "5", action: "import" },
	{ to: "/settings", label: "Settings", key: "6", action: "settings" },
] as const;
