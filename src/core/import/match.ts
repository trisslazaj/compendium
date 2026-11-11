import type { CatalogHit, CustomKind, HitRef, Kind, Progress, SourceId, Status } from "../../shared/rpc";
import type { Db } from "../db/database";
import { normalizeTitle } from "./compendium";

// What every importer (COMPENDIUM, Letterboxd, Backloggd) produces, and the rules that match those
// lines against source hits and against the library. See docs/SPEC.md, "Matching and the review queue".

/** One line to import, whatever it came from. Stored as import_items.parsed. */
export interface ImportDraft {
	lineNo: number;
	raw: string;
	/** The title to search for (aliases already expanded). */
	title: string;
	kind: Kind;
	/** Kinds a match may have: the line's own kind when a token decided it, else the section's hint. */
	kinds: Kind[];
	year: number | null;
	status: Status;
	rating: number | null;
	/** null: the usual rule (provisional while unfinished). */
	provisional: boolean | null;
	loved: boolean;
	progress: Progress | null;
	note: string | null;
	why: string | null;
	owned: boolean;
	timesCompleted: number | null;
	startedOn: string | null;
	finishedOn: string | null;
	/** From an exported COMPENDIUM line's hidden comment: your order inside the tier. */
	tierRank?: number | null;
	warnings: string[];
	/** From an exported line's hidden comment: this work exactly, no search and no review. */
	ref: { source: SourceId; sourceId: string } | { manual: true } | null;
	/** A line that couldn't be read as an item: listed under Skipped, never searched. */
	skip?: boolean;
	/** Always needs a look, even with a perfect match ("Ep. 183 / Ch. 61" split into two). */
	review?: boolean;
	/** A custom kind the imported file defines and this library doesn't have yet: added when the line is committed. */
	customKind?: CustomKind;
}

export type Choice = { hit: HitRef } | { manual: true } | { skip: true };

// --- titles -----------------------------------------------------------------------------

/** normalizeTitle, plus "&" read as "and" (Fast & Furious = Fast and Furious). */
export const matchKey = (t: string) => normalizeTitle(t.replace(/&/g, " and "));

/** The ways a line's title may be written: as is, and without a trailing "(2011)". */
export function titleVariants(title: string): string[] {
	const keys = new Set([matchKey(title)]);
	const noYear = title.replace(/\s*\(\d{4}\)\s*$/, "");
	if (noYear !== title) keys.add(matchKey(noYear));
	keys.delete("");
	return [...keys];
}

/** A trailing "(2011)" in a title, used as the year to match on. */
export function yearInTitle(title: string): number | null {
	const m = /\((\d{4})\)\s*$/.exec(title);
	return m ? Number(m[1]) : null;
}

const hitKeys = (h: Pick<CatalogHit, "title" | "altTitles">) => new Set([h.title, ...h.altTitles].flatMap(titleVariants));

// --- the auto-match rule ------------------------------------------------------------------

/**
 * Auto-match only when exactly one candidate passes all of: its normalised title (or an alt title)
 * equals the line's, its kind is allowed, and its year is within 1 of the line's (when the line has
 * one). Anything else goes to review.
 */
export function pickAutoMatch(draft: Pick<ImportDraft, "title" | "kinds" | "year"> & { kind?: Kind }, candidates: CatalogHit[]): CatalogHit | null {
	const want = titleVariants(draft.title);
	const passing = candidates.filter((c) => {
		if (!draft.kinds.includes(c.kind)) return false;
		if (draft.year !== null && (c.year === null || Math.abs(c.year - draft.year) > 1)) return false;
		const keys = hitKeys(c);
		return want.some((k) => keys.has(k));
	});
	// The same title from one source can come back twice (two editions); one work is still one match.
	const distinct = [...new Map(passing.map((c) => [`${c.source}:${c.sourceId}`, c])).values()];
	if (distinct.length === 1) return distinct[0]!;
	// The usual tie: the manga and its anime share a title ("Vinland Saga" under "Manga & Anime").
	// Take the one of the line's own kind (manga there, unless the line says "(anime)"), but only
	// when exactly one candidate has it; otherwise it really is ambiguous and goes to review.
	if (draft.kind) {
		const sameKind = distinct.filter((c) => c.kind === draft.kind);
		if (sameKind.length === 1) return sameKind[0]!;
	}
	return null;
}

