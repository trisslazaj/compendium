import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { EntryPatch, EntryView } from "../../shared/rpc";
import { api } from "../rpc";
import { useUi } from "../state";

/** Everything that shows entries: refresh it after any change. */
export function useRefreshLibrary() {
	const qc = useQueryClient();
	return () => {
		qc.invalidateQueries({ queryKey: ["library"] });
		qc.invalidateQueries({ queryKey: ["tiers"] });
		qc.invalidateQueries({ queryKey: ["work"] });
	};
}

export interface EntryCallbacks {
	onConfirmRating?: (entry: EntryView) => void;
	onReachedEnd?: (entry: EntryView) => void;
}

/** Update, +1/+0.5 and reread, with errors shown as toasts and every view refreshed afterwards. */
export function useEntryActions(cb: EntryCallbacks = {}) {
	const refresh = useRefreshLibrary();
	const { toast } = useUi();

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
		mutationFn: (v: { entryId: string; delta: 1 | 0.5 }) => api.bumpProgress(v),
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
		bump: (entryId: string, delta: 1 | 0.5) => bump.mutate({ entryId, delta }),
		reread: (entryId: string) => reread.mutate(entryId),
		pending: update.isPending || bump.isPending || reread.isPending,
	};
}
