import { useCallback, useMemo, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { EntryCard, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { requestWorkFocus, useUiActions } from "../state";
import { STATUS_LABEL } from "./format";
import { useEntryActions } from "./mutations";

const STATUS_KEYS: Record<string, Status> = { b: "backlog", s: "in_progress", c: "completed" };

/**
 * Keys on the selected card, for useGridSelection's onKey:
 * = or + is +1 and . is +½, − is −1; Shift+L toggles ♥; p toggles provisional;
 * b / s / c set Backlog / In Progress / Completed; r and e open the work page on the rating or note.
 * Also returns bump(), for the round + on in-progress covers, and setStatus(), the c key's path for
 * a button (Home's banner: "Mark Finished"), follow-ups included.
 */
export function useEntryKeys() {
	const { notify } = useUiActions();
	const navigate = useNavigate();
	const last = useRef<EntryCard | null>(null);
	const actions = useEntryActions({
		onConfirmRating: (entry) => {
			const card = last.current;
			notify(card ? `Finished ${card.title}. Keep the rating?` : "Finished. Keep the rating?", {
				action: { label: "Change Rating", run: () => openOn(entry.workId, "rating") },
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

	const openOn = useCallback(
		(workId: string, field: "rating" | "note") => {
			requestWorkFocus(field);
			void navigate({ to: "/work/$workId", params: { workId } });
		},
		[navigate],
	);

	const bump = useCallback((card: EntryCard, delta: 1 | 0.5 = 1) => {
		last.current = card;
		live.current.bump(card.entryId, delta);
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

	const stepBack = useCallback(
		async (card: EntryCard) => {
			const got = await api.getWork({ workId: card.workId });
			const p = got?.entry?.progress;
			if (!p || p.value === null || p.value <= 0) return notify("Nothing to step back from");
			if (p.value <= 1 && p.season && p.season > 1) return notify("That's the first episode of the season");
			const value = Math.max(0, Math.round((p.value - 1) * 2) / 2);
			live.current.update(card.entryId, { progress: value === 0 ? null : { value } });
		},
		[notify],
	);

	const onKey = useCallback(
		(e: KeyboardEvent, card: EntryCard): boolean => {
			last.current = card;
			const a = live.current;
			const k = e.key;
			if (k === "=" || k === "+" || e.code === "Equal") {
				bump(card, 1);
				return true;
			}
			if (k === ".") {
				bump(card, 0.5);
				return true;
			}
			if (k === "-" || k === "−") {
				void stepBack(card);
				return true;
			}
			if (k === "L") {
				a.update(card.entryId, { loved: !card.loved });
				notify(card.loved ? `Removed ♥ from ${card.title}` : `Loved ${card.title}`);
				return true;
			}
			if (k === "p") {
				if (card.rating === null) notify("Rate it first. Provisional only applies to a rating.");
				else {
					a.update(card.entryId, { provisional: !card.provisional });
					notify(card.provisional ? "Rating made final" : "Rating marked provisional");
				}
				return true;
			}
			const status = STATUS_KEYS[k];
			if (status) {
				setStatus(card, status);
				return true;
			}
			if (k === "r" || k === "e") {
				openOn(card.workId, k === "r" ? "rating" : "note");
				return true;
			}
			return false;
		},
		[bump, setStatus, stepBack, notify, openOn],
	);

	return useMemo(() => ({ onKey, bump, setStatus }), [onKey, bump, setStatus]);
}