// --- the library ----------------------------------------------------------------------------

/** Works that already have an entry, by source ID and by normalised title, built once per pass. */
export interface LibraryIndex {
	bySource: Map<string, string>;
	byTitle: Map<string, { workId: string; kind: Kind; manual: boolean }[]>;
	/** Every work that has an entry. */
	works: Set<string>;
}

const sourceKey = (source: string, id: string) => `${source}\u0000${id}`;

export function buildLibraryIndex(db: Db): LibraryIndex {
	const rows = db
		.query("SELECT w.id, w.kind, w.title, w.alt_titles, w.source, w.source_id FROM works w JOIN entries e ON e.work_id = w.id")
		.all() as { id: string; kind: Kind; title: string; alt_titles: string; source: string; source_id: string | null }[];
	const index: LibraryIndex = { bySource: new Map(), byTitle: new Map(), works: new Set() };
	for (const r of rows) {
		index.works.add(r.id);
		if (r.source_id) index.bySource.set(sourceKey(r.source, r.source_id), r.id);
		let alts: string[] = [];
		try {
			alts = JSON.parse(r.alt_titles) as string[];
		} catch {}
		for (const key of new Set([r.title, ...alts].flatMap(titleVariants))) {
			const list = index.byTitle.get(key) ?? [];
			if (!list.some((x) => x.workId === r.id)) list.push({ workId: r.id, kind: r.kind, manual: r.source === "manual" });
			index.byTitle.set(key, list);
		}
	}
	const extra = db
		.query("SELECT i.source, i.source_id, i.work_id FROM work_ids i JOIN entries e ON e.work_id = i.work_id")
		.all() as { source: string; source_id: string; work_id: string }[];
	for (const x of extra) index.bySource.set(sourceKey(x.source, x.source_id), x.work_id);
	return index;
}

export function findBySource(index: LibraryIndex, source: string, sourceId: string): string | null {
	return index.bySource.get(sourceKey(source, sourceId)) ?? null;
}

/** The one library work with this title among these kinds, or null when there are none or several. */
export function findByTitle(index: LibraryIndex, titles: string[], kinds: Kind[], opts: { sourcedOnly?: boolean; manualOnly?: boolean } = {}): string | null {
	const found = new Set<string>();
	for (const key of titles.flatMap(titleVariants)) {
		for (const w of index.byTitle.get(key) ?? []) {
			if (!kinds.includes(w.kind) || (opts.sourcedOnly && w.manual) || (opts.manualOnly && !w.manual)) continue;
			found.add(w.workId);
		}
	}
	return found.size === 1 ? [...found][0]! : null;
}

/**
 * Which library work a hit already is: by source ID first, then a hand-made work with its title and
 * exact kind (sourced works with another ID are other works: Dune 1984 isn't Dune 2021).
 */
export function libraryWorkForHit(index: LibraryIndex, hit: Pick<CatalogHit, "source" | "sourceId" | "kind" | "title" | "altTitles">): string | null {
	return findBySource(index, hit.source, hit.sourceId) ?? findByTitle(index, [hit.title, ...hit.altTitles], [hit.kind], { manualOnly: true });
}

/** A works row for this source title, with or without an entry (so commit can skip the network). */
export function existingWorkId(db: Db, source: string, sourceId: string): string | null {
	const w = db.query("SELECT id FROM works WHERE source = ? AND source_id = ?").get(source, sourceId) as { id: string } | null;
	if (w) return w.id;
	const x = db.query("SELECT work_id FROM work_ids WHERE source = ? AND source_id = ?").get(source, sourceId) as { work_id: string } | null;
	return x?.work_id ?? null;
}
