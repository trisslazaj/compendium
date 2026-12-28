import { z } from "zod";
import { BUILTIN_KINDS } from "../shared/kinds";
import type {
	BuiltinKind,
	LinkSuggestionView,
	MoreFromView,
	RelatedWork,
	Relation,
	Result,
	SeriesSummary,
	SeriesView,
	SourceId,
	Status,
	SuggestionKey,
	WorkLinkView,
	WorkRelations,
} from "../shared/rpc";
import { transaction, type Db } from "./db/database";
import { ulid } from "./db/ulid";
import { SEARCH_ORDER } from "./sources/registry";
import { coverUrls, getWorkRow, mainCreator } from "./works";

// What the work page shows around a work (docs/SPEC.md, "Work detail" → Related):
//   - series: named series and their members in reading order (series, series_members)
//   - more from: other library works that share a creator (works.creators)
//   - links: confirmed adaptations and sequels, whichever way they point (work_links)
//   - suggestions: links a source suggested that you haven't confirmed or dismissed (link_suggestions)
// Sources write suggestions (sources/store.ts); confirming one needs the network, so it lives in the
// source service and ends in confirmSuggestionLink below.

export const RelationZ = z.enum(["adaptation_of", "sequel_of"]);

export const SuggestionKeyZ = z.object({
	workId: z.string().min(1),
	relation: RelationZ,
	source: z.string().min(1).max(40),
	sourceId: z.string().min(1).max(300),
});

/** How many creators get a "More from" strip, and how many works each shows. */
const MORE_FROM_GROUPS = 2;
const MORE_FROM_LIMIT = 30;

// --- reading -----------------------------------------------------------------------------

/** The columns a RelatedWork is built from: the work, plus its entry when it has one. */
const RELATED_COLS = `
	w.id AS work_id, w.kind, w.title, w.year, w.creators, w.cover_file, w.cover_color, w.updated_at,
	e.status, e.rating, e.rating_provisional`;

interface RelatedRow {
	work_id: string;
	kind: string;
	title: string;
	year: number | null;
	creators: string;
	cover_file: string | null;
	cover_color: string | null;
	updated_at: string;
	status: Status | null;
	rating: number | null;
	rating_provisional: number | null;
}

function toRelated(r: RelatedRow): RelatedWork {
	return {
		workId: r.work_id,
		kind: r.kind,
		title: r.title,
		year: r.year,
		creator: mainCreator(r.creators),
		thumb: coverUrls({ id: r.work_id, cover_file: r.cover_file, updated_at: r.updated_at }).thumb,
		coverColor: r.cover_color,
		status: r.status ?? null,
		rating: r.rating ?? null,
		provisional: r.rating_provisional === 1,
	};
}

function relatedWork(db: Db, workId: string): RelatedWork | null {
	const row = db.query(`SELECT ${RELATED_COLS} FROM works w LEFT JOIN entries e ON e.work_id = w.id WHERE w.id = ?`).get(workId) as RelatedRow | null;
	return row ? toRelated(row) : null;
}

/** Every series the work is in, each with all its members in reading order. */
export function seriesOf(db: Db, workId: string): SeriesView[] {
	const series = db
		.query("SELECT s.id, s.name, s.source FROM series s JOIN series_members m ON m.series_id = s.id WHERE m.work_id = ? ORDER BY s.name COLLATE NOCASE")
		.all(workId) as { id: string; name: string; source: string | null }[];
	const members = db.query(
		`SELECT ${RELATED_COLS}, m.position
		 FROM series_members m JOIN works w ON w.id = m.work_id LEFT JOIN entries e ON e.work_id = w.id
		 WHERE m.series_id = ?
		 ORDER BY m.position IS NULL, m.position, w.year IS NULL, w.year, w.title COLLATE NOCASE`,
	);
	return series.map((s) => ({
		id: s.id,
		name: s.name,
		mine: s.source === null,
		members: (members.all(s.id) as (RelatedRow & { position: number | null })[]).map((r) => ({ ...toRelated(r), position: r.position })),
	}));
}

