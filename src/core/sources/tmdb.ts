import { episodes } from "../../shared/contents";
// TMDB: movies and shows. Needs the v4 "API Read Access Token", sent as a Bearer header on v3 endpoints.
// Movie and TV ids are separate number spaces, so sourceIds are namespaced: "movie:603", "tv:1399".
// See docs/SPEC.md, "TMDB: movies and shows".
import type { BuiltinKind, ReleaseStatus } from "../../shared/rpc";
import {
	hit,
	plainText,
	SourceError,
	type CallOpts,
	type CatalogHit,
	type SourceAdapter,
	type SourceBrowseQuery,
	type SourceContext,
	type SourceDetails,
	type SourceSeries,
} from "./types";

const API = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";
const ANIMATION = 16;
const MAX_CAST = 15;
const MAX_PAGES = 500; // TMDB refuses pages past 500

type MediaType = "movie" | "tv";

interface TmdbListItem {
	id: number;
	title?: string;
	original_title?: string;
	release_date?: string;
	name?: string;
	original_name?: string;
	first_air_date?: string;
	poster_path?: string | null;
	genre_ids?: number[];
	original_language?: string;
	media_type?: string;
}

interface TmdbPage {
	page: number;
	total_pages: number;
	results: TmdbListItem[];
}

interface TmdbCredits {
	cast?: { name: string; character?: string; order?: number }[];
	crew?: { name: string; job?: string }[];
}

interface TmdbDetails {
	id: number;
	title?: string;
	original_title?: string;
	name?: string;
	original_name?: string;
	overview?: string;
	release_date?: string;
	first_air_date?: string;
	status?: string;
	poster_path?: string | null;
	genres?: { id: number; name: string }[];
	runtime?: number | null;
	episode_run_time?: number[];
	origin_country?: string[];
	production_countries?: { iso_3166_1: string }[];
	original_language?: string;
	imdb_id?: string | null;
	external_ids?: { imdb_id?: string | null; tvdb_id?: number | null };
	created_by?: { name: string }[];
	networks?: { name: string }[];
	seasons?: { season_number: number; episode_count: number }[];
	number_of_episodes?: number | null;
	number_of_seasons?: number | null;
	credits?: TmdbCredits;
	belongs_to_collection?: { id: number; name?: string } | null;
}

const typeOf = (kind: BuiltinKind): MediaType => (kind === "show" ? "tv" : "movie");
const kindOf = (type: MediaType): BuiltinKind => (type === "tv" ? "show" : "movie");

/** "movie:603" → { type: "movie", id: 603 }. A bare number falls back to the kind. */
export function parseTmdbId(sourceId: string, kind: BuiltinKind): { type: MediaType; id: number } {
	const m = /^(movie|tv):(\d+)$/.exec(sourceId);
	if (m) return { type: m[1] as MediaType, id: Number(m[2]) };
	if (/^\d+$/.test(sourceId)) return { type: typeOf(kind), id: Number(sourceId) };
	throw new SourceError("tmdb", "notfound", `Not a TMDB id: ${sourceId}`);
}

/** Japanese animation is anime: Kitsu covers it, so show results leave it out. */
export function isJapaneseAnimation(item: { genre_ids?: number[]; genres?: { id: number }[]; original_language?: string }): boolean {
	const genres = item.genre_ids ?? item.genres?.map((g) => g.id) ?? [];
	return item.original_language === "ja" && genres.includes(ANIMATION);
}

const yearOf = (date: string | undefined | null): number | null => {
	const y = date ? Number(date.slice(0, 4)) : NaN;
	return Number.isFinite(y) && y > 0 ? y : null;
};

const poster = (path: string | null | undefined, size: "w500" | "w342") => (path ? `${IMG}/${size}${path}` : null);

function toHit(item: TmdbListItem, type: MediaType): CatalogHit {
	const title = (type === "tv" ? item.name : item.title) ?? "";
	const original = type === "tv" ? item.original_name : item.original_title;
	const year = yearOf(type === "tv" ? item.first_air_date : item.release_date);
	return hit({
		source: "tmdb",
		sourceId: `${type}:${item.id}`,
		kind: kindOf(type),
		title,
		altTitles: original && original !== title ? [original] : [],
		year,
		coverUrl: poster(item.poster_path, "w500"),
		thumbUrl: poster(item.poster_path, "w342"),
		subtitle: [type === "tv" ? "TV series" : "Movie", year].filter(Boolean).join(" · "),
	});
}

function listToHits(items: TmdbListItem[], type: MediaType): CatalogHit[] {
	return items
		.filter((i) => i.id && (type === "movie" || !isJapaneseAnimation(i)))
		.filter((i) => !i.media_type || i.media_type === type)
		.map((i) => toHit(i, type));
}

/** Takes turns from each list so a mixed search keeps both lists' ranking. */
function interleave<T>(lists: T[][]): T[] {
	const out: T[] = [];
	for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]!);
	return out;
}

