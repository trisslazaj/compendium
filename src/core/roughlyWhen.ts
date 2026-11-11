import { z } from "zod";
import { yearOf } from "../shared/dates";
import type { EntryCard } from "../shared/rpc";
import type { Db } from "./db/database";
import { EntryError, getEntryRow, updateEntry, type Ctx } from "./entries";
import { cardContext, CARD_SELECT, toCard, type CardRow } from "./library";
import { getWorkRow } from "./works";

// "Roughly when?": a pass over completed entries that have no finish date (most of an imported
// list), giving each a year, or a year and a month. Stats can then place them ("Sometime in 2019").
// A date set here goes through updateEntry like any other edit, so the history records it as a
// "dates" event; the diary has no words for those, so a long pass never floods Home or the Diary.

/**
 * Completed entries with no finish date, newest release first (unknown years last), then by title.
 * Neighbours that came out around the same time tend to have been finished around the same time.
 * The same rule as Stats' "undated" count, so the two always agree.
 */
export function listRoughlyWhen(db: Db): EntryCard[] {
	const ctx = cardContext(db);
	const rows = db
		.query(`${CARD_SELECT} WHERE e.status = 'completed' AND e.finished_on IS NULL ORDER BY w.year DESC NULLS LAST, w.title COLLATE NOCASE, e.id`)
		.all() as CardRow[];
	return rows.map((r) => toCard(r, ctx));
}

const SetZ = z.object({ entryId: z.string(), finishedOn: z.string().nullable() });

/**
 * Sets (or clears, with null) an entry's finish date from the "Roughly when?" screen. Same checks as
 * any date (a real day, month or year, not in the future), plus one: not before the work came out.
 */
export function setRoughDate(ctx: Ctx, raw: { entryId: string; finishedOn: string | null }): string | null {
	const { entryId, finishedOn } = SetZ.parse(raw);
	const entry = getEntryRow(ctx.db, entryId);
	if (!entry) throw new EntryError("That entry no longer exists.");
	const released = getWorkRow(ctx.db, entry.work_id)?.year ?? null;
	if (finishedOn && released && yearOf(finishedOn) < released) throw new EntryError(`It came out in ${released}, so it was finished then or later.`);
	return updateEntry(ctx, entryId, { finishedOn }).entry.finishedOn;
}