/**
 * Library works by the same people, one group per creator who has any (at most two groups). A work
 * shows up once, under the first creator it matches; works in `exclude` (the work itself, its series,
 * its links) are left out so the page doesn't show them twice. Oldest first, like a bibliography.
 * Publishers don't count (as in Stats): "More from Activision" under a FromSoftware game says nothing,
 * so a work matches only through a credit that isn't "publisher".
 */
export function moreFrom(db: Db, creators: string[], exclude: Iterable<string> = []): MoreFromView[] {
	const seen = new Set(exclude);
	const names: string[] = [];
	for (const raw of creators) {
		const name = String(raw ?? "").trim();
		if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
	}
	const byCreator = db.query(
		`SELECT ${RELATED_COLS}
		 FROM works w JOIN entries e ON e.work_id = w.id
		 WHERE EXISTS (SELECT 1 FROM json_each(w.creators) c
		               WHERE lower(c.value ->> '$.name') = lower(?) AND lower(coalesce(c.value ->> '$.role', '')) <> 'publisher')
		 ORDER BY w.year IS NULL, w.year, w.title COLLATE NOCASE`,
	);
	const groups: MoreFromView[] = [];
	for (const name of names.slice(0, 20)) {
		if (groups.length >= MORE_FROM_GROUPS) break;
		const works = (byCreator.all(name) as RelatedRow[]).filter((r) => !seen.has(r.work_id)).slice(0, MORE_FROM_LIMIT);
		if (!works.length) continue;
		for (const w of works) seen.add(w.work_id);
		groups.push({ creator: name, works: works.map(toRelated) });
	}
	return groups;
}

/** Confirmed links touching the work, both directions, one row per other work and relation. */
export function linksOf(db: Db, workId: string): WorkLinkView[] {
	const rows = db
		.query(
			`SELECT * FROM (
			   SELECT l.relation, 'out' AS direction, ${RELATED_COLS}
			   FROM work_links l JOIN works w ON w.id = l.to_work LEFT JOIN entries e ON e.work_id = w.id
			   WHERE l.from_work = $id
			   UNION ALL
			   SELECT l.relation, 'in' AS direction, ${RELATED_COLS}
			   FROM work_links l JOIN works w ON w.id = l.from_work LEFT JOIN entries e ON e.work_id = w.id
			   WHERE l.to_work = $id
			 ) ORDER BY year IS NULL, year, title COLLATE NOCASE, direction`,
		)
		.all({ id: workId }) as (RelatedRow & { relation: Relation; direction: "out" | "in" })[];
	const seen = new Set<string>();
	const links: WorkLinkView[] = [];
	for (const r of rows) {
		// Linked both ways with the same relation (it happens with adaptations): show it once.
		const key = `${r.relation}:${r.work_id}`;
		if (r.work_id === workId || seen.has(key)) continue;
		seen.add(key);
		links.push({ relation: r.relation, direction: r.direction, work: toRelated(r) });
	}
	return links;
}

/**
 * The source's suggestions for this work that are still open: not dismissed, not pointing back at the
 * work itself, and not already linked to it (a confirmed suggestion keeps its row, so a refresh that
 * re-inserts it changes nothing). A target that's already stored comes with its cover and your status.
 */
