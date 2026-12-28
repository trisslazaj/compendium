// Which of the covers in Saved stand together as piles (docs/SPEC.md, "Stacks").
import type { EntryCard } from "../../../shared/rpc";

/** A series with several titles waiting in Saved. */
export interface Pile {
	/** Its series. */
	id: string;
	name: string;
	/** All of it that isn't waiting on the board, in order: what you've finished or started too. */
	cards: EntryCard[];
	/** The ones in Saved, in order. */
	waiting: EntryCard[];
}

/** In a series' own order; what has no number goes by year, at the end. */
const byPlace = (a: EntryCard, b: EntryCard) =>
	(a.series?.position ?? Infinity) - (b.series?.position ?? Infinity) || (a.year ?? Infinity) - (b.year ?? Infinity) || a.title.localeCompare(b.title);

/** The piles, by series. One title on its own isn't a pile. */
export function pilesOf(cards: EntryCard[], waiting: EntryCard[]): Map<string, Pile> {
	const piles = new Map<string, Pile>();
	for (const c of waiting) {
		if (!c.series?.stacked) continue;
		const p = piles.get(c.series.id) ?? { id: c.series.id, name: c.series.name, cards: [], waiting: [] };
		p.waiting.push(c);
		piles.set(p.id, p);
	}
	for (const [id, p] of piles) if (p.waiting.length < 2) piles.delete(id);
	const saved = new Set(waiting.map((c) => c.entryId));
	for (const c of cards) if (c.series && (saved.has(c.entryId) || c.status !== "backlog")) piles.get(c.series.id)?.cards.push(c);
	for (const p of piles.values()) for (const list of [p.cards, p.waiting]) list.sort(byPlace);
	return piles;
}
