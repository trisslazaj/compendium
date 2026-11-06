// STUB: replaced by the real IGDB adapter. See ./types.ts for the contract.
import type { SourceAdapter, SourceContext } from "./types";

export function createIgdb(_ctx: SourceContext): SourceAdapter {
	return {
		id: "igdb",
		name: "IGDB",
		kinds: ["game"],
		keys: ["igdb_client_id","igdb_client_secret"],
		hosts: [],
		limits: { perSecond: 1, burst: 1 },
		async search() {
			return [];
		},
		async details() {
			throw new Error("IGDB adapter not implemented yet");
		},
	};
}
