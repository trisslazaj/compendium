import { titleSortKey } from "../shared/title";
export { titleSortKey } from "../shared/title";
import { z } from "zod";
import type { PlanPlace } from "../shared/board";
import { isBuiltinKind, type KindRegistry } from "../shared/kinds";
import type { CardSeries, EntryCard, Kind, LibraryQuery, MediumGroup, SourceId, Status as StatusT, TierCard, TierChange, TierGroup, TierSection } from "../shared/rpc";
import { planPlaces } from "./board";
import { cardSeries } from "./series";
import { getKinds } from "./customKinds";
import { transaction, type Db } from "./db/database";
import { EntryError, formatProgress, planTierMove, setTierRank, type EntryRow } from "./entries";
import { KindId, Status, STATUSES } from "./kinds";
import { getSetting } from "./settings";
import { coverUrls, mainCreator } from "./works";

export const LibraryQueryZ = z.object({
	status: z.union([Status, z.literal("all")]),
	group: z.string().nullable().optional(),
	kind: KindId.nullable().optional(),
	q: z.string().max(200).optional(),
	sort: z.enum(["updated", "title", "rating", "year"]),
	reverse: z.boolean().optional(),
});

export type CardRow = EntryRow & {
	reason_id?: string | null;
	reason?: string | null;
	work_source?: string;
	work_source_id?: string | null;
	kind: Kind;
	title: string;
	year: number | null;
	creators: string;
	cover_file: string | null;
	cover_color: string | null;
	work_updated_at: string;
	total_units: number | null;
};

/** The one card query; Stats and Home build cards with it too. */
export const REASON_COLUMNS = `
	(SELECT clip_id FROM clip_works WHERE work_id = e.work_id AND is_reason = 1) AS reason_id,
	(SELECT c.body FROM clip_works cw JOIN clips c ON c.id = cw.clip_id WHERE cw.work_id = e.work_id AND cw.is_reason = 1) AS reason`;

export const CARD_SELECT = `
	SELECT e.*, ${REASON_COLUMNS}, w.kind, w.title, w.year, w.creators, w.cover_file, w.cover_color, w.updated_at AS work_updated_at,
	       w.source AS work_source, w.source_id AS work_source_id,
	       w.total_units AS total_units
	FROM entries e JOIN works w ON w.id = e.work_id`;

/** The trailing group for kinds no medium group lists. */
export const OTHER_GROUP: Pick<MediumGroup, "id" | "name"> = { id: "_other", name: "Other" };

/**
 * Your medium groups, plus a trailing "Other" group for kinds none of them list: your custom kinds
 * until you place them in a group, and any kind a work in your library uses that no group mentions.
 * So nothing ever vanishes from the Library, Tiers, Stats or the export. Other only appears when
 * there's something to put in it.
 */
export function mediumGroups(db: Db, kinds: KindRegistry): MediumGroup[] {
	const groups = getSetting(db, "medium_groups");
	const listed = new Set(groups.flatMap((g) => g.kinds));
	const used = (db.query("SELECT DISTINCT w.kind AS kind FROM works w JOIN entries e ON e.work_id = w.id").all() as { kind: string }[]).map((r) => r.kind);
	const custom = kinds.all.filter((k) => !k.builtin).map((k) => k.id);
	const loose = [...new Set([...custom, ...used])].filter((k) => !listed.has(k));
	return loose.length ? [...groups, { ...OTHER_GROUP, kinds: loose }] : groups;
}

/** What turning rows into cards needs: the kinds, the groups, and which group each kind is in. */
export interface CardContext {
	kinds: KindRegistry;
	groups: MediumGroup[];
	groupOf: Map<string, string>;
	/** Where the works on the board stand. */
	places: Map<string, PlanPlace>;
	/** The series each work is drawn with. */
	series: Map<string, CardSeries>;
}

