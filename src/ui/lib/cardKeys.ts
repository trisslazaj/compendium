import type { EntryCard, Status } from "../../shared/rpc";
import { STATUS_LABEL } from "./format";
import { moveCardFocus, useKeys } from "./keys";
import { useEntryActions } from "./mutations";
import { useUi } from "../state";

/**
 * Grid keys on the focused card: arrows or h j k l move; = or + is +1 and . is +½;
 * Shift+L toggles ♥; p toggles provisional; b / s / c set backlog / in progress / completed.
 */
export function useCardKeys(cards: EntryCard[]) {
	const { toast } = useUi();
	const actions = useEntryActions({
		onConfirmRating: () => toast("Finished. Open it to keep or change the rating."),
		onReachedEnd: () => toast("That's the last known one. Press c to mark it completed."),
	});

	useKeys((e) => {
		const move = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", h: "left", l: "right", k: "up", j: "down" } as const;
		const dir = move[e.key as keyof typeof move];
		if (dir && !e.shiftKey) {
			e.preventDefault();
			return moveCardFocus(dir);
		}
		const id = (document.activeElement as HTMLElement | null)?.dataset.entryId;
		const card = id ? cards.find((c) => c.entryId === id) : undefined;
		if (!card) return;
		const status = (s: Status) => {
			actions.update(card.entryId, { status: s });
			toast(`${card.title}: ${STATUS_LABEL[s]}`);
		};
		switch (e.key) {
			case "=":
			case "+":
				actions.bump(card.entryId, 1);
				break;
			case ".":
				actions.bump(card.entryId, 0.5);
				break;
			case "L":
				actions.update(card.entryId, { loved: !card.loved });
				break;
			case "p":
				if (card.rating === null) return toast("Rate it first; provisional only applies to a rating.");
				actions.update(card.entryId, { provisional: !card.provisional });
				break;
			case "b":
				status("backlog");
				break;
			case "s":
				status("in_progress");
				break;
			case "c":
				status("completed");
				break;
			default:
				return;
		}
		e.preventDefault();
	});
}
