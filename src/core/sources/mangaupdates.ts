// STUB: replaced by the real MangaUpdates adapter. See ./types.ts for the contract.
import type { SourceAdapter, SourceContext } from "./types";

export function createMangaupdates(_ctx: SourceContext): SourceAdapter {
	return {
		id: "mangaupdates",
		name: "MangaUpdates",
		kinds: ["web_novel","manga","manhwa","manhua","light_novel"],
		keys: [],
		hosts: [],
		limits: { perSecond: 1, burst: 1 },
		async search() {
			return [];
		},
		async details() {
			throw new Error("MangaUpdates adapter not implemented yet");
		},
	};
}
