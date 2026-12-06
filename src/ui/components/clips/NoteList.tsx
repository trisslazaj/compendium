import type { ReactNode } from "react";
import { relDay } from "../../lib/format";
import { EASE, reducedMotion } from "../../lib/motion";
import { groupRuns } from "./layout";

// The Commonplace's list: every note in one reading column, newest first, like a page of a
// commonplace book. Notes written around the same time share a section, and its date ("Today",
// "3 days ago", "Last week", "Nov 12") sits once in the margin, staying in view while that section
// scrolls by. Nothing is measured or placed by hand: it's ordinary flow.
//
// Each note's cell carries its id (data-cell), which is how the rest of the page finds a note in
// the list: to scroll to it, to ring it, to tie a thread to it (useLinking.tsx).

export function NoteList<T extends { id: string; createdAt: string }>({
	items,
	render,
	raised,
	entering,
}: {
	items: T[];
	render: (item: T) => ReactNode;
	/** A note drawn over the ones after it (the one being edited, so its @ picker isn't covered). */
	raised?: string | null;
	/** The note just added: it rises into place. */
	entering?: string | null;
}) {
	return (
		<div className="note-list">
			{groupRuns(items, (it) => relDay(it.createdAt)).map((day) => (
				<section key={day.key} className="note-day" aria-label={day.label}>
					<h2 className="note-date">{day.label}</h2>
					<div className="note-rows">
						{day.items.map((it) => (
							<div key={it.id} data-cell={it.id} className={`note-cell${raised === it.id ? " raised" : ""}`}>
								<div className={entering === it.id ? "wall-enter" : undefined}>{render(it)}</div>
							</div>
						))}
					</div>
				</section>
			))}
		</div>
	);
}

/**
 * A deleted note folds away (height and opacity, 180 ms) so the notes under it close up instead of
 * jumping; the last note of a day takes its day, date and all, with it. The fold holds until the
 * list refreshes without it (useClipActions' remove waits for it). Null when there's nothing to fold.
 */
export function collapseNote(id: string): Animation | null {
	const cell = document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`);
	if (!cell || reducedMotion() || typeof cell.animate !== "function") return null;
	const day = cell.closest<HTMLElement>(".note-day");
	const el = day && day.querySelectorAll("[data-cell]").length === 1 ? day : cell;
	const { height, marginBottom } = getComputedStyle(el);
	el.style.overflow = "hidden";
	const fold = el.animate(
		[
			{ height, marginBottom, opacity: 1 },
			{ height: "0px", marginBottom: "0px", opacity: 0 },
		],
		{ duration: 180, easing: EASE, fill: "forwards" },
	);
	fold.addEventListener("cancel", () => (el.style.overflow = ""));
	return fold;
}
