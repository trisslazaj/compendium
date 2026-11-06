// STUB: replaced by the real MusicBrainz adapter. See ./types.ts for the contract.
import type { SourceAdapter, SourceContext } from "./types";

export function createMusicbrainz(_ctx: SourceContext): SourceAdapter {
	return {
		id: "musicbrainz",
		name: "MusicBrainz",
		kinds: ["album"],
		keys: [],
		hosts: [],
		limits: { perSecond: 1, burst: 1 },
		async search() {
			return [];
		},
		async details() {
			throw new Error("MusicBrainz adapter not implemented yet");
		},
	};
}
