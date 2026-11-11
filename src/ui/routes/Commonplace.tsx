import { PageChrome } from "../components/Shell";

// The Commonplace: anything worth keeping (a quote, a thought, a pasted image, a link), attached to
// any number of works. A placeholder for now: the screen is built on top of the core in
// src/core/clips.ts (api.listClips, createClip…; React Query keys in lib/clips.ts).

export function CommonplacePage() {
	return <PageChrome title="Commonplace" />;
}
