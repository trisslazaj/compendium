import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { EntryPatch, EntryView } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";

/**
 * Query keys of every view that shows entries. "palette" covers the ⌘K library results; "clips" the
 * Commonplace, which shows each entry's note and "what it changed" (lib/clips.ts); "pick" the Pick
 * page, which draws again once what it could choose from has changed.
 */
export const ENTRY_QUERY_KEYS = ["library", "tiers", "work", "home", "stats", "palette", "clips", "pick"] as const;

/** Everything that shows entries: refresh it after any change. */
export function useRefreshLibrary() {
	const qc = useQueryClient();
	return () => {
		for (const key of ENTRY_QUERY_KEYS) qc.invalidateQueries({ queryKey: [key] });
	};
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