function releaseStatus(type: MediaType, status: string | undefined): ReleaseStatus | null {
	if (!status) return null;
	if (type === "movie") {
		if (status === "Released") return "finished";
		if (status === "Canceled") return "cancelled";
		return "upcoming"; // Rumored, Planned, In Production, Post Production
	}
	if (status === "Returning Series") return "releasing";
	if (status === "Ended") return "finished";
	if (status === "Canceled") return "cancelled";
	return "upcoming"; // Planned, In Production, Pilot
}

/** Episodes per season, specials (season 0) left out, and announced seasons with no episodes yet dropped from the end. */
export function seasonEpisodes(seasons: TmdbDetails["seasons"]): number[] | null {
	const list = (seasons ?? [])
		.filter((s) => s.season_number > 0)
		.sort((a, b) => a.season_number - b.season_number)
		.map((s) => s.episode_count ?? 0);
	while (list.length && list[list.length - 1] === 0) list.pop();
	return list.length ? list : null;
}

function toDetails(d: TmdbDetails, type: MediaType): SourceDetails {
	const base = toHit({ ...d, genre_ids: d.genres?.map((g) => g.id) }, type);
	const credits = d.credits ?? {};
	const creators =
		type === "tv"
			? (d.created_by ?? []).map((c) => ({ name: c.name, role: "Creator" }))
			: (credits.crew ?? []).filter((c) => c.job === "Director").map((c) => ({ name: c.name, role: "Director" }));
	const cast = [...(credits.cast ?? [])]
		.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
		.slice(0, MAX_CAST)
		.map((c) => (c.character ? { name: c.name, character: c.character } : { name: c.name }));
	const seasons = type === "tv" ? seasonEpisodes(d.seasons) : null;
	const runtime = type === "tv" ? d.episode_run_time?.[0] : d.runtime;
	const date = (type === "tv" ? d.first_air_date : d.release_date) || null;
	const imdb = d.imdb_id ?? d.external_ids?.imdb_id;
	const tvdb = d.external_ids?.tvdb_id;

	const details: SourceDetails["details"] = {};
	if (cast.length) details.cast = cast;
	if (runtime) details.runtime_minutes = runtime;
	if (type === "tv" && d.networks?.length) details.network = d.networks[0]!.name;

	return {
		...base,
		creators: dedupe(creators),
		synopsis: plainText(d.overview),
		genres: (d.genres ?? []).map((g) => g.name),
		tags: [],
		releaseDate: date,
		releaseStatus: releaseStatus(type, d.status),
		totalUnits: type === "tv" ? (seasons ? seasons.reduce((a, b) => a + b, 0) : (d.number_of_episodes ?? null)) : null,
		unit: type === "tv" ? "episode" : "none",
		seasonEpisodes: seasons,
		country: d.origin_country?.[0] ?? d.production_countries?.[0]?.iso_3166_1 ?? null,
		coverColor: null,
		sourceUrl: `https://www.themoviedb.org/${type}/${d.id}`,
		details,
		externalIds: [
			...(imdb ? [{ source: "imdb", id: imdb }] : []),
			...(tvdb ? [{ source: "tvdb", id: String(tvdb) }] : []),
		],
		related: [],
	};
}

const dedupe = <T extends { name: string; role: string }>(list: T[]) =>
	list.filter((c, i) => list.findIndex((o) => o.name === c.name && o.role === c.role) === i);

const today = () => new Date().toISOString().slice(0, 10);

