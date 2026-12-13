import type React from "react";
import { createHashHistory, createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { Shell } from "./components/Shell";
import { BacklogPage } from "./routes/Backlog";
import { BarPage, IN_BAR } from "./routes/Bar";
import { BrowsePage } from "./routes/Browse";
import { CataloguePage } from "./routes/Catalogue";
import { CommonplacePage } from "./routes/Commonplace";
import { DiaryPage } from "./routes/Diary";
import { HomePage } from "./routes/Home";
import { ImportPage } from "./routes/Import";
import { ReviewPage } from "./routes/Review";
import { RoughlyWhenPage } from "./routes/RoughlyWhen";
import { LibraryPage } from "./routes/Library";
import { PickPage } from "./routes/Pick";
import { SettingsPage } from "./routes/Settings";
import { StatsPage } from "./routes/Stats";
import { TiersPage } from "./routes/Tiers";
import { WorkPage } from "./routes/Work";
import { api, onNavigate } from "./rpc";
import { queryClient } from "./queryClient";
import { markNavigation } from "./lib/motion";

// The system-wide command bar's window (routes/Bar.tsx) shows the palette alone: no sidebar, no toolbar.
const rootRoute = createRootRoute({ component: IN_BAR ? Outlet : Shell });

const route = <P extends string>(path: P, component: () => React.ReactNode) => createRoute({ getParentRoute: () => rootRoute, path, component });

const routeTree = rootRoute.addChildren([
	route("/", HomePage),
	route("/library", LibraryPage),
	route("/backlog", BacklogPage),
	route("/tiers", TiersPage),
	route("/commonplace", CommonplacePage),
	route("/browse", BrowsePage),
	route("/pick", PickPage),
	route("/stats", StatsPage),
	route("/review", ReviewPage),
	route("/import", ImportPage),
	route("/settings", SettingsPage),
	// The full diary, reached from Home's "Lately" (not a sidebar view, so no ⌘ number).
	route("/diary", DiaryPage),
	// "Roughly when?": rough finish dates for undated entries, reached from Stats and from Import after
	// a commit (not a sidebar view, so no ⌘ number).
	route("/roughly-when", RoughlyWhenPage),
	// The system-wide command bar's own window (src/bun/globalBar.ts). Never shown in the main window.
	route("/bar", BarPage),
	// Detail pages load their data before they render, so the view transition captures the finished
	// page and the cover can morph into place (not a "Loading…" frame).
	createRoute({
		getParentRoute: () => rootRoute,
		path: "/work/$workId",
		component: WorkPage,
		loader: ({ params }) =>
			queryClient.ensureQueryData({ queryKey: ["work", params.workId], queryFn: () => api.getWork({ workId: params.workId }) }),
	}),
	// A Browse or palette hit that isn't (necessarily) in your library yet.
	createRoute({
		getParentRoute: () => rootRoute,
		path: "/c/$source/$kind/$sourceId",
		component: CataloguePage,
		// Wait only briefly for the source (it's often cached): the page draws at once from what the hit
		// already knows (cover, title, kind, year) and fills in the rest when it arrives, so a slow source
		// never holds the click.
		loader: ({ params }) =>
			Promise.race([
				queryClient
					.ensureQueryData({
						queryKey: ["preview", params.source, params.kind, params.sourceId],
						queryFn: () => api.previewHit({ source: params.source as never, kind: params.kind as never, sourceId: params.sourceId }),
						staleTime: 5 * 60_000,
					})
					.catch(() => undefined),
				new Promise((resolve) => setTimeout(resolve, 200)),
			]),
	}),
]);

// Hash history: the app is served from views://mainview/index.html, so routes live after the #.
// Every navigation runs in a view transition: the page fades and rises, covers morph (theme.css).
export const router = createRouter({ routeTree, history: createHashHistory(), defaultViewTransition: true });

// While a page change is in flight, reflows apply at once rather than cut its transition off (lib/motion.ts).
router.subscribe("onBeforeNavigate", markNavigation);
router.subscribe("onResolved", markNavigation);

// A page the command bar opened ("show me") shows here, in the main window.
if (!IN_BAR) onNavigate((to) => router.history.push(to));

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}

export { NAV } from "./nav";
