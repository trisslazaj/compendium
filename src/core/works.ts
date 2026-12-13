import { z } from "zod";
import { isDate } from "../shared/dates";
import type { KindRegistry } from "../shared/kinds";
import type { Creator, Kind, WorkDetails, WorkInput, WorkView } from "../shared/rpc";
import { assertKnownKind, getKinds } from "./customKinds";
import type { Db } from "./db/database";
import { nowIso, type Clock } from "./db/time";
import { ulid } from "./db/ulid";
import { KindId, Unit } from "./kinds";

// --- validation --------------------------------------------------------------------

/** A year, a month or a day, like entry dates (src/shared/dates.ts), but it may be in the future. */
const ReleaseDate = z.string().refine(isDate, { message: "Release date must look like 2005, 2005-04 or 2005-04-13" });
const ReleaseStatus = z.enum(["releasing", "finished", "hiatus", "cancelled", "upcoming"]);
const CreatorZ = z.object({ name: z.string().trim().min(1).max(200), role: z.string().trim().min(1).max(40) });

export const DetailsZ = z
	.object({
		chapters: z.array(z.object({ n: z.number().int().positive(), title: z.string().trim().min(1).max(300) })).max(5000).optional(),
		cast: z.array(z.object({ name: z.string().min(1), character: z.string().optional() })).optional(),
		runtime_minutes: z.number().int().positive().optional(),
		network: z.string().optional(),
		platforms: z.array(z.string()).optional(),
		tracks: z.array(z.object({ n: z.number().int().positive(), title: z.string(), seconds: z.number().optional() })).optional(),
		pages: z.number().int().positive().optional(),
		magazine: z.string().optional(),
	})
	.strict();

export const WorkInputZ = z.object({
	title: z.string().trim().min(1, "A title is needed").max(500),
	kind: KindId, // well-formed here; known (built-in or custom) is checked against the registry on write
	altTitles: z.array(z.string().trim().min(1)).max(50).optional(),
	releaseDate: ReleaseDate.nullable().optional(),
	releaseStatus: ReleaseStatus.nullable().optional(),
	creators: z.array(CreatorZ).max(100).optional(),
	unit: Unit.nullable().optional(),
	totalUnits: z.number().int().positive().nullable().optional(),
	seasonEpisodes: z.array(z.number().int().positive()).max(100).nullable().optional(),
	synopsis: z.string().max(20_000).nullable().optional(),
	genres: z.array(z.string().trim().min(1)).max(50).optional(),
	details: DetailsZ.optional(),
});

const JsonStrings = z.array(z.string());
const JsonCreators = z.array(CreatorZ);

// --- rows --------------------------------------------------------------------------

export interface WorkRow {
	id: string;
	kind: Kind;
	title: string;
	alt_titles: string;
	year: number | null;
	release_date: string | null;
	creators: string;
	genres: string;
	tags: string;
	synopsis: string | null;
	country: string | null;
	total_units: number | null;
	unit: Unit | null;
	season_episodes: string | null;
	release_status: string | null;
	cover_url: string | null;
	cover_file: string | null;
	cover_color: string | null;
	overrides: string;
	details: string;
	source: string;
	source_id: string | null;
	source_url: string | null;
	created_at: string;
	updated_at: string;
}

export function getWorkRow(db: Db, id: string): WorkRow | null {
	return db.query("SELECT * FROM works WHERE id = ?").get(id) as WorkRow | null;
}

export const yearOf = (releaseDate: string | null | undefined): number | null =>
	releaseDate ? Number(releaseDate.slice(0, 4)) : null;

/** Cover URLs the window can load (appdata:// serves only the app's data folder). */
export function coverUrls(row: Pick<WorkRow, "id" | "cover_file" | "updated_at">) {
	if (!row.cover_file) return { thumb: null, full: null };
	const v = encodeURIComponent(row.updated_at);
	return {
		thumb: `appdata://covers/thumb/${row.id}.jpg?v=${v}`,
		full: `appdata://covers/full/${row.cover_file}?v=${v}`,
	};
}

