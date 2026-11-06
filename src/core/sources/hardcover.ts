// STUB: replaced by the real Hardcover adapter. See ./types.ts for the contract.
import type { SourceAdapter, SourceContext } from "./types";

export function createHardcover(_ctx: SourceContext): SourceAdapter {
	return {
		id: "hardcover",
		name: "Hardcover",
		kinds: ["book","comic","web_novel","light_novel"],
		keys: ["hardcover_token"],
		hosts: [],
		limits: { perSecond: 1, burst: 1 },
		async search() {
			return [];
		},
		async details() {
			throw new Error("Hardcover adapter not implemented yet");
		},
	};
}
