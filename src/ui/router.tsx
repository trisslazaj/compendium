import type React from "react";
import { createHashHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { Shell } from "./components/Shell";
import { BrowsePage } from "./routes/Browse";
import { CataloguePage } from "./routes/Catalogue";
import { DiaryPage } from "./routes/Diary";
import { HomePage } from "./routes/Home";
import { ImportPage } from "./routes/Import";
import { ReviewPage } from "./routes/Review";
import { RoughlyWhenPage } from "./routes/RoughlyWhen";
import { LibraryPage } from "./routes/Library";
import { SettingsPage } from "./routes/Settings";
import { StatsPage } from "./routes/Stats";
import { TiersPage } from "./routes/Tiers";
import { WorkPage } from "./routes/Work";
import { api } from "./rpc";
import { queryClient } from "./queryClient";

const rootRoute = createRootRoute({ component: Shell });

const route = <P extends string>(path: P, component: () => React.ReactNode) => createRoute({ getParentRoute: () => rootRoute, path, component });

const routeTree = rootRoute.addChildren([
	route("/", HomePage),
	route("/library", LibraryPage),
	route("/tiers", TiersPage),
	route("/browse", BrowsePage),
	route("/stats", StatsPage),
	route("/review", ReviewPage),
	route("/import", ImportPage),
	route("/settings", SettingsPage),
	// The full diary, reached from Home's "Lately" (not a sidebar view, so no ⌘ number).
	route("/diary", DiaryPage),
	// "Roughly when?": rough finish dates for undated entries, reached from Stats and from Import after
	// a commit (not a sidebar view, so no ⌘ number).
	route("/roughly-when", RoughlyWhenPage),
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
		// Wait at most 600 ms for the source: long enough for the morph when it's quick (or cached),
		// short enough that a slow source never freezes the click. The page shows its own loading state.
		loader: ({ params }) =>
			Promise.race([
				queryClient
					.ensureQueryData({
						queryKey: ["preview", params.source, params.kind, params.sourceId],
						queryFn: () => api.previewHit({ source: params.source as never, kind: params.kind as never, sourceId: params.sourceId }),
						staleTime: 5 * 60_000,
					})
					.catch(() => undefined),
				new Promise((resolve) => setTimeout(resolve, 600)),
			]),
	}),
]);

// Hash history: the app is served from views://mainview/index.html, so routes live after the #.
// Every navigation runs in a view transition: the page fades and rises, covers morph (theme.css).
export const router = createRouter({ routeTree, history: createHashHistory(), defaultViewTransition: true });

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}

export { NAV } from "./nav";
