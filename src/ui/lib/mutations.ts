import { useMutation, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import type { CatalogHit, EntryPatch, EntryView, HitRef, WorkView } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";

/**
 * Query keys of every view that shows entries. "palette" covers the ⌘K library results; "clips" the
 * Commonplace, which shows each entry's note and "what it changed" (lib/clips.ts); "pick" the Pick
 * page, which draws again once what it could choose from has changed.
 */
export const ENTRY_QUERY_KEYS = ["library", "board", "tiers", "work", "home", "stats", "palette", "clips", "pick"] as const;

/**
 * Views of what a source offers, each hit marked when it's in your library: Browse, a catalogue page
 * and Pick's Something New. Refetching them costs a request to the source (and can reshuffle a
 * Browse grid), so a change only marks them stale: they refetch when next shown. An add made here
 * patches them at once (markInLibrary).
 */
export const SOURCE_QUERY_KEYS = ["browse", "preview", "pickNew"] as const;

/** Everything that shows entries: refresh it after any change. */
export function useRefreshLibrary() {
	const qc = useQueryClient();
	return () => {
		for (const key of ENTRY_QUERY_KEYS) qc.invalidateQueries({ queryKey: [key] });
		for (const key of SOURCE_QUERY_KEYS) qc.invalidateQueries({ queryKey: [key], refetchType: "none" });
	};
}

type HitPage = { hits: CatalogHit[]; cursor: string | null; error: string | null };
type Preview = { work: WorkView; inLibrary: { workId: string } | null } | { error: string };

/** A hit was just added: every cached Browse page, Something New draw and catalogue page that shows it says so now, without a refetch. */
export function markInLibrary(qc: QueryClient, hit: HitRef, mark: { workId: string; entryId: string }) {
	const same = (h: CatalogHit) => h.source === hit.source && h.sourceId === hit.sourceId;
	for (const key of ["browse", "pickNew"])
		qc.setQueriesData<InfiniteData<HitPage>>({ queryKey: [key] }, (data) =>
			data?.pages
				? { ...data, pages: data.pages.map((p) => (p.hits.some(same) ? { ...p, hits: p.hits.map((h) => (same(h) ? { ...h, inLibrary: mark } : h)) } : p)) }
				: data,
		);
	qc.setQueryData<Preview>(["preview", hit.source, hit.kind, hit.sourceId], (d) => (d && "work" in d ? { ...d, inLibrary: { workId: mark.workId } } : d));
}

export interface EntryCallbacks {
	onConfirmRating?: (entry: EntryView) => void;
	onReachedEnd?: (entry: EntryView) => void;
}

/** Update, +1 and reread, with errors shown as toasts and every view refreshed afterwards. */
export function useEntryActions(cb: EntryCallbacks = {}) {
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();

	const update = useMutation({
		mutationFn: (v: { entryId: string; patch: EntryPatch }) => api.updateEntry(v),
		onSuccess: (r) => {
			if (!r.ok) return toast(r.error, "error");
			if (r.confirmRating) cb.onConfirmRating?.(r.entry);
			refresh();
		},
		onError: (e) => toast(String(e), "error"),
	});

	const bump = useMutation({
		mutationFn: (entryId: string) => api.bumpProgress({ entryId, delta: 1 }),
		onSuccess: (r) => {
			if (!r.ok) return toast(r.error, "error");
			if (r.reachedEnd) cb.onReachedEnd?.(r.entry);
			refresh();
		},
		onError: (e) => toast(String(e), "error"),
	});

	const reread = useMutation({
		mutationFn: (entryId: string) => api.startReread({ entryId }),
		onSuccess: (r) => {
			if (!r.ok) return toast(r.error, "error");
			toast("Reread started. Your rating stays as it is.");
			refresh();
		},
		onError: (e) => toast(String(e), "error"),
	});

	return {
		update: (entryId: string, patch: EntryPatch) => update.mutate({ entryId, patch }),
		bump: (entryId: string) => bump.mutate(entryId),
		reread: (entryId: string) => reread.mutate(entryId),
		pending: update.isPending || bump.isPending || reread.isPending,
	};
}
