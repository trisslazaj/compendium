import { z } from "zod";
import type { KindRegistry } from "../shared/kinds";
import type { EntryCard, Kind, LibraryQuery, MediumGroup, Status as StatusT, TierGroup, TierSection } from "../shared/rpc";
import { getKinds } from "./customKinds";
import type { Db } from "./db/database";
import { formatProgress, type EntryRow } from "./entries";
import { KindId, Status, STATUSES } from "./kinds";
import { getSetting } from "./settings";
import { coverUrls, mainCreator } from "./works";

const SORTS = {
	updated: "e.updated_at DESC",
	added: "e.created_at DESC",
	title: "w.title COLLATE NOCASE ASC",
	rating: "e.rating DESC NULLS LAST, w.title COLLATE NOCASE ASC",
	year: "w.year DESC NULLS LAST, w.title COLLATE NOCASE ASC",
} as const;

export const LibraryQueryZ = z.object({
	status: z.union([Status, z.literal("all")]),
	group: z.string().nullable().optional(),
	kind: KindId.nullable().optional(),
	q: z.string().max(200).optional(),
	sort: z.enum(["updated", "added", "title", "rating", "year"]),
});

export type CardRow = EntryRow & {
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
export const CARD_SELECT = `
	SELECT e.*, w.kind, w.title, w.year, w.creators, w.cover_file, w.cover_color, w.updated_at AS work_updated_at,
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
}

export function cardContext(db: Db): CardContext {
	const kinds = getKinds(db);
	const groups = mediumGroups(db, kinds);
	const groupOf = new Map<string, string>();
	for (const g of groups) for (const k of g.kinds) groupOf.set(k, g.id);
	return { kinds, groups, groupOf };
}

export function toCard(r: CardRow, ctx: CardContext): EntryCard {
	return {
		entryId: r.id,
		workId: r.work_id,
		kind: r.kind,
		groupId: ctx.groupOf.get(r.kind) ?? OTHER_GROUP.id,
		title: r.title,
		year: r.year,
		creator: mainCreator(r.creators),
		thumb: coverUrls({ id: r.work_id, cover_file: r.cover_file, updated_at: r.work_updated_at }).thumb,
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
	if (search) where.push(search);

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
	const rows = db.query(`${CARD_SELECT} ${statusWhere} ORDER BY ${SORTS[query.sort]}`).all(listParams as never) as CardRow[];
	return { cards: rows.map((r) => toCard(r, ctx)), counts };
}

/** One section per tier (10 → 2), one row per medium group, alphabetical inside; then completed-but-unrated. */
export function tiers(db: Db, lovedOnly: boolean): { tiers: TierSection[]; unrated: TierGroup[] } {
	const ctx = cardContext(db);
	const labels = getSetting(db, "tiers");
	const loved = lovedOnly ? "AND e.loved = 1" : "";
	const rated = (db.query(`${CARD_SELECT} WHERE e.rating IS NOT NULL ${loved} ORDER BY w.title COLLATE NOCASE`).all() as CardRow[]).map((r) =>
		toCard(r, ctx),
	);
	const unratedCards = (
		db.query(`${CARD_SELECT} WHERE e.rating IS NULL AND e.status = 'completed' ${loved} ORDER BY w.title COLLATE NOCASE`).all() as CardRow[]
	).map((r) => toCard(r, ctx));

	const byGroup = (cards: EntryCard[]): TierGroup[] =>
		ctx.groups.map((g) => ({ id: g.id, name: g.name, cards: cards.filter((c) => c.groupId === g.id) }));

	return {
		tiers: [...labels]
			.sort((a, b) => b.rating - a.rating)
			.map((t) => ({ rating: t.rating, label: t.label, groups: byGroup(rated.filter((c) => c.rating === t.rating)) })),
		unrated: byGroup(unratedCards),
	};
}
