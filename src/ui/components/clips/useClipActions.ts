import { useCallback, useMemo } from "react";
import type { ClipImageInput, ClipView } from "../../../shared/rpc";
import { api } from "../../rpc";
import { useUiActions } from "../../state";
import { useRefreshClips } from "../../lib/clips";

// What every view that shows notes does with them (the list, the map, the work page): save, change,
// delete with Undo in the notice, relate two notes or take that away, and open a link from a note's words. Each refreshes every view
// that shows notes (lib/clips.ts). Refusals ("That picture is over 15 MB.") show as an error notice.

/** What a composer hands over to be saved. */
export interface ClipDraft {
	body: string;
	workIds: string[];
	/** A new picture; undefined keeps the old one. */
	image?: ClipImageInput;
	removeImage?: boolean;
	/** The notes it's related to (ClipView.id of each); undefined where the composer has no such field. */
	relatedIds?: string[];
}

export function useClipActions() {
	const refresh = useRefreshClips();
	const { notify, toast } = useUiActions();

	const create = useCallback(
		async (d: ClipDraft): Promise<ClipView | null> => {
			const r = await api.createClip({ body: d.body, workIds: d.workIds, image: d.image ?? null, ...(d.relatedIds ? { relatedIds: d.relatedIds } : {}) });
			if (!r.ok) {
				toast(r.error, "error");
				return null;
			}
			refresh();
			return r.clip;
		},
		[refresh, toast],
	);

	const update = useCallback(
		async (id: string, d: ClipDraft): Promise<boolean> => {
			const r = await api.updateClip({
	id,
	body: d.body,
	workIds: d.workIds,
	...(d.image ? { image: d.image } : {}),
	...(d.removeImage ? { removeImage: true } : {}),
	...(d.relatedIds ? { relatedIds: d.relatedIds } : {}),
});
			if (!r.ok) {
				toast(r.error, "error");
				return false;
			}
			refresh();
			return true;
		},
		[refresh, toast],
	);

	/**
	 * Deletes at once, no confirm: the notice offers Undo (the last delete only). `exit` is the note
	 * folding away (NoteList's collapseNote): the delete runs alongside it, and the views refresh once
	 * both are done, so the note isn't pulled out mid-fold. A refused delete unfolds it.
	 */
	const remove = useCallback(
		async (clip: ClipView, exit?: Animation | null) => {
			const [r] = await Promise.all([api.deleteClip({ id: clip.id }), exit?.finished.catch(() => {})]);
			if (!r.ok) {
				exit?.cancel();
				return toast(r.error, "error");
			}
			refresh();
			notify("Note deleted.", {
				action: {
					label: "Undo",
					run: async () => {
						const back = await api.undoDeleteClip({ token: r.undo });
						if (!back.ok) toast(back.error, "error");
						refresh();
					},
				},
			});
		},
		[refresh, notify, toast],
	);

	/** Opens a link from a note in the default browser; the core checks it's really in the note. */
	const openLink = useCallback(
		async (clipId: string, url: string) => {
			const r = await api.openClipLink({ id: clipId, url });
			if (!r.ok) toast(r.error, "error");
		},
		[toast],
	);

	/** Relates two notes (ClipView.id of each). True once it's done. */
	const relate = useCallback(
		async (a: string, b: string): Promise<boolean> => {
			const r = await api.relateClips({ a, b });
			if (!r.ok) {
				toast(r.error, "error");
				return false;
			}
			refresh();
			return true;
		},
		[refresh, toast],
	);

	/** Takes a relation away at once; the notice offers Undo (a thread on the map is cut with one click). */
	const unrelate = useCallback(
		async (a: string, b: string) => {
			const r = await api.unrelateClips({ a, b });
			if (!r.ok) return toast(r.error, "error");
			refresh();
			notify("No longer related.", {
				action: {
					label: "Undo",
					run: async () => {
						const back = await api.relateClips({ a, b });
						if (!back.ok) toast(back.error, "error");
						refresh();
					},
				},
			});
		},
		[refresh, notify, toast],
	);

	return useMemo(() => ({ create, update, remove, relate, unrelate, openLink }), [create, update, remove, relate, unrelate, openLink]);
}