export function cardContext(db: Db): CardContext {
	const kinds = getKinds(db);
	const groups = mediumGroups(db, kinds);
	const groupOf = new Map<string, string>();
	for (const g of groups) for (const k of g.kinds) groupOf.set(k, g.id);
	return { kinds, groups, groupOf, places: planPlaces(db), series: cardSeries(db) };
}

export function toCard(r: CardRow, ctx: CardContext): EntryCard {
	const cover = coverUrls({ id: r.work_id, cover_file: r.cover_file, updated_at: r.work_updated_at });
	return {
		entryId: r.id,
		plan: ctx.places.get(r.id) ?? null,
		series: ctx.series.get(r.work_id) ?? null,
		ref: r.work_source_id && isBuiltinKind(r.kind) ? { source: r.work_source as SourceId, sourceId: r.work_source_id, kind: r.kind } : null,
		reasonId: r.reason_id ?? null,
		reason: r.reason ?? null,
		workId: r.work_id,
		kind: r.kind,
		groupId: ctx.groupOf.get(r.kind) ?? OTHER_GROUP.id,
		title: r.title,
		year: r.year,
		creator: mainCreator(r.creators),
		thumb: cover.thumb,
		full: cover.full,
		coverColor: r.cover_color,
		status: r.status,
		progressLabel: formatProgress(
			{ season: r.progress_season, value: r.progress_value, unit: r.progress_unit, text: r.progress_text },
			ctx.kinds.info(r.kind).unit,
		),
		rating: r.rating,
		provisional: r.rating_provisional === 1,
		loved: r.loved === 1,
		needsWhy: r.rating === 10 && !r.why,
		rereading: r.times_completed >= 1 && r.status === "in_progress",
		timesCompleted: r.times_completed,
		updatedAt: r.updated_at,
		createdAt: r.created_at,
		finishedOn: r.finished_on,
		totalUnits: r.total_units,
	};
}