export function suggestionsFor(db: Db, workId: string): LinkSuggestionView[] {
	const rows = db
		.query(
			`SELECT s.relation, s.target_source, s.target_source_id, s.target_title, COALESCE(direct.id, alias.work_id) AS known_id
			 FROM link_suggestions s
			 LEFT JOIN works direct ON direct.source = s.target_source AND direct.source_id = s.target_source_id
			 LEFT JOIN work_ids alias ON alias.source = s.target_source AND alias.source_id = s.target_source_id
			 WHERE s.work_id = ? AND s.state = 'suggested'
			 ORDER BY s.rowid`,
		)
		.all(workId) as { relation: Relation; target_source: string; target_source_id: string; target_title: string | null; known_id: string | null }[];
	const linked = new Set(
		(db.query("SELECT to_work AS id FROM work_links WHERE from_work = $id UNION SELECT from_work FROM work_links WHERE to_work = $id").all({ id: workId }) as {
			id: string;
		}[]).map((r) => r.id),
	);
	const seen = new Set<string>();
	const out: LinkSuggestionView[] = [];
	for (const r of rows) {
		if (r.known_id === workId || (r.known_id && linked.has(r.known_id))) continue;
		// Two sources suggesting the same stored work: once is enough.
		const key = `${r.relation}:${r.known_id ?? `${r.target_source}:${r.target_source_id}`}`;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push({
			relation: r.relation,
			target: { source: r.target_source as SourceId, sourceId: r.target_source_id, kind: suggestionKind(r.target_source, r.target_source_id) },
			title: r.target_title,
			known: r.known_id ? relatedWork(db, r.known_id) : null,
		});
	}
	return out;
}

/** Everything the work page's related sections need, in one call. */
export function getWorkRelations(db: Db, workId: string): WorkRelations {
	const row = getWorkRow(db, workId);
	if (!row) return { series: [], moreFrom: [], links: [], suggestions: [] };
	const series = seriesOf(db, workId);
	const links = linksOf(db, workId);
	const creators = (JSON.parse(row.creators) as { name: string; role?: string }[]).filter((c) => c.role?.toLowerCase() !== "publisher").map((c) => c.name);
	const shown = [workId, ...series.flatMap((s) => s.members.map((m) => m.workId)), ...links.map((l) => l.work.workId)];
	return { series, moreFrom: moreFrom(db, creators, shown), links, suggestions: suggestionsFor(db, workId) };
}

/**
 * link_suggestions keep no kind, but a source's details() and the catalogue route want one. Kitsu
 * ids carry their type ("anime:12", "manga:7"); otherwise it's the first kind the source searches.
 * Only a hint: the details that come back carry the real kind.
 */
export function suggestionKind(source: string, sourceId: string): BuiltinKind {
	if (source === "kitsu") return sourceId.startsWith("anime:") ? "anime" : "manga";
	return BUILTIN_KINDS.find((k) => SEARCH_ORDER[k].includes(source as SourceId)) ?? "manga";
}

// --- links and suggestions -----------------------------------------------------------------

export function findSuggestion(db: Db, key: SuggestionKey): { target_title: string | null; state: string } | null {
	return db
		.query("SELECT target_title, state FROM link_suggestions WHERE work_id = ? AND relation = ? AND target_source = ? AND target_source_id = ?")
		.get(key.workId, key.relation, key.source, key.sourceId) as { target_title: string | null; state: string } | null;
}

/**
 * The end of confirming a suggestion, once the target work is stored: links the two works, and
 * remembers the suggested id on the target (work_ids), so the suggestion resolves to it from now on
 * even when the source answered with a different id. The suggestion row is kept as it is.
 */
export function confirmSuggestionLink(db: Db, key: SuggestionKey, targetId: string): void {
	transaction(db, () => {
		db.query("INSERT OR IGNORE INTO work_ids (work_id, source, source_id) VALUES (?, ?, ?)").run(targetId, key.source, key.sourceId);
		db.query("INSERT OR IGNORE INTO work_links (from_work, to_work, relation) VALUES (?, ?, ?)").run(key.workId, targetId, key.relation);
	});
}

/** Dismissing keeps the row (state = dismissed): sources/store.ts only ever inserts with OR IGNORE, so it never comes back. */
export function dismissSuggestion(db: Db, raw: SuggestionKey): Result {
	const key = SuggestionKeyZ.parse(raw);
	const r = db
		.query("UPDATE link_suggestions SET state = 'dismissed' WHERE work_id = ? AND relation = ? AND target_source = ? AND target_source_id = ?")
		.run(key.workId, key.relation, key.source, key.sourceId);
	return r.changes ? { ok: true } : { ok: false, error: "That suggestion is gone." };
}

