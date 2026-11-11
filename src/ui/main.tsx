import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./queryClient";
import { RouterProvider } from "@tanstack/react-router";
import "./theme.css";
import { libraryMetaQuery, setKinds } from "./lib/kinds";
import { router } from "./router";
import { UiProvider } from "./state";
import type { ResultOf } from "../shared/rpc";

// Custom kinds come from the core: keep the kind registry in step with the library meta query
// whenever it (re)loads, and load it once before the first render so every label starts out right.
queryClient.getQueryCache().subscribe((e) => {
	if (e.type !== "updated" || e.query.queryKey[0] !== "libraryMeta") return;
	setKinds((e.query.state.data as ResultOf<"getLibraryMeta"> | undefined)?.kinds);
});

void queryClient.prefetchQuery(libraryMetaQuery).finally(() => {
	createRoot(document.getElementById("root")!).render(
		<StrictMode>
			<QueryClientProvider client={queryClient}>
				<UiProvider>
					<RouterProvider router={router} />
				</UiProvider>
			</QueryClientProvider>
		</StrictMode>,
	);
});
