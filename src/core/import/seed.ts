import type { Db } from "../db/database";
import { transaction } from "../db/database";
import type { Clock } from "../db/time";
import { insertEntry } from "../entries";
import { getSetting } from "../settings";
import { insertManualWork } from "../works";
import { mergeItems, parseCompendium } from "./compendium";

// DEV ONLY: fills a database straight from a COMPENDIUM note, as hand-made works with no covers or
// metadata. The real import (M3) matches every line against the sources and lets you review it.

export function seedFromCompendium(db: Db, text: string, clock?: Clock) {
	const parsed = parseCompendium(text, {
		aliases: getSetting(db, "aliases"),
		groupHeaders: getSetting(db, "medium_groups"),
	});
	const items = mergeItems(parsed.items);
	const ctx = { db, clock, origin: "import" as const };
	transaction(db, () => {
		for (const item of items) {
			const workId = insertManualWork(db, { title: item.title, kind: item.kind }, clock);
			insertEntry(ctx, workId, {
				status: item.status,
				progress: item.progress,
				rating: item.rating,
				provisional: item.provisional,
				loved: item.loved,
				why: item.why,
				note: item.note,
				owned: item.owned,
				timesCompleted: item.timesCompleted ?? undefined,
				entryOrigin: "compendium",
			});
		}
	});
	return { items: items.length, lines: parsed.items.length, skipped: parsed.skipped, warnings: items.filter((i) => i.warnings.length).length };
}