/** Builds the WHERE clause for the search box: substring search through FTS, or LIKE for 1–2 characters. */
function searchClause(q: string, params: Record<string, unknown>): string | null {
	const s = q.trim();
	if (!s) return null;
	if (s.length >= 3) {
		params.fts = `"${s.replace(/"/g, '""')}"`;
		return "w.id IN (SELECT work_id FROM works_fts WHERE works_fts MATCH $fts)";
	}
	params.like = `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
	return "(w.title LIKE $like ESCAPE '\\' OR w.alt_titles LIKE $like ESCAPE '\\')";
}

export function listLibrary(db: Db, raw: LibraryQuery) {
	const query = LibraryQueryZ.parse(raw);
	const ctx = cardContext(db);

	const where: string[] = [];
	const params: Record<string, unknown> = {};
	if (query.group) {
		const g = ctx.groups.find((x) => x.id === query.group);
		const kinds = g?.kinds ?? [];
		where.push(`w.kind IN (${kinds.map((_, i) => `$gk${i}`).join(", ") || "NULL"})`);
		kinds.forEach((k, i) => (params[`gk${i}`] = k));
	}
	if (query.kind) {
		where.push("w.kind = $kind");
		params.kind = query.kind;
	}
	const search = searchClause(query.q ?? "", params);
	if (search) {
		params.words = query.q!.trim();
		where.push(`(${search} OR EXISTS (SELECT 1 FROM clip_works cw JOIN clips c ON c.id = cw.clip_id
			WHERE cw.work_id = w.id AND cw.is_reason = 1 AND instr(lower(c.body),lower($words)) > 0))`);
	}

	const base = where.length ? `WHERE ${where.join(" AND ")}` : "";
	const countRows = db.query(`SELECT e.status AS status, COUNT(*) AS n FROM entries e JOIN works w ON w.id = e.work_id ${base} GROUP BY e.status`)
		.all(params as never) as { status: StatusT; n: number }[];
	const counts = Object.fromEntries([["all", 0], ...STATUSES.map((s) => [s, 0])]) as Record<StatusT | "all", number>;
	for (const r of countRows) {
		counts[r.status] = r.n;
		counts.all += r.n;
	}

	const statusWhere = query.status === "all" ? base : `${base ? `${base} AND` : "WHERE"} e.status = $status`;
	const listParams = query.status === "all" ? params : { ...params, status: query.status };
	const rows = db.query(`${CARD_SELECT} ${statusWhere}`).all(listParams as never) as CardRow[];
	return { cards: sortCards(rows, query.sort, query.reverse ?? false).map((r) => toCard(r, ctx)), counts };
}

// --- the library's order -------------------------------------------------------------------
// Four sorts, each with a natural direction (newest touched, A to Z, best rated, newest release).
// Reversing flips the order, but works with nothing to sort by (unrated, no known year) stay at the
// end either way. Sorting happens here rather than in SQL because titles sort the way people read
// them: a leading "The", "A" or "An" is skipped and numbers compare as numbers ("Resident Evil 2"
// before "Resident Evil 10").

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

type SortRow = Pick<CardRow, "id" | "title" | "year" | "kind" | "rating" | "tier_rank" | "loved" | "updated_at" | "created_at">;

export function sortCards<T extends SortRow>(rows: T[], sort: LibraryQuery["sort"], reverse = false): T[] {
	const keys = new Map(rows.map((r) => [r, titleSortKey(r.title)]));
	const byTitle = (a: T, b: T) =>
		collator.compare(keys.get(a)!, keys.get(b)!) || collator.compare(a.title, b.title) || (a.year ?? 0) - (b.year ?? 0) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id);
	const desc = (x: string | number, y: string | number) => (x < y ? 1 : x > y ? -1 : 0);
	// The rating's ties follow your own order from the Tiers page, then ♥, then the title.
	const byRank = (a: T, b: T) => (a.tier_rank ?? Infinity) - (b.tier_rank ?? Infinity) || b.loved - a.loved || byTitle(a, b);

	const order: Record<LibraryQuery["sort"], { has: (r: T) => boolean; cmp: (a: T, b: T) => number }> = {
		updated: { has: () => true, cmp: (a, b) => desc(a.updated_at, b.updated_at) || desc(a.created_at, b.created_at) || byTitle(a, b) },
		title: { has: () => true, cmp: byTitle },
		rating: { has: (r) => r.rating !== null, cmp: (a, b) => b.rating! - a.rating! || byRank(a, b) },
		year: { has: (r) => r.year !== null, cmp: (a, b) => b.year! - a.year! || byTitle(a, b) },
	};
	const { has, cmp } = order[sort];
	const known = rows.filter(has).sort(cmp);
	if (reverse) known.reverse();
	return [...known, ...rows.filter((r) => !has(r)).sort(byTitle)];
}

/** Order inside a tier row: your ranked entries by rank, then the unranked ones by title (id breaks ties). */
const tierOrder = (alias: string, title: string) => `${alias}.tier_rank ASC NULLS LAST, ${title} COLLATE NOCASE, ${alias}.id`;

/** The most changed ratings the Tiers page is given. */
const CHANGES = 6;

/** What you wrote about an entry, for Tiers: the "why" of a five-star rating, else your note. */
const saidOf = (r: CardRow) => (r.rating === 10 && r.why?.trim() ? r.why.trim() : r.note?.trim() ? r.note.trim() : null);

/**
 * One section per tier (10 → 2), one row per medium group in your saved order; then
 * completed-but-unrated, by title; then the ratings you changed most recently (a rating event that
 * replaced an earlier rating), newest first, one per work and only while it still has that rating.
 */
export function tiers(db: Db, lovedOnly: boolean): { tiers: TierSection[]; unrated: TierGroup[]; changes: TierChange[] } {
	const ctx = cardContext(db);
	const labels = getSetting(db, "tiers");
	const loved = lovedOnly ? "AND e.loved = 1" : "";
	// Entries rated at creation (including imports) have no separate rating event.
	const ratedRows = db.query(`
		SELECT c.*, COALESCE((SELECT MAX(at) FROM events WHERE entry_id = c.id AND type = 'rating'), c.created_at) AS rated_at
		FROM (${CARD_SELECT} WHERE e.rating IS NOT NULL ${loved}) c
		ORDER BY ${tierOrder("c", "c.title")}
	`).all() as (CardRow & { rated_at: string })[];
	const rated = ratedRows.map((r) => ({ ...toCard(r, ctx), ratedAt: r.rated_at, why: r.rating === 10 ? r.why : null, said: saidOf(r) }));
	const unratedCards = (
		db.query(`${CARD_SELECT} WHERE e.rating IS NULL AND e.status = 'completed' ${loved} ORDER BY w.title COLLATE NOCASE`).all() as CardRow[]
	).map((r) => ({ ...toCard(r, ctx), ratedAt: null, why: null, said: saidOf(r) }));

	// from_value and to_value are JSON: a number, or null for "no rating".
	const events = db.query("SELECT entry_id, from_value, to_value FROM events WHERE type = 'rating' ORDER BY at DESC, id DESC").all() as {
		entry_id: string;
		from_value: string | null;
		to_value: string | null;
	}[];
	const byEntry = new Map(rated.map((c) => [c.entryId, c]));
	const latest = new Set<string>();
	const changes: TierChange[] = [];
	for (const ev of events) {
		if (latest.has(ev.entry_id)) continue;
		latest.add(ev.entry_id);
		const card = byEntry.get(ev.entry_id);
		const from = Number(ev.from_value);
		const to = Number(ev.to_value);
		if (!card || !from || !to || from === to || card.rating !== to || changes.length >= CHANGES) continue;
		const { ratedAt: _ratedAt, why: _why, said: _said, ...plain } = card;
		changes.push({ card: plain, from, to });
	}

	const byGroup = (cards: TierCard[]): TierGroup[] =>
		ctx.groups.map((g) => ({ id: g.id, name: g.name, cards: cards.filter((c) => c.groupId === g.id) }));

	return {
		tiers: [...labels]
			.sort((a, b) => b.rating - a.rating)
			.map((t) => ({ rating: t.rating, label: t.label, groups: byGroup(rated.filter((c) => c.rating === t.rating)) })),
		unrated: byGroup(unratedCards),
		changes,
	};
}

/**
 * Drag to rank: moves a rated entry within its tier row (same rating, same medium group) to just
 * before `beforeId`, or to the end of the row when that's null. The rating decides the tier, so an
 * entry never moves to another row this way. See planTierMove for how the ranks are written.
 */
export function moveInTier(db: Db, entryId: string, beforeId: string | null): void {
	transaction(db, () => {
		const ctx = cardContext(db);
		const me = db.query("SELECT e.rating, w.kind FROM entries e JOIN works w ON w.id = e.work_id WHERE e.id = ?").get(entryId) as
			| { rating: number | null; kind: Kind }
			| null;
		if (!me) throw new EntryError("That entry no longer exists.");
		if (me.rating === null) throw new EntryError("Rate it first: only rated covers have a place in a tier.");
		const groupOf = (kind: Kind) => ctx.groupOf.get(kind) ?? OTHER_GROUP.id;
		const row = (
			db.query(`SELECT e.id, e.tier_rank AS rank, w.kind FROM entries e JOIN works w ON w.id = e.work_id WHERE e.rating = ? ORDER BY ${tierOrder("e", "w.title")}`).all(me.rating) as {
				id: string;
				rank: number | null;
				kind: Kind;
			}[]
		).filter((r) => groupOf(r.kind) === groupOf(me.kind));
		for (const w of planTierMove(row, entryId, beforeId)) setTierRank(db, w.id, w.rank);
	});
}