export function createTmdb(ctx: SourceContext): SourceAdapter {
	const genreCache = new Map<MediaType, Promise<{ id: number; name: string }[]>>();

	async function get<T>(path: string, params: Record<string, string | number | undefined>, cache: "search" | "browse" | "details" | "none", o?: CallOpts): Promise<T> {
		const raw = await ctx.secret("tmdb_token");
		const token = raw?.replace(/^Bearer\s+/i, "").trim();
		if (!token) throw new SourceError("tmdb", "auth", "Add your TMDB token in Settings.");
		const qs = new URLSearchParams();
		for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
		const query = qs.toString();
		return ctx.http.json<T>({
			source: "tmdb",
			url: `${API}${path}${query ? `?${query}` : ""}`,
			headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
			cache,
			signal: o?.signal,
			priority: o?.priority,
		});
	}

	function genreList(type: MediaType) {
		let p = genreCache.get(type);
		if (!p) {
			p = get<{ genres: { id: number; name: string }[] }>(`/genre/${type}/list`, { language: "en-US" }, "details").then((r) => r.genres ?? []);
			p.catch(() => genreCache.delete(type)); // a failed fetch shouldn't stick
			genreCache.set(type, p);
		}
		return p;
	}

	async function browseType(type: MediaType, q: SourceBrowseQuery, o?: CallOpts) {
		const page = Math.min(Math.max(1, q.page), MAX_PAGES);
		const filtered = !!(q.genre || q.yearFrom || q.yearTo);
		let res: TmdbPage;
		// Trending can't filter, so with a genre or year set it falls back to discover by popularity.
		if (q.sort === "trending" && !filtered) {
			res = await get<TmdbPage>(`/trending/${type}/week`, { page }, "browse", o);
		} else {
			const date = type === "tv" ? "first_air_date" : "primary_release_date";
			const params: Record<string, string | number | undefined> = { page, include_adult: "false" };
			if (q.sort === "top_rated") {
				params.sort_by = "vote_average.desc";
				params["vote_count.gte"] = 200;
			} else if (q.sort === "new") {
				params.sort_by = `${date}.desc`;
				params["vote_count.gte"] = 10; // without a floor, "new" is all placeholder entries
			} else {
				params.sort_by = "popularity.desc";
			}
			if (q.yearFrom) params[`${date}.gte`] = `${q.yearFrom}-01-01`;
			let upTo = q.yearTo ? `${q.yearTo}-12-31` : undefined;
			if (q.sort === "new" && (!upTo || upTo > today())) upTo = today();
			if (upTo) params[`${date}.lte`] = upTo;
			if (q.genre) {
				const g = (await genreList(type)).find((x) => x.name.toLowerCase() === q.genre!.toLowerCase());
				if (!g) return { hits: [], hasMore: false }; // that genre doesn't exist for this type
				params.with_genres = g.id;
			}
			res = await get<TmdbPage>(`/discover/${type}`, params, "browse", o);
		}
		return {
			hits: listToHits(res.results ?? [], type),
			hasMore: (res.page ?? page) < Math.min(res.total_pages ?? 0, MAX_PAGES),
		};
	}

	const typesFor = (kinds: BuiltinKind[]): MediaType[] => {
		const types: MediaType[] = [];
		if (kinds.length === 0 || kinds.includes("movie")) types.push("movie");
		if (kinds.length === 0 || kinds.includes("show")) types.push("tv");
		return types;
	};

	return {
		id: "tmdb",
		name: "TMDB",
		kinds: ["movie", "show"],
		keys: ["tmdb_token"],
		hosts: ["api.themoviedb.org", "image.tmdb.org"],
		limits: { perSecond: 10, burst: 10, concurrency: 8 },
		browseSorts: ["trending", "popular", "top_rated", "new"],

		async search(query, kinds, o) {
			const q = query.trim();
			if (!q) return [];
			const limit = o?.limit ?? 10;
			const lists = await Promise.all(
				typesFor(kinds).map(async (type) => {
					const res = await get<TmdbPage>(`/search/${type}`, { query: q, include_adult: "false", page: 1 }, "search", o);
					return listToHits(res.results ?? [], type).slice(0, limit);
				}),
			);
			return interleave(lists).slice(0, limit * lists.length);
		},

		async contents(sourceId, season) {
			const { type, id } = parseTmdbId(sourceId, "show");
			if (type !== "tv") return [];
			const result = await get<{ episodes: { episode_number: number; name: string }[] }>(`/tv/${id}/season/${season}`, {}, "details");
			return episodes(result.episodes.map((r) => ({ n: r.episode_number, title: r.name })));
		},

		async details(sourceId, kind, o) {
			const { type, id } = parseTmdbId(sourceId, kind);
			const append = type === "tv" ? "credits,external_ids" : "credits";
			const d = await get<TmdbDetails>(`/${type}/${id}`, { append_to_response: append }, "details", o);
			if (!d?.id) throw new SourceError("tmdb", "notfound", "TMDB doesn't have that title.");
			return toDetails(d, type);
		},

		/** Movies only: TMDB has collections of them, and none of shows. */
		async series(sourceIds, o) {
			const found = new Map<string, SourceSeries>();
			await Promise.all(
				sourceIds.map(async (sourceId) => {
					const { type, id } = parseTmdbId(sourceId, "movie");
					if (type !== "movie") return;
					const movie = await get<TmdbDetails>(`/movie/${id}`, { append_to_response: "credits" }, "details", o);
					if (!movie.belongs_to_collection) return;
					const c = await get<{ id: number; name?: string; parts?: TmdbListItem[] }>(`/collection/${movie.belongs_to_collection.id}`, {}, "details", o);
					const parts = (c.parts ?? []).filter((p) => p.id && p.title);
					// Something with no date yet comes last.
					parts.sort((a, b) => (a.release_date || "9999").localeCompare(b.release_date || "9999"));
					found.set(sourceId, {
						id: String(c.id),
						name: (c.name ?? "").replace(/ Collection$/i, ""),
						titles: parts.map((p) => ({ hit: toHit(p, "movie"), extra: !p.release_date || p.release_date > today() })),
					});
				}),
			);
			return found;
		},

		async browse(q, o) {
			const results = await Promise.all(typesFor(q.kinds).map((type) => browseType(type, q, o)));
			return { hits: interleave(results.map((r) => r.hits)), hasMore: results.some((r) => r.hasMore) };
		},

		async genres(kinds) {
			const lists = await Promise.all(typesFor(kinds).map(genreList));
			return [...new Set(lists.flat().map((g) => g.name))];
		},

		async test() {
			await get("/configuration", {}, "none");
		},
	};
}
