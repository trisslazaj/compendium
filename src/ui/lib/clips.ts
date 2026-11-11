import { useQueryClient } from "@tanstack/react-query";
import type { ClipImageInput } from "../../shared/rpc";
import { previewSrc } from "../components/Cover";

// The Commonplace's notes (clips in the code; src/core/clips.ts) in the window.
//
// QUERY KEYS. Every query that shows notes is keyed under "clips", so one invalidation of ["clips"]
// refreshes all of them:
//   ["clips", "wall", { workId, query }]   api.listClips, as an infinite query (pageParam → before)
//   ["clips", "work", workId]              api.clipsForWork, the work page's notes
//   ["clips", "day", localDate]            api.clipOfTheDay, e.g. on Home
// A new view that draws notes (the Map's connections, say) keys its queries under "clips" too, or
// adds its own key to CLIP_REFRESH_KEYS.
//
// WHO REFRESHES WHAT.
// - After createClip, updateClip, deleteClip or undoDeleteClip: useRefreshClips().
// - Entry changes refresh "clips" as well (it's in ENTRY_QUERY_KEYS, lib/mutations.ts): the wall
//   shows every entry's note and "what it changed", and a deleted entry takes them with it.
// - A work's title or cover changing shows on its notes: the views that change works already refresh
//   ENTRY_QUERY_KEYS, which includes "clips".
// - Home, if it shows a note of the day, keys it ["clips", "day", date] rather than under "home".

export const CLIP_KEYS = {
	all: ["clips"] as const,
	wall: (filter: { workId: string | null; query: string }) => ["clips", "wall", filter] as const,
	work: (workId: string) => ["clips", "work", workId] as const,
	day: (localDate: string) => ["clips", "day", localDate] as const,
};

/** Query keys refreshed after a note changes. */
export const CLIP_REFRESH_KEYS: readonly string[] = ["clips"];

/** Refreshes every view that shows notes. */
export function useRefreshClips() {
	const qc = useQueryClient();
	return () => {
		for (const key of CLIP_REFRESH_KEYS) void qc.invalidateQueries({ queryKey: [key] });
	};
}

/**
 * A picture for createClip or updateClip, from a pasted, dropped or chosen file: read as a data:
 * URL, which the core accepts as it is (it reads the type from the bytes, never from the URL).
 *   const file = e.clipboardData.files[0];
 *   await api.createClip({ body, workIds, image: await clipImageInput(file) });
 */
export function clipImageInput(file: Blob): Promise<ClipImageInput> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve({ data: String(reader.result) });
		reader.onerror = () => reject(reader.error ?? new Error("Couldn't read that picture."));
		reader.readAsDataURL(file);
	});
}

/** The src for a note's picture: its appdata:// URL in the app, the preview core's http copy in a browser. */
export const clipImageSrc = (image: { url: string }) => previewSrc(image.url);
