// Kitsu: anime, manga, manhwa, manhua and light novels. Keyless JSON:API at kitsu.app (kitsu.io still answers,
// but kitsu.app is the current home). Images live on media.kitsu.app (older records: media.kitsu.io).
// No documented rate limit, so we stay polite. Anime and manga ids are separate number spaces, so a
// source id is stored as "anime:41084" or "manga:8" (like TMDB's "movie:603").
import { builtinRegistry } from "../../shared/kinds";
import type { BuiltinKind, Creator, ReleaseStatus } from "../../shared/rpc";
import {
	type CallOpts,
	type CatalogHit,
	type SourceAdapter,
	type SourceBrowseQuery,
	type SourceContext,
	type SourceDetails,
	SourceError,
	hit,
	plainText,
} from "./types";

const API = "https://kitsu.app/api/edge";
const SITE = "https://kitsu.app";
const PAGE = 20; // Kitsu's page[limit] ceiling
const HEADERS = { Accept: "application/vnd.api+json" };

type MangaKind = "manga" | "manhwa" | "manhua" | "light_novel";
const MANGA_KINDS: MangaKind[] = ["manga", "manhwa", "manhua", "light_novel"];

interface Ref {
	type: string;
	id: string;
}

interface ImageSet {
	tiny?: string | null;
	small?: string | null;
	medium?: string | null;
	large?: string | null;
	original?: string | null;
}

interface Attrs {
	slug?: string;
	canonicalTitle?: string | null;
	titles?: Record<string, string | null> | null;
	abbreviatedTitles?: string[] | null;
	synopsis?: string | null;
	startDate?: string | null;
	subtype?: string | null;
	status?: string | null;
	posterImage?: ImageSet | null;
	episodeCount?: number | null;
	episodeLength?: number | null;
	chapterCount?: number | null;
	volumeCount?: number | null;
	serialization?: string | null;
	// included resources
	title?: string; // categories
	name?: string; // producers, people
	role?: string; // animeProductions, mediaStaff, mediaRelationships
	nsfw?: boolean;
	externalSite?: string; // mappings
	externalId?: string;
}

interface Resource {
	id: string;
	type: string;
	attributes?: Attrs;
	relationships?: Record<string, { data?: Ref | Ref[] | null }>;
}

interface Doc<T = Resource | Resource[]> {
	data: T;
	included?: Resource[];
	links?: { next?: string | null };
}

/** Kitsu manga subtype → our kind. Oneshots and OEL comics count as manga. */
const SUBTYPE_KIND: Record<string, MangaKind> = {
	manga: "manga",
	oneshot: "manga",
	oel: "manga",
	doujin: "manga",
	manhwa: "manhwa",
	manhua: "manhua",
	novel: "light_novel",
};

/** Which manga subtypes to ask for when browsing a set of kinds (oneshots and doujin are left out: noise). */
const KIND_SUBTYPES: Record<MangaKind, string[]> = {
	manga: ["manga", "oel"],
	manhwa: ["manhwa"],
	manhua: ["manhua"],
	light_novel: ["novel"],
};

const STATUS: Record<string, ReleaseStatus> = {
	current: "releasing",
	finished: "finished",
	tba: "upcoming",
	unreleased: "upcoming",
	upcoming: "upcoming",
};

const ANIME_SUBTYPE_LABEL: Record<string, string> = {
	TV: "TV series",
	movie: "Movie",
	OVA: "OVA",
	ONA: "ONA",
	special: "Special",
	music: "Music video",
};

const MANGA_KIND_LABEL: Record<MangaKind, string> = {
	manga: "Manga",
	manhwa: "Manhwa",
	manhua: "Manhua",
	light_novel: "Light novel",
};

/**
 * Kitsu "categories" mix real genres with themes and settings. These are shown as genres on the detail
 * page; every other category becomes a tag.
 */
