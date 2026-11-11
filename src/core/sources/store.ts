// Writes source details into the works table. A refresh or a re-add updates the same row (matched
// on source + source_id) and never overwrites a field you edited by hand (works.overrides).
import { z } from "zod";
import type { Creator, Kind, Unit, WorkDetails } from "../../shared/rpc";
import type { Db } from "../db/database";
import { nowIso, type Clock } from "../db/time";
import { ulid } from "../db/ulid";
import { builtinRegistry, isBuiltinKind } from "../../shared/kinds";
import { UNITS } from "../kinds";
import { DetailsZ, getWorkRow, yearOf } from "../works";
import type { SourceDetails } from "./types";

const RELEASE_STATUSES = ["releasing", "finished", "hiatus", "cancelled", "upcoming"] as const;

/** Source details cleaned up to what the works table and toWorkView accept. */
export interface CleanDetails {
	kind: Kind;
	title: string;
	altTitles: string[];
	year: number | null;
	releaseDate: string | null;
	releaseStatus: (typeof RELEASE_STATUSES)[number] | null;
	creators: Creator[];
	genres: string[];
	tags: string[];
	synopsis: string | null;
	country: string | null;
	totalUnits: number | null;
	unit: Unit;
	seasonEpisodes: number[] | null;
	details: WorkDetails;
	coverUrl: string | null;
	coverColor: string | null;
	sourceUrl: string | null;
}

const strings = (v: unknown, max = 50): string[] =>
	Array.isArray(v)
		? [...new Set(v.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean))].slice(0, max)
		: [];

/** Keeps the kind-specific extras toWorkView understands and drops anything malformed. */
export function cleanWorkDetails(raw: unknown): WorkDetails {
	if (!raw || typeof raw !== "object") return {};
	const out: Record<string, unknown> = {};
	for (const [key, schema] of Object.entries(DetailsZ.shape)) {
		const v = (raw as Record<string, unknown>)[key];
		if (v === undefined || v === null) continue;
		const r = (schema as z.ZodType).safeParse(v);
		if (r.success && r.data !== undefined) out[key] = r.data;
	}
	return out as WorkDetails;
}

export function cleanDetails(d: SourceDetails): CleanDetails {
	// Sources only know the built-in kinds.
	const kind = isBuiltinKind(d.kind) ? d.kind : "book";
	const releaseDate = typeof d.releaseDate === "string" && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(d.releaseDate) ? d.releaseDate : null;
	const creators = (Array.isArray(d.creators) ? d.creators : [])
		.filter((c) => c && typeof c.name === "string" && c.name.trim())
		.map((c) => ({ name: c.name.trim().slice(0, 200), role: (typeof c.role === "string" && c.role.trim() ? c.role.trim() : "creator").slice(0, 40) }))
		.slice(0, 100);
	const positive = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n) : null);
	const seasons = Array.isArray(d.seasonEpisodes) ? d.seasonEpisodes.map(positive).filter((n): n is number => n !== null) : [];
	const year = typeof d.year === "number" && d.year > 0 ? d.year : yearOf(releaseDate);
	const title = typeof d.title === "string" && d.title.trim() ? d.title.trim().slice(0, 500) : "Untitled";
	return {
		kind,
		title,
		altTitles: strings(d.altTitles).filter((t) => t !== title),
		year,
		releaseDate,
		releaseStatus: (RELEASE_STATUSES as readonly string[]).includes(d.releaseStatus ?? "") ? d.releaseStatus : null,
		creators,
		genres: strings(d.genres),
		tags: strings(d.tags, 100),
		synopsis: typeof d.synopsis === "string" && d.synopsis.trim() ? d.synopsis.trim().slice(0, 20_000) : null,
		country: typeof d.country === "string" && d.country ? d.country : null,
		totalUnits: positive(d.totalUnits),
		unit: (UNITS as readonly string[]).includes(d.unit) ? d.unit : builtinRegistry.info(kind).unit,
		seasonEpisodes: seasons.length ? seasons : null,
		details: cleanWorkDetails(d.details),
		coverUrl: d.coverUrl || null,
		coverColor: typeof d.coverColor === "string" && /^#[0-9a-f]{6}$/i.test(d.coverColor) ? d.coverColor.toLowerCase() : null,
		sourceUrl: d.sourceUrl || null,
	};
}

/** Columns a source fills, keyed by the WorkInput field name works.overrides uses. */
const FIELDS: { field: string; cols: (keyof Row)[] }[] = [
	{ field: "kind", cols: ["kind"] },
	{ field: "title", cols: ["title"] },
	{ field: "altTitles", cols: ["alt_titles"] },
	{ field: "releaseDate", cols: ["release_date", "year"] },
	{ field: "releaseStatus", cols: ["release_status"] },
	{ field: "creators", cols: ["creators"] },
	{ field: "genres", cols: ["genres"] },
	{ field: "tags", cols: ["tags"] },
	{ field: "synopsis", cols: ["synopsis"] },
	{ field: "country", cols: ["country"] },
	{ field: "totalUnits", cols: ["total_units"] },
	{ field: "unit", cols: ["unit"] },
	{ field: "seasonEpisodes", cols: ["season_episodes"] },
	{ field: "details", cols: ["details"] },
	{ field: "cover", cols: ["cover_url"] },
	{ field: "coverColor", cols: ["cover_color"] },
	{ field: "sourceUrl", cols: ["source_url"] },
];

