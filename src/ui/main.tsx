import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import "./theme.css";
import { router } from "./router";
import { UiProvider } from "./state";

const queryClient = new QueryClient({
	defaultOptions: {
		// Everything here is local, so data is never "stale" from someone else's change.
		queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false },
	},
});

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<UiProvider>
				<RouterProvider router={router} />
			</UiProvider>
		</QueryClientProvider>
	</StrictMode>,
);