export function unlinkWorks(db: Db, raw: { workId: string; otherWorkId: string; relation: Relation }): Result {
	const p = z.object({ workId: z.string().min(1), otherWorkId: z.string().min(1), relation: RelationZ }).parse(raw);
	db.query(
		`DELETE FROM work_links WHERE relation = $relation
		 AND ((from_work = $a AND to_work = $b) OR (from_work = $b AND to_work = $a))`,
	).run({ relation: p.relation, a: p.workId, b: p.otherWorkId });
	return { ok: true };
}

// --- series you make by hand ------------------------------------------------------------------

export function listSeries(db: Db): SeriesSummary[] {
	const rows = db
		.query(
			`SELECT s.id, s.name, s.source, COUNT(m.work_id) AS size
			 FROM series s LEFT JOIN series_members m ON m.series_id = s.id
			 GROUP BY s.id ORDER BY s.name COLLATE NOCASE`,
		)
		.all() as { id: string; name: string; source: string | null; size: number }[];
	return rows.map((r) => ({ id: r.id, name: r.name, mine: r.source === null, size: r.size }));
}

const AddToSeriesZ = z.object({
	workId: z.string().min(1),
	series: z.union([
		z.object({ id: z.string().min(1) }),
		z.object({ name: z.string().trim().min(1, "Give the series a name").max(200, "A series name is at most 200 characters") }),
	]),
	position: z.number().finite().min(0, "The number can't be negative").max(100_000).nullable(),
});

/**
 * Puts a work in a series at a position, or moves it if it's already there. A name picks your own
 * series with that name (ignoring case), or makes a new one; series from a source are picked by id.
 */
export function addToSeries(db: Db, raw: z.input<typeof AddToSeriesZ>): { ok: true; seriesId: string } | { ok: false; error: string } {
	const parsed = AddToSeriesZ.safeParse(raw);
	if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
	const { workId, series, position } = parsed.data;
	if (!getWorkRow(db, workId)) return { ok: false, error: "That work no longer exists." };
	return transaction(db, () => {
		let seriesId: string;
		if ("id" in series) {
			const found = db.query("SELECT id FROM series WHERE id = ?").get(series.id) as { id: string } | null;
			if (!found) return { ok: false as const, error: "That series no longer exists." };
			seriesId = found.id;
		} else {
			const mine = db.query("SELECT id FROM series WHERE source IS NULL AND lower(name) = lower(?) ORDER BY rowid LIMIT 1").get(series.name) as {
				id: string;
			} | null;
			seriesId = mine?.id ?? ulid();
			if (!mine) db.query("INSERT INTO series (id, name, source, source_id) VALUES (?, ?, NULL, NULL)").run(seriesId, series.name);
		}
		db.query(
			`INSERT INTO series_members (series_id, work_id, position, by_hand) VALUES (?, ?, ?, 1)
			 ON CONFLICT (series_id, work_id) DO UPDATE SET position = excluded.position, by_hand = 1`,
		).run(seriesId, workId, position);
		return { ok: true as const, seriesId };
	});
}

/** Takes a work out of a series. A series you made that's left empty goes too; a source's series stays. */
export function removeFromSeries(db: Db, raw: { workId: string; seriesId: string }): Result {
	const { workId, seriesId } = z.object({ workId: z.string().min(1), seriesId: z.string().min(1) }).parse(raw);
	transaction(db, () => {
		db.query("DELETE FROM series_members WHERE series_id = ? AND work_id = ?").run(seriesId, workId);
		db.query(
			"DELETE FROM series WHERE id = ? AND source IS NULL AND NOT EXISTS (SELECT 1 FROM series_members WHERE series_id = series.id)",
		).run(seriesId);
	});
	return { ok: true };
}