const MAIN_GENRES = new Set([
	"Action",
	"Adventure",
	"Comedy",
	"Drama",
	"Fantasy",
	"Horror",
	"Mystery",
	"Romance",
	"Science Fiction",
	"Slice of Life",
	"Sports",
	"Supernatural",
	"Thriller",
	"Psychological",
	"Historical",
	"Music",
	"Mecha",
	"Isekai",
	"Martial Arts",
	"Magic",
	"Military",
	"School Life",
	"Shounen",
	"Shoujo",
	"Seinen",
	"Josei",
	"Kids",
	"Ecchi",
	"Harem",
	"Dark Fantasy",
	"Coming Of Age",
	"Crime",
	"Super Power",
]);

/** Popular categories that are settings or places, not something you'd browse by. */
const NOT_GENRES = new Set(["Japan", "Earth", "Present", "Asia", "Past", "Future", "Fantasy World", "Other Planet", "Europe"]);

const SORTS: Record<Exclude<SourceBrowseQuery["sort"], "trending">, string> = {
	popular: "-userCount",
	top_rated: "-averageRating",
	new: "-startDate",
};

function apiUrl(path: string, params: Record<string, string | number | null | undefined>): string {
	const qs = new URLSearchParams();
	for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") qs.set(k, String(v));
	const s = qs.toString();
	return `${API}${path}${s ? `?${s}` : ""}`;
}

/** Sparse fieldsets for list views: only what a card needs. */
const LIST_FIELDS = {
	anime: "canonicalTitle,titles,abbreviatedTitles,startDate,subtype,status,posterImage,episodeCount,slug",
	manga: "canonicalTitle,titles,abbreviatedTitles,startDate,subtype,status,posterImage,chapterCount,volumeCount,slug",
};

function kindOf(r: Resource): BuiltinKind | null {
	if (r.type === "anime") return "anime";
	if (r.type === "manga") return SUBTYPE_KIND[r.attributes?.subtype ?? "manga"] ?? "manga";
	return null;
}

function parseId(sourceId: string, kind: BuiltinKind): { type: "anime" | "manga"; id: string } {
	const m = /^(anime|manga):(\d+)$/.exec(sourceId);
	if (m) return { type: m[1] as "anime" | "manga", id: m[2]! };
	return { type: kind === "anime" ? "anime" : "manga", id: sourceId };
}

function yearOf(date: string | null | undefined): number | null {
	const y = date ? Number.parseInt(date.slice(0, 4), 10) : Number.NaN;
	return Number.isFinite(y) ? y : null;
}

/** Counts of 0 mean "unknown" on Kitsu. */
function count(n: number | null | undefined): number | null {
	return typeof n === "number" && n > 0 ? n : null;
}

function plural(n: number, word: string): string {
	return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function titleOf(a: Attrs): string {
	return a.canonicalTitle || a.titles?.en || a.titles?.en_jp || Object.values(a.titles ?? {}).find(Boolean) || "Untitled";
}

function altTitlesOf(a: Attrs, title: string): string[] {
	const all = [...Object.values(a.titles ?? {}), ...(a.abbreviatedTitles ?? [])];
	const seen = new Set([title.toLowerCase()]);
	const out: string[] = [];
	for (const t of all) {
		if (!t || seen.has(t.toLowerCase())) continue;
		seen.add(t.toLowerCase());
		out.push(t);
	}
	return out;
}

function subtitleOf(kind: BuiltinKind, a: Attrs): string {
	if (kind === "anime") {
		const label = ANIME_SUBTYPE_LABEL[a.subtype ?? ""] ?? "Anime";
		const eps = count(a.episodeCount);
		if (a.subtype === "movie") return yearOf(a.startDate) ? `Movie · ${yearOf(a.startDate)}` : "Movie";
		return eps ? `${label} · ${plural(eps, "episode")}` : label;
	}
	const label = MANGA_KIND_LABEL[kind as MangaKind] ?? "Manga";
	const vols = count(a.volumeCount);
	const chs = count(a.chapterCount);
	if (vols) return `${label} · ${plural(vols, "volume")}`;
	if (chs) return `${label} · ${plural(chs, "chapter")}`;
	const y = yearOf(a.startDate);
	return y ? `${label} · ${y}` : label;
}

function toHit(r: Resource): CatalogHit | null {
	const kind = kindOf(r);
	const a = r.attributes;
	if (!kind || !a) return null;
	const title = titleOf(a);
	const poster = a.posterImage ?? null;
	return hit({
		source: "kitsu",
		sourceId: `${r.type}:${r.id}`,
		kind,
		title,
		altTitles: altTitlesOf(a, title),
		year: yearOf(a.startDate),
		coverUrl: poster?.large ?? poster?.original ?? poster?.medium ?? null,
		thumbUrl: poster?.small ?? poster?.tiny ?? poster?.medium ?? null,
		subtitle: subtitleOf(kind, a),
	});
}

function asList(data: Resource | Resource[] | null | undefined): Resource[] {
	if (!data) return [];
	return Array.isArray(data) ? data : [data];
}

function refs(r: Resource, rel: string): Ref[] {
	const d = r.relationships?.[rel]?.data;
	if (!d) return [];
	return Array.isArray(d) ? d : [d];
}

/** Interleaves two ranked lists so neither medium buries the other. */
function interleave<T>(a: T[], b: T[]): T[] {
	const out: T[] = [];
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		if (i < a.length) out.push(a[i]!);
		if (i < b.length) out.push(b[i]!);
	}
	return out;
}

