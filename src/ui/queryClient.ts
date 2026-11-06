import { QueryClient } from "@tanstack/react-query";

// One client for the whole window, shared by main.tsx and the router's loaders.
export const queryClient = new QueryClient({
	defaultOptions: {
		// Everything here is local, so data is never "stale" from someone else's change.
		queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false },
	},
});
