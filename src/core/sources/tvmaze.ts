// STUB: replaced by the real TVmaze adapter. See ./types.ts for the contract.
import type { SourceAdapter, SourceContext } from "./types";

export function createTvmaze(_ctx: SourceContext): SourceAdapter {
	return {
		id: "tvmaze",
		name: "TVmaze",
		kinds: ["show"],
		keys: [],
		hosts: [],
		limits: { perSecond: 1, burst: 1 },
		async search() {
			return [];
		},
		async details() {
			throw new Error("TVmaze adapter not implemented yet");
		},
	};
}
