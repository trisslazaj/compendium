import type { ReactNode } from "react";
import { relDay } from "../../lib/format";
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
