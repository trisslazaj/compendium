// STUB: replaced by the real TMDB adapter. See ./types.ts for the contract.
import type { SourceAdapter, SourceContext } from "./types";

export function createTmdb(_ctx: SourceContext): SourceAdapter {
	return {
		id: "tmdb",
		name: "TMDB",
		kinds: ["movie","show"],
		keys: ["tmdb_token"],
		hosts: [],
		limits: { perSecond: 1, burst: 1 },
		async search() {
			return [];
		},
		async details() {
			throw new Error("TMDB adapter not implemented yet");
		},
	};
}