function wantedMangaKinds(kinds: BuiltinKind[]): MangaKind[] {
	return MANGA_KINDS.filter((k) => kinds.includes(k));
}

/** filter[subtype] value for the requested manga kinds, or null when every kind is wanted. */
function subtypeFilter(kinds: MangaKind[]): string | null {
	if (kinds.length === MANGA_KINDS.length) return null;
	return kinds.flatMap((k) => KIND_SUBTYPES[k]).join(",");
}

/** "Slice of Life" → "slice-of-life", the slug Kitsu filters categories by. */
export function categorySlug(name: string): string {
	return name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

export function createKitsu(ctx: SourceContext): SourceAdapter {
	async function get<T>(url: string, cache: "search" | "browse" | "details", o?: CallOpts): Promise<Doc<T>> {
		const doc = await ctx.http.json<Doc<T>>({
			source: "kitsu",
			url,
			headers: HEADERS,
			cache,
			signal: o?.signal,
			priority: o?.priority,
		});
		if (!doc || typeof doc !== "object" || !("data" in doc)) throw new SourceError("kitsu", "bad_response", "Kitsu sent an unexpected response.");
		return doc;
	}

	async function searchType(type: "anime" | "manga", q: string, mangaKinds: MangaKind[], limit: number, o?: CallOpts): Promise<CatalogHit[]> {
		const url = apiUrl(`/${type}`, {
			"filter[text]": q,
			"filter[subtype]": type === "manga" ? subtypeFilter(mangaKinds) : null,
			"page[limit]": limit,
			[`fields[${type}]`]: LIST_FIELDS[type],
		});
		const doc = await get<Resource[]>(url, "search", o);
		return asList(doc.data)
			.map(toHit)
			.filter((h): h is CatalogHit => !!h);
	}

	async function browseType(
		type: "anime" | "manga",
		q: SourceBrowseQuery,
		mangaKinds: MangaKind[],
		o?: CallOpts,
	): Promise<{ hits: CatalogHit[]; hasMore: boolean }> {
		const filtered = !!(q.genre || q.yearFrom || q.yearTo);
		// Trending is one unpaged list of 20 with no filters, so with a genre or years we fall back to popular.
		if (q.sort === "trending" && !filtered) {
			if (q.page > 1) return { hits: [], hasMore: false };
			const doc = await get<Resource[]>(apiUrl(`/trending/${type}`, { limit: PAGE, [`fields[${type}]`]: LIST_FIELDS[type] }), "browse", o);
			const wanted = new Set<BuiltinKind>(type === "anime" ? ["anime"] : mangaKinds);
			const hits = asList(doc.data)
				.map(toHit)
				.filter((h): h is CatalogHit => !!h && wanted.has(h.kind));
			return { hits, hasMore: false };
		}
		const sort = q.sort === "trending" ? SORTS.popular : SORTS[q.sort];
		const years = q.yearFrom || q.yearTo ? `${q.yearFrom ?? ""}..${q.yearTo ?? ""}` : null;
		const url = apiUrl(`/${type}`, {
			sort,
			"filter[categories]": q.genre ? categorySlug(q.genre) : null,
			"filter[year]": years,
			// "new" would otherwise be full of announced titles years away.
			"filter[status]": q.sort === "new" ? "current,finished" : null,
			"filter[subtype]": type === "manga" ? subtypeFilter(mangaKinds) : null,
			"page[limit]": PAGE,
			"page[offset]": (q.page - 1) * PAGE,
			[`fields[${type}]`]: LIST_FIELDS[type],
		});
		const doc = await get<Resource[]>(url, "browse", o);
		const hits = asList(doc.data)
			.map(toHit)
			.filter((h): h is CatalogHit => !!h);
		return { hits, hasMore: !!doc.links?.next };
	}

	return {
		id: "kitsu",
		name: "Kitsu",
		kinds: ["anime", "manga", "manhwa", "manhua", "light_novel"],
		keys: [],
		hosts: ["kitsu.app", "kitsu.io", "media.kitsu.app", "media.kitsu.io"],
		limits: { perSecond: 2, burst: 4, concurrency: 2 },
		browseSorts: ["trending", "popular", "top_rated", "new"],

		async search(q, kinds, o) {
			const limit = Math.min(Math.max(o?.limit ?? PAGE, 1), PAGE);
			const mangaKinds = wantedMangaKinds(kinds);
			const [anime, manga] = await Promise.all([
				kinds.includes("anime") ? searchType("anime", q, [], limit, o) : Promise.resolve([]),
				mangaKinds.length ? searchType("manga", q, mangaKinds, limit, o) : Promise.resolve([]),
			]);
			// The subtype filter is server-side, but oneshots map to manga, so check the kind again.
			const wanted = new Set(kinds);
			return interleave(anime, manga.filter((h) => wanted.has(h.kind))).slice(0, o?.limit ?? 2 * PAGE);
		},

		async details(sourceId, kind, o) {
			const { type, id } = parseId(sourceId, kind);
			const other = type === "anime" ? "manga" : "anime";
			const include =
				type === "anime"
					? "categories,animeProductions.producer,mediaRelationships.destination,mappings"
					: "categories,staff.person,mediaRelationships.destination,mappings";
			const url = apiUrl(`/${type}/${id}`, {
				include,
				"fields[categories]": "title",
				"fields[producers]": "name",
				"fields[animeProductions]": "role,producer",
				"fields[people]": "name",
				"fields[mediaStaff]": "role,person",
				"fields[mediaRelationships]": "role,destination",
				"fields[mappings]": "externalSite,externalId",
				// The primary type can't be trimmed (it would drop its own fields), only the other one.
				[`fields[${other}]`]: "canonicalTitle,subtype",
			});
			const doc = await get<Resource>(url, "details", o);
			const r = asList(doc.data)[0];
			const base = r ? toHit(r) : null;
			if (!r || !base || !r.attributes) throw new SourceError("kitsu", "bad_response", "Kitsu sent an unexpected response.");
			const a = r.attributes;
			const included = new Map((doc.included ?? []).map((x) => [`${x.type}:${x.id}`, x]));
			const find = (ref: Ref) => included.get(`${ref.type}:${ref.id}`);

			// Categories split into headline genres and the long tail of themes.
			const categories = refs(r, "categories")
				.map((ref) => find(ref)?.attributes?.title)
				.filter((t): t is string => !!t);
			let genres = categories.filter((c) => MAIN_GENRES.has(c));
			if (!genres.length) genres = categories.slice(0, 5);
			const tags = categories.filter((c) => !genres.includes(c));

			const creators: Creator[] = [];
			const addCreator = (name: string | undefined, role: string) => {
				if (name && !creators.some((c) => c.name === name && c.role === role)) creators.push({ name, role });
			};
			if (type === "anime") {
				for (const ref of refs(r, "animeProductions")) {
					const p = find(ref);
					if (p?.attributes?.role !== "studio") continue; // producers and licensors aren't who made it
					const producer = refs(p, "producer")[0];
					addCreator(producer ? find(producer)?.attributes?.name : undefined, "studio");
				}
			} else {
				for (const ref of refs(r, "staff")) {
					const s = find(ref);
					const role = (s?.attributes?.role ?? "").toLowerCase();
					const person = refs(s ?? { id: "", type: "" }, "person")[0];
					const name = person ? find(person)?.attributes?.name : undefined;
					if (role.includes("story")) addCreator(name, "author");
					else if (role.includes("art")) addCreator(name, "artist");
				}
			}

			const related: SourceDetails["related"] = [];
			for (const ref of refs(r, "mediaRelationships")) {
				const rel = find(ref);
				const role = rel?.attributes?.role;
				// "prequel" means the target came first, so this work is its sequel. "sequel" points the other way,
				// which our one-directional relation can't express, so it's left for the other work to suggest.
				const relation = role === "adaptation" ? "adaptation_of" : role === "prequel" ? "sequel_of" : null;
				const dest = rel ? refs(rel, "destination")[0] : undefined;
				if (!relation || !dest || (dest.type !== "anime" && dest.type !== "manga")) continue;
				const target = find(dest);
				const targetKind = target ? kindOf(target) : dest.type === "anime" ? "anime" : "manga";
				related.push({
					relation,
					source: "kitsu",
					sourceId: `${dest.type}:${dest.id}`,
					kind: targetKind ?? "manga",
					title: target?.attributes?.canonicalTitle ?? null,
				});
			}

			const externalIds: SourceDetails["externalIds"] = [];
			for (const ref of refs(r, "mappings")) {
				const m = find(ref)?.attributes;
				if (m?.externalSite && m.externalId) externalIds.push({ source: m.externalSite, id: m.externalId });
			}

			const unit = builtinRegistry.info(base.kind).unit;
			const totalUnits =
				unit === "episode" ? count(a.episodeCount) : unit === "volume" ? count(a.volumeCount) : unit === "chapter" ? count(a.chapterCount) : null;
			const country = base.kind === "manga" ? "JP" : base.kind === "manhwa" ? "KR" : base.kind === "manhua" ? "CN" : null;

			return {
				...base,
				creators,
				synopsis: plainText(a.synopsis),
				genres,
				tags,
				releaseDate: a.startDate ?? null,
				releaseStatus: STATUS[a.status ?? ""] ?? null,
				totalUnits,
				unit,
				seasonEpisodes: null, // each Kitsu entry is one season
				country,
				coverColor: null,
				sourceUrl: a.slug ? `${SITE}/${type}/${a.slug}` : `${SITE}/${type}/${id}`,
				details: {
					...(type === "anime" && count(a.episodeLength) ? { runtime_minutes: a.episodeLength! } : {}),
					...(a.serialization ? { magazine: a.serialization } : {}),
				},
				externalIds,
				related,
			};
		},

		async browse(q, o) {
			const mangaKinds = wantedMangaKinds(q.kinds);
			const wantsAnime = q.kinds.includes("anime");
			const [anime, manga] = await Promise.all([
				wantsAnime ? browseType("anime", q, [], o) : Promise.resolve({ hits: [], hasMore: false }),
				mangaKinds.length ? browseType("manga", q, mangaKinds, o) : Promise.resolve({ hits: [], hasMore: false }),
			]);
			return { hits: interleave(anime.hits, manga.hits), hasMore: anime.hasMore || manga.hasMore };
		},

		async genres() {
			// Categories are shared by anime and manga, so the kinds don't change the list.
			const url = apiUrl("/categories", { sort: "-totalMediaCount", "page[limit]": 60, "fields[categories]": "title,nsfw" });
			const doc = await get<Resource[]>(url, "details");
			return asList(doc.data)
				.filter((c) => c.attributes?.title && !c.attributes.nsfw && !NOT_GENRES.has(c.attributes.title))
				.map((c) => c.attributes!.title!)
				.slice(0, 40);
		},
	};
}
