import { useCallback, useMemo, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { EntryCard, Status } from "../../shared/rpc";
import { requestRatingFocus, useUiActions } from "../state";
import { STATUS_LABEL } from "./format";
import { useEntryActions } from "./mutations";

/**
 * + on the selected card (= is the same key), for useGridSelection's onKey: the next chapter or
 * episode. Also returns bump(), for the round + on in-progress covers, setStatus(), for a button
 * (Home's banner: "Mark Finished"), and start(), for Home's Up Next. They bring their follow-ups: keep
 * or change the rating after a finish, Mark Completed at the last unit, Undo for a start.
 */
export function useEntryKeys() {
	const { notify } = useUiActions();
	const navigate = useNavigate();
	const last = useRef<EntryCard | null>(null);
	const actions = useEntryActions({
		onConfirmRating: (entry) => {
			const card = last.current;
			notify(card ? `Finished ${card.title}. Keep the rating?` : "Finished. Keep the rating?", {
				action: {
					label: "Change Rating",
					run: () => {
						requestRatingFocus();
						void navigate({ to: "/work/$workId", params: { workId: entry.workId } });
					},
				},
			});
		},
		onReachedEnd: (entry) => {
			const card = last.current;
			notify(card ? `That was the last one of ${card.title}.` : "That was the last one.", {
				action: { label: "Mark Completed", run: () => actions.update(entry.id, { status: "completed" }) },
			});
		},
	});
	const live = useRef(actions);
	live.current = actions;

	const bump = useCallback((card: EntryCard) => {
		last.current = card;
		live.current.bump(card.entryId);
	}, []);

	const setStatus = useCallback(
		(card: EntryCard, status: Status) => {
			last.current = card;
			if (card.status === status) return notify(`Already in ${STATUS_LABEL[status]}`);
			live.current.update(card.entryId, { status });
			notify(`${card.title} → ${STATUS_LABEL[status]}`);
		},
		[notify],
	);

	/** Backlog → In Progress. It's one click on a small button, so it can be taken back. */
	const start = useCallback(
		(card: EntryCard) => {
			last.current = card;
			live.current.update(card.entryId, { status: "in_progress" });
			notify(`Started ${card.title}`, {
				action: { label: "Undo", run: () => live.current.update(card.entryId, { status: card.status, startedOn: null }) },
			});
		},
		[notify],
	);

	const onKey = useCallback(
		(e: KeyboardEvent, card: EntryCard): boolean => {
			if (e.key !== "=" && e.key !== "+" && e.code !== "Equal") return false;
			bump(card);
			return true;
		},
		[bump],
	);

	return useMemo(() => ({ onKey, bump, setStatus, start }), [onKey, bump, setStatus, start]);
}
