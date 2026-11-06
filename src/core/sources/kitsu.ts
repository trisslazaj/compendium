// STUB: replaced by the real Kitsu adapter. See ./types.ts for the contract.
import type { SourceAdapter, SourceContext } from "./types";

export function createKitsu(_ctx: SourceContext): SourceAdapter {
	return {
		id: "kitsu",
		name: "Kitsu",
		kinds: ["anime","manga","manhwa","manhua","light_novel"],
		keys: [],
		hosts: [],
		limits: { perSecond: 1, burst: 1 },
		async search() {
			return [];
		},
		async details() {
			throw new Error("Kitsu adapter not implemented yet");
		},
	};
}
