// STUB: replaced by the real Open Library adapter. See ./types.ts for the contract.
import type { SourceAdapter, SourceContext } from "./types";

export function createOpenlibrary(_ctx: SourceContext): SourceAdapter {
	return {
		id: "openlibrary",
		name: "Open Library",
		kinds: ["book","comic"],
		keys: [],
		hosts: [],
		limits: { perSecond: 1, burst: 1 },
		async search() {
			return [];
		},
		async details() {
			throw new Error("Open Library adapter not implemented yet");
		},
	};
}