interface Row {
	kind: string;
	title: string;
	alt_titles: string;
	year: number | null;
	release_date: string | null;
	release_status: string | null;
	creators: string;
	genres: string;
	tags: string;
	synopsis: string | null;
	country: string | null;
	total_units: number | null;
	unit: string;
	season_episodes: string | null;
	details: string;
	cover_url: string | null;
	cover_color: string | null;
	source_url: string | null;
}

function toRow(c: CleanDetails): Row {
	return {
		kind: c.kind,
		title: c.title,
		alt_titles: JSON.stringify(c.altTitles),
		year: c.year,
		release_date: c.releaseDate,
		release_status: c.releaseStatus,
		creators: JSON.stringify(c.creators),
		genres: JSON.stringify(c.genres),
		tags: JSON.stringify(c.tags),
		synopsis: c.synopsis,
		country: c.country,
		total_units: c.totalUnits,
		unit: c.unit,
		season_episodes: c.seasonEpisodes ? JSON.stringify(c.seasonEpisodes) : null,
		details: JSON.stringify(c.details),
		cover_url: c.coverUrl,
		cover_color: c.coverColor,
		source_url: c.sourceUrl,
	};
}

/** The work linked to a source title, through works.(source, source_id) or work_ids. */
export function findWorkBySource(db: Db, source: string, sourceId: string): string | null {
	const direct = db.query("SELECT id FROM works WHERE source = ? AND source_id = ?").get(source, sourceId) as { id: string } | null;
	if (direct) return direct.id;
	const linked = db.query("SELECT work_id FROM work_ids WHERE source = ? AND source_id = ?").get(source, sourceId) as { work_id: string } | null;
	return linked?.work_id ?? null;
}

export interface UpsertOpts {
	/**
	 * Update this work instead of looking one up by (source, source_id), and point it at the source
	 * (rematch). Its overrides still apply; hand-made works have none.
	 */
	workId?: string;
}

/** Inserts or updates the works row for source details. Call inside a transaction. Returns the work id. */
export function upsertWorkFromDetails(db: Db, details: SourceDetails, clock?: Clock, opts: UpsertOpts = {}): string {
	const c = cleanDetails(details);
	const row = toRow(c);
	const now = nowIso(clock);
	const existingId =
		opts.workId ??
		(db.query("SELECT id FROM works WHERE source = ? AND source_id = ?").get(details.source, details.sourceId) as { id: string } | null)?.id ??
		null;

	let id: string;
	if (!existingId) {
		id = ulid();
		db.query(
			`INSERT INTO works (id, kind, title, alt_titles, year, release_date, release_status, creators, genres, tags, synopsis,
			                    country, total_units, unit, season_episodes, details, cover_url, cover_color, source, source_id,
			                    source_url, fetched_at, created_at, updated_at)
			 VALUES ($id, $kind, $title, $alt_titles, $year, $release_date, $release_status, $creators, $genres, $tags, $synopsis,
			         $country, $total_units, $unit, $season_episodes, $details, $cover_url, $cover_color, $source, $source_id,
			         $source_url, $now, $now, $now)`,
		).run({ ...row, id, source: details.source, source_id: details.sourceId, now });
	} else {
		id = existingId;
		const work = getWorkRow(db, id);
		if (!work) throw new Error("No such work.");
		const overrides = JSON.parse(work.overrides || "{}") as Record<string, unknown>;
		const sets: string[] = [];
		const params: Record<string, unknown> = { id, now };
		for (const { field, cols } of FIELDS) {
			if (overrides[field]) continue;
			for (const col of cols) {
				// A source without a colour shouldn't erase one computed from the cover, except on a rematch.
				if (col === "cover_color" && row.cover_color === null && !opts.workId) continue;
				sets.push(`${col} = $${col}`);
				params[col] = row[col];
			}
		}
		if (opts.workId) {
			sets.push("source = $source", "source_id = $source_id");
			params.source = details.source;
			params.source_id = details.sourceId;
		}
		db.query(`UPDATE works SET ${[...sets, "fetched_at = $now", "updated_at = $now"].join(", ")} WHERE id = $id`).run(params as never);
	}

	// Cross-source identity: the source's own id plus every external id it reported.
	const ids = [{ source: details.source as string, id: details.sourceId }, ...(details.externalIds ?? [])];
	const addId = db.query("INSERT OR IGNORE INTO work_ids (work_id, source, source_id) VALUES (?, ?, ?)");
	for (const x of ids) if (x?.source && x.id) addId.run(id, String(x.source), String(x.id));

	const addLink = db.query(
		"INSERT OR IGNORE INTO link_suggestions (work_id, relation, target_source, target_source_id, target_title) VALUES (?, ?, ?, ?, ?)",
	);
	for (const r of details.related ?? []) {
		if (!r?.sourceId || (r.relation !== "adaptation_of" && r.relation !== "sequel_of")) continue;
		if (r.source === details.source && r.sourceId === details.sourceId) continue;
		addLink.run(id, r.relation, r.source, String(r.sourceId), r.title ?? null);
	}
	return id;
}