export function toWorkView(row: WorkRow, kinds: KindRegistry): WorkView {
	return {
		id: row.id,
		kind: row.kind,
		title: row.title,
		altTitles: JsonStrings.parse(JSON.parse(row.alt_titles)),
		year: row.year,
		releaseDate: row.release_date,
		releaseStatus: (row.release_status as WorkView["releaseStatus"]) ?? null,
		creators: JsonCreators.parse(JSON.parse(row.creators)),
		genres: JsonStrings.parse(JSON.parse(row.genres)),
		tags: JsonStrings.parse(JSON.parse(row.tags)),
		synopsis: row.synopsis,
		country: row.country,
		totalUnits: row.total_units,
		unit: row.unit ?? kinds.info(row.kind).unit,
		seasonEpisodes: row.season_episodes ? z.array(z.number()).parse(JSON.parse(row.season_episodes)) : null,
		details: DetailsZ.parse(JSON.parse(row.details)) as WorkDetails,
		cover: coverUrls(row),
		coverColor: row.cover_color,
		source: row.source,
		sourceUrl: row.source_url,
		editable: row.source === "manual",
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

export function mainCreator(creatorsJson: string): string | null {
	const creators = JSON.parse(creatorsJson) as Creator[];
	return creators[0]?.name ?? null;
}

// --- writes ------------------------------------------------------------------------

/** Inserts a hand-made work. Call inside a transaction. */
export function insertManualWork(db: Db, input: WorkInput, clock?: Clock): string {
	const w = WorkInputZ.parse(input);
	const kinds = getKinds(db);
	assertKnownKind(kinds, w.kind);
	const id = ulid();
	const now = nowIso(clock);
	db.query(
		`INSERT INTO works (id, kind, title, alt_titles, year, release_date, release_status, creators, genres, synopsis,
		                    total_units, unit, season_episodes, details, source, source_id, created_at, updated_at)
		 VALUES ($id, $kind, $title, $alt, $year, $release_date, $release_status, $creators, $genres, $synopsis,
		         $total_units, $unit, $season_episodes, $details, 'manual', NULL, $now, $now)`,
	).run({
		id,
		kind: w.kind,
		title: w.title,
		alt: JSON.stringify(w.altTitles ?? []),
		year: yearOf(w.releaseDate),
		release_date: w.releaseDate ?? null,
		release_status: w.releaseStatus ?? null,
		creators: JSON.stringify(w.creators ?? []),
		genres: JSON.stringify(w.genres ?? []),
		synopsis: w.synopsis ?? null,
		total_units: w.totalUnits ?? null,
		unit: w.unit ?? kinds.info(w.kind).unit,
		season_episodes: w.seasonEpisodes ? JSON.stringify(w.seasonEpisodes) : null,
		details: JSON.stringify(w.details ?? {}),
		now,
	});
	return id;
}

const COLUMN: Record<keyof WorkInput, string> = {
	title: "title",
	kind: "kind",
	altTitles: "alt_titles",
	releaseDate: "release_date",
	releaseStatus: "release_status",
	creators: "creators",
	unit: "unit",
	totalUnits: "total_units",
	seasonEpisodes: "season_episodes",
	synopsis: "synopsis",
	genres: "genres",
	details: "details",
};
const JSON_FIELDS = new Set<keyof WorkInput>(["altTitles", "creators", "seasonEpisodes", "genres", "details"]);

/**
 * Updates fields of a work. Manual works change directly. For sourced works the edited field names
 * are also recorded in works.overrides, so a metadata refresh never overwrites them (M2).
 */
export function updateWorkFields(db: Db, id: string, patch: Partial<WorkInput>, clock?: Clock): void {
	const row = getWorkRow(db, id);
	if (!row) throw new Error("No such work.");
	const p = WorkInputZ.partial().parse(patch);
	// Only a changed kind is checked: a work whose custom kind was removed can still have other fields edited.
	if (p.kind !== undefined && p.kind !== row.kind) assertKnownKind(getKinds(db), p.kind);
	const sets: string[] = [];
	const params: Record<string, unknown> = { id, now: nowIso(clock) };
	for (const [key, value] of Object.entries(p) as [keyof WorkInput, unknown][]) {
		if (value === undefined) continue;
		const col = COLUMN[key];
		sets.push(`${col} = $${col}`);
		params[col] = JSON_FIELDS.has(key) && value !== null ? JSON.stringify(value) : value;
		if (key === "releaseDate") {
			sets.push("year = $year");
			params.year = yearOf(value as string | null);
		}
	}
	if (sets.length === 0) return;
	if (row.source !== "manual") {
		// works.overrides is a JSON object: { fieldName: true } for every hand-edited field.
		const overrides = JSON.parse(row.overrides) as Record<string, true>;
		for (const k of Object.keys(p)) overrides[k] = true;
		sets.push("overrides = $overrides");
		params.overrides = JSON.stringify(overrides);
	}
	db.query(`UPDATE works SET ${sets.join(", ")}, updated_at = $now WHERE id = $id`).run(params as never);
}
