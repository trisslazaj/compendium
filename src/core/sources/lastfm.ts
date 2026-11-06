// STUB: replaced by the real Last.fm adapter. See ./types.ts for the contract.
import type { SourceAdapter, SourceContext } from "./types";

export function createLastfm(_ctx: SourceContext): SourceAdapter {
	return {
		id: "lastfm",
		name: "Last.fm",
		kinds: ["album"],
		keys: ["lastfm_api_key"],
		hosts: [],
		limits: { perSecond: 1, burst: 1 },
		async search() {
			return [];
		},
		async details() {
			throw new Error("Last.fm adapter not implemented yet");
		},
	};
}
