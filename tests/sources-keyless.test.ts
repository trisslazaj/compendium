// The five keyless adapters (Kitsu, TVmaze, MangaUpdates, Open Library, MusicBrainz) mapped against real,
// trimmed responses in fixtures/sources/. A fake SourceHttp serves fixtures by URL, so no test touches the network.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isAllowedHost } from "../src/core/net/allowlist";
import { categorySlug, createKitsu } from "../src/core/sources/kitsu";
import { createMangaupdates, novelCountry, novelKind, parseStatus, titleScore } from "../src/core/sources/mangaupdates";
import { artistLine, createMusicbrainz, pickRelease } from "../src/core/sources/musicbrainz";
import { createOpenlibrary, genresFromSubjects, isComic } from "../src/core/sources/openlibrary";
import { createTvmaze, seasonEpisodesOf } from "../src/core/sources/tvmaze";
import { type CatalogHit, type SourceAdapter, type SourceContext, SourceError, type SourceRequest } from "../src/core/sources/types";

const FIXTURES = join(import.meta.dir, "..", "fixtures", "sources");

function fixture(path: string): unknown {
	return JSON.parse(readFileSync(join(FIXTURES, path), "utf8"));
}

type Route = (url: URL, r: SourceRequest) => string | null;

/** A SourceHttp that answers from fixture files and remembers every request. */
function fakeCtx(route: Route) {
	const requests: SourceRequest[] = [];
	const ctx: SourceContext = {
		http: {
			async json<T>(r: SourceRequest): Promise<T> {
				requests.push(r);
				const file = route(new URL(r.url), r);
				if (!file) throw new SourceError(r.source, "notfound", `No fixture for ${r.url}`);
				return fixture(file) as T;
			},
			async text(r: SourceRequest): Promise<string> {
				requests.push(r);
				const file = route(new URL(r.url), r);
				if (!file) throw new SourceError(r.source, "notfound", `No fixture for ${r.url}`);
				return readFileSync(join(FIXTURES, file), "utf8");
			},
		},
		secret: async () => null,
	};
	return { ctx, requests };
}

/** Every remote image a hit points at must be on the adapter's own host list, or the image cache refuses it. */
function expectHostsCover(adapter: SourceAdapter, hits: CatalogHit[]) {
	for (const h of hits) {
		for (const u of [h.coverUrl, h.thumbUrl]) {
			if (u) expect(isAllowedHost(new URL(u).hostname, adapter.hosts)).toBe(true);
		}
	}
}

// --- Kitsu ------------------------------------------------------------------------------

const kitsuRoute: Route = (url) => {
	const p = url.pathname;
	const text = url.searchParams.get("filter[text]");
	if (p === "/api/edge/anime" && text === "vinland") return "kitsu/anime-search-vinland.json";
	if (p === "/api/edge/manga" && text === "berserk") return "kitsu/manga-search-berserk.json";
	if (p === "/api/edge/anime/41084") return "kitsu/anime-details-41084.json";
	if (p === "/api/edge/manga/8") return "kitsu/manga-details-8.json";
	if (p === "/api/edge/trending/anime") return "kitsu/trending-anime.json";
	if (p === "/api/edge/anime" && !text) return "kitsu/browse-anime-coming-of-age.json";
	if (p === "/api/edge/categories") return "kitsu/categories.json";
	return null;
};

describe("Kitsu", () => {
	test("searches only the endpoints the kinds need, with sparse fields", async () => {
		const { ctx, requests } = fakeCtx(kitsuRoute);
		const kitsu = createKitsu(ctx);
		const hits = await kitsu.search("vinland", ["anime"]);
		expect(requests).toHaveLength(1);
		const url = new URL(requests[0]!.url);
		expect(url.origin).toBe("https://kitsu.app");
		expect(url.searchParams.get("page[limit]")).toBe("20");
		expect(url.searchParams.get("fields[anime]")).toContain("posterImage");
		expect(requests[0]!.cache).toBe("search");

		const first = hits[0]!;
		expect(first).toMatchObject({
			source: "kitsu",
			sourceId: "anime:41084",
			kind: "anime",
			kindFrom: "source",
			title: "Vinland Saga",
			year: 2019,
			subtitle: "TV series · 24 episodes",
			coverUrl: "https://media.kitsu.app/anime/poster_images/41084/large.jpg",
			thumbUrl: "https://media.kitsu.app/anime/poster_images/41084/small.jpg",
			inLibrary: null,
		});
		expect(first.altTitles).toContain("ヴィンランド・サガ");
		expect(first.altTitles).not.toContain("Vinland Saga");
		expectHostsCover(kitsu, hits);
	});

	test("maps manga subtypes to kinds and drops kinds that weren't asked for", async () => {
		const { ctx, requests } = fakeCtx(kitsuRoute);
		const hits = await createKitsu(ctx).search("berserk", ["manga", "manhwa", "manhua"]);
		const url = new URL(requests[0]!.url);
		expect(url.pathname).toBe("/api/edge/manga");
		expect(url.searchParams.get("filter[subtype]")).toBe("manga,oel,manhwa,manhua");
		const byId = new Map(hits.map((h) => [h.sourceId, h]));
		expect(byId.get("manga:8")).toMatchObject({ kind: "manga", title: "Berserk", year: 1989, subtitle: "Manga · 1989" });
		expect(byId.get("manga:36469")?.kind).toBe("manga"); // oneshot → manga
		expect(byId.get("manga:54865")?.kind).toBe("manhua");
		// The fixture holds novels too (it was recorded without the subtype filter); they're not manga.
		expect(byId.has("manga:39249")).toBe(false);
	});

	test("light novels come from the manga endpoint's novel subtype", async () => {
		const { ctx } = fakeCtx(kitsuRoute);
		const hits = await createKitsu(ctx).search("berserk", ["light_novel"]);
		expect(hits.length).toBeGreaterThan(0);
		expect(hits.every((h) => h.kind === "light_novel")).toBe(true);
		expect(hits.find((h) => h.sourceId === "manga:39249")?.subtitle).toBe("Light novel · 1 volume");
	});

	test("a mixed search asks both endpoints and interleaves them", async () => {
		const { ctx, requests } = fakeCtx((url, r) => kitsuRoute(url, r) ?? (url.pathname.endsWith("/anime") ? "kitsu/anime-search-vinland.json" : null));
		const hits = await createKitsu(ctx).search("berserk", ["anime", "manga"]);
		expect(requests.map((r) => new URL(r.url).pathname).sort()).toEqual(["/api/edge/anime", "/api/edge/manga"]);
		expect(hits[0]!.kind).toBe("anime");
		expect(hits[1]!.kind).toBe("manga");
	});

	test("anime details: studio, genres vs tags, counts, relations and external ids", async () => {
		const { ctx, requests } = fakeCtx(kitsuRoute);
		const d = await createKitsu(ctx).details("anime:41084", "anime");
		const url = new URL(requests[0]!.url);
		expect(url.searchParams.get("include")).toContain("animeProductions.producer");
		expect(url.searchParams.get("fields[manga]")).toBe("canonicalTitle,subtype");
		expect(requests[0]!.cache).toBe("details");

		expect(d).toMatchObject({
			sourceId: "anime:41084",
			kind: "anime",
			title: "Vinland Saga",
			releaseDate: "2019-07-08",
			releaseStatus: "finished",
			totalUnits: 24,
			unit: "episode",
			seasonEpisodes: null,
			sourceUrl: "https://kitsu.app/anime/vinland-saga",
			details: { runtime_minutes: 25 },
		});
		expect(d.creators).toEqual([{ name: "Wit Studio", role: "studio" }]);
		expect(d.genres).toEqual(expect.arrayContaining(["Action", "Adventure", "Historical", "Seinen"]));
		expect(d.tags).toEqual(expect.arrayContaining(["Revenge", "Swordplay"]));
		expect(d.tags).not.toContain("Action");
		expect(d.synopsis).toStartWith("As a child, Thorfinn");
		expect(d.related).toEqual([{ relation: "adaptation_of", source: "kitsu", sourceId: "manga:1456", kind: "manga", title: "Vinland Saga" }]);
		expect(d.externalIds).toContainEqual({ source: "myanimelist/anime", id: "37521" });
		expect(d.externalIds).toContainEqual({ source: "anilist/anime", id: "101348" });
	});

	test("manga details: staff roles, unknown counts, country and magazine", async () => {
		const { ctx } = fakeCtx(kitsuRoute);
		const d = await createKitsu(ctx).details("manga:8", "manga");
		expect(d).toMatchObject({
			kind: "manga",
			title: "Berserk",
			releaseStatus: "releasing",
			unit: "chapter",
			totalUnits: null, // Kitsu reports chapterCount null and volumeCount 0 for Berserk
			country: "JP",
			details: { magazine: "Young Animal" },
			sourceUrl: "https://kitsu.app/manga/berserk",
		});
		expect(d.creators).toEqual([{ name: "Kentarou Miura", role: "author" }]);
		expect(d.related.length).toBeGreaterThan(0);
		expect(d.related.every((r) => r.relation === "adaptation_of" && r.kind === "anime" && r.sourceId.startsWith("anime:"))).toBe(true);
		expect(d.externalIds).toContainEqual({ source: "myanimelist/manga", id: "2" });
	});

	test("bare numeric ids fall back to the kind", async () => {
		const { ctx, requests } = fakeCtx(kitsuRoute);
		await createKitsu(ctx).details("8", "manga");
		expect(new URL(requests[0]!.url).pathname).toBe("/api/edge/manga/8");
	});

	test("browse: trending is one unpaged list; other sorts page and filter", async () => {
		const { ctx, requests } = fakeCtx(kitsuRoute);
		const kitsu = createKitsu(ctx);
		const trending = await kitsu.browse!({ kinds: ["anime"], sort: "trending", page: 1 });
		expect(trending.hits).toHaveLength(5);
		expect(trending.hasMore).toBe(false);
		expect((await kitsu.browse!({ kinds: ["anime"], sort: "trending", page: 2 })).hits).toEqual([]);
		expect(requests).toHaveLength(1);

		const popular = await kitsu.browse!({ kinds: ["anime"], sort: "popular", genre: "Coming Of Age", page: 2 });
		const url = new URL(requests[1]!.url);
		expect(url.searchParams.get("sort")).toBe("-userCount");
		expect(url.searchParams.get("filter[categories]")).toBe("coming-of-age");
		expect(url.searchParams.get("page[offset]")).toBe("20");
		expect(requests[1]!.cache).toBe("browse");
		expect(popular.hasMore).toBe(true);
		expect(popular.hits[0]!.title).toBe("Koe no Katachi");
		expectHostsCover(kitsu, popular.hits);
	});

	test("browse: new skips announced titles; years and novels filter server-side", async () => {
		const { ctx, requests } = fakeCtx(() => "kitsu/browse-anime-coming-of-age.json");
		await createKitsu(ctx).browse!({ kinds: ["light_novel", "web_novel"], sort: "new", yearFrom: 2010, yearTo: 2015, page: 1 });
		expect(requests).toHaveLength(1);
		const url = new URL(requests[0]!.url);
		expect(url.pathname).toBe("/api/edge/manga");
		expect(url.searchParams.get("sort")).toBe("-startDate");
		expect(url.searchParams.get("filter[status]")).toBe("current,finished");
		expect(url.searchParams.get("filter[year]")).toBe("2010..2015");
		expect(url.searchParams.get("filter[subtype]")).toBe("novel");
	});

	test("genres: top categories minus settings and adult ones", async () => {
		const { ctx } = fakeCtx(kitsuRoute);
		const genres = await createKitsu(ctx).genres!(["anime"]);
		expect(genres[0]).toBe("Romance");
		expect(genres).toContain("Slice of Life");
		for (const g of ["Japan", "Earth", "Present", "Asia", "Fantasy World"]) expect(genres).not.toContain(g);
		expect(genres.length).toBeLessThanOrEqual(40);
		expect(categorySlug("Slice of Life")).toBe("slice-of-life");
	});
});

// --- TVmaze ------------------------------------------------------------------------------

const tvmazeRoute: Route = (url) => {
	if (url.pathname === "/search/shows" && url.searchParams.get("q") === "the mentalist") return "tvmaze/search-the-mentalist.json";
	if (url.pathname === "/shows/116") return "tvmaze/show-116.json";
	return null;
};

describe("TVmaze", () => {
	test("search maps shows to cards", async () => {
		const { ctx, requests } = fakeCtx(tvmazeRoute);
		const tvmaze = createTvmaze(ctx);
		const hits = await tvmaze.search("the mentalist", ["show"]);
		expect(requests[0]!.cache).toBe("search");
		expect(hits[0]).toMatchObject({
			source: "tvmaze",
			sourceId: "116",
			kind: "show",
			title: "The Mentalist",
			year: 2008,
			subtitle: "TV series · 2008",
			coverUrl: "https://static.tvmaze.com/uploads/images/original_untouched/0/1239.jpg",
			thumbUrl: "https://static.tvmaze.com/uploads/images/medium_portrait/0/1239.jpg",
		});
		expectHostsCover(tvmaze, hits);
	});

	test("details: seasons, cast, creator, network and ids", async () => {
		const { ctx, requests } = fakeCtx(tvmazeRoute);
		const d = await createTvmaze(ctx).details("116", "show");
		const url = new URL(requests[0]!.url);
		expect(url.searchParams.getAll("embed[]")).toEqual(["seasons", "cast", "crew"]);
		expect(d).toMatchObject({
			releaseDate: "2008-09-23",
			releaseStatus: "finished",
			seasonEpisodes: [23, 23, 24, 24, 22, 22, 13],
			totalUnits: 151,
			unit: "episode",
			country: "US",
			genres: ["Drama", "Crime", "Mystery"],
			sourceUrl: "https://www.tvmaze.com/shows/116/the-mentalist",
		});
		expect(d.details.network).toBe("CBS");
		expect(d.details.runtime_minutes).toBe(60);
		expect(d.details.cast?.[0]).toEqual({ name: "Simon Baker", character: "Patrick Jane" });
		expect(d.creators).toEqual([{ name: "Bruno Heller", role: "creator" }]);
		expect(d.externalIds).toContainEqual({ source: "imdb", id: "tt1196946" });
		expect(d.synopsis).toStartWith("Patrick Jane");
		expect(d.synopsis).not.toContain("<");
	});

	test("seasons: specials and an unannounced last season are left out", () => {
		expect(seasonEpisodesOf([{ number: 2, episodeOrder: 10 }, { number: 1, episodeOrder: 8 }, { number: 3, episodeOrder: null }])).toEqual([8, 10]);
		expect(seasonEpisodesOf([{ number: 1, episodeOrder: null }])).toBeNull();
	});
});

// --- MangaUpdates ------------------------------------------------------------------------

const muRoute: Route = (url, r) => {
	if (url.pathname === "/v1/series/search") {
		const body = JSON.parse(r.body ?? "{}") as { search?: string };
		if (body.search === "the beginning after the end") return "mangaupdates/search-the-beginning-after-the-end.json";
		if (body.search === "shadow slave") return "mangaupdates/search-shadow-slave-novel.json";
	}
	const m = /^\/v1\/series\/(\d+)$/.exec(url.pathname);
	if (m) return `mangaupdates/series-${m[1]}.json`;
	return null;
};

describe("MangaUpdates", () => {
	test("a novel search posts the Novel type, strips (Novel) and marks the kind as a guess", async () => {
		const { ctx, requests } = fakeCtx(muRoute);
		const mu = createMangaupdates(ctx);
		const hits = await mu.search("the beginning after the end", ["web_novel"]);
		const req = requests[0]!;
		expect(req.method).toBe("POST");
		expect(req.headers?.["Content-Type"]).toBe("application/json");
		expect(JSON.parse(req.body!)).toEqual({ search: "the beginning after the end", perpage: 25, type: ["Novel"] });
		expect(hits[0]).toMatchObject({
			sourceId: "23873378379",
			title: "The Beginning After the End",
			kind: "web_novel",
			kindFrom: "heuristic",
			year: 2016,
			subtitle: "Novel · 2016",
			coverUrl: "https://cdn.mangaupdates.com/image/i483680.jpg",
		});
		expect(hits.every((h) => h.kind === "web_novel" || h.kind === "light_novel")).toBe(true);
		expectHostsCover(mu, hits);
	});

	test("re-ranks by title words, so exact titles beat partial ones", async () => {
		const { ctx, requests } = fakeCtx(muRoute);
		const hits = await createMangaupdates(ctx).search("the beginning after the end", ["web_novel", "manga", "manhwa", "manhua", "light_novel"]);
		expect(JSON.parse(requests[0]!.body!).type).toBeUndefined();
		expect(hits.slice(0, 2).map((h) => h.title)).toEqual(["The Beginning After the End", "The Beginning After the End"]);
		expect(hits[0]!.kind).toBe("manga"); // OEL comic
		expect(hits[1]!.kind).toBe("web_novel");
	});

	test("Shadow Slave isn't on MangaUpdates: only partial matches come back", async () => {
		const { ctx } = fakeCtx(muRoute);
		const hits = await createMangaupdates(ctx).search("shadow slave", ["web_novel"]);
		expect(hits.length).toBeGreaterThan(0);
		expect(hits.some((h) => h.title.toLowerCase() === "shadow slave")).toBe(false);
		expect(titleScore("shadow slave", hits[0]!.title)).toBeLessThan(3);
	});

	test("novel details: volumes from the status text, author, associated titles", async () => {
		const { ctx } = fakeCtx(muRoute);
		const d = await createMangaupdates(ctx).details("23873378379", "web_novel");
		expect(d).toMatchObject({
			title: "The Beginning After the End",
			kind: "web_novel",
			kindFrom: "heuristic",
			releaseDate: "2016",
			releaseStatus: "finished",
			totalUnits: 12,
			unit: "volume",
			country: null, // Tapas: no KR/CN/JP signal, so web novel by default
			sourceUrl: "https://www.mangaupdates.com/series/aytlcnf/the-beginning-after-the-end-novel",
		});
		expect(d.altTitles).toEqual(["TBATE"]);
		expect(d.creators).toEqual([{ name: "TurtleMe", role: "author" }]);
		expect(d.genres).toContain("Fantasy");
		expect(d.related).toEqual([]); // only a "Spin-Off" link, which isn't an adaptation or sequel
	});

	test("comic details: chapters, artists and the adaptation link back to the novel", async () => {
		const { ctx } = fakeCtx(muRoute);
		const d = await createMangaupdates(ctx).details("60735012287", "manga");
		expect(d).toMatchObject({ kind: "manga", kindFrom: "source", totalUnits: 250, unit: "chapter", releaseStatus: "releasing" });
		expect(d.creators[0]).toEqual({ name: "TurtleMe", role: "author" });
		expect(d.creators.filter((c) => c.role === "artist").map((c) => c.name)).toContain("Fuyuki23");
		expect(d.related).toEqual([
			{ relation: "adaptation_of", source: "mangaupdates", sourceId: "23873378379", kind: "web_novel", title: "The Beginning After the End" },
		]);
		expect(d.synopsis).not.toContain("](");
		expect(d.synopsis).not.toContain("**");
		expect(d.tags.length).toBeGreaterThan(0);
	});

	test("status text parsing", () => {
		expect(parseStatus("250 Chapters (Ongoing)  \n3 Volumes (Ongoing)\n\nS1: 25 Chapters (1-25)", "chapter")).toEqual({ total: 250, unit: "chapter", release: "releasing" });
		expect(parseStatus("250 Chapters (Ongoing)\n3 Volumes (Ongoing)", "volume")).toEqual({ total: 3, unit: "volume", release: "releasing" });
		expect(parseStatus("12 Volumes (Complete)", "chapter")).toEqual({ total: 12, unit: "volume", release: "finished" });
		expect(parseStatus("45 Chapters (Hiatus)", "chapter").release).toBe("hiatus");
		expect(parseStatus("Discontinued (Cancelled)", "chapter")).toEqual({ total: null, unit: null, release: "cancelled" });
		expect(parseStatus(null, "chapter")).toEqual({ total: null, unit: null, release: null });
	});

	test("novel country heuristic: KR or CN → web novel, JP → light novel, otherwise web novel", () => {
		expect(novelCountry("[Original Web Novel](https://page.kakao.com/home?seriesId=1)")).toBe("KR");
		expect(novelCountry("Raws: https://book.qidian.com/info/1 \nOfficial Translations: [Korean](https://page.kakao.com/x)")).toBe("CN");
		expect(novelCountry("Original: [Narou](https://ncode.syosetu.com/n1234ab/)")).toBe("JP");
		expect(novelCountry("No links here.", ["Kadokawa"])).toBe("JP");
		expect(novelCountry("From Tapas.", ["Tapas"])).toBeNull();
		expect(novelKind("KR")).toBe("web_novel");
		expect(novelKind("CN")).toBe("web_novel");
		expect(novelKind("JP")).toBe("light_novel");
		expect(novelKind(null)).toBe("web_novel");
	});
});

// --- Open Library ------------------------------------------------------------------------

const olRoute: Route = (url) => {
	if (url.pathname === "/works/OL40879W.json") return "openlibrary/work-OL40879W.json";
	if (url.pathname === "/search.json") {
		const q = url.searchParams.get("q") ?? "";
		if (q === "blood meridian") return "openlibrary/search-blood-meridian.json";
		if (q === 'key:"/works/OL40879W"') return "openlibrary/search-key-OL40879W.json";
		if (q.startsWith("subject:")) return "openlibrary/browse-fantasy-trending.json";
	}
	return null;
};

describe("Open Library", () => {
	test("search maps works, covers and authors, and puts stray records last", async () => {
		const { ctx, requests } = fakeCtx(olRoute);
		const ol = createOpenlibrary(ctx);
		const hits = await ol.search("blood meridian", ["book", "comic"]);
		expect(new URL(requests[0]!.url).searchParams.get("fields")).toContain("cover_i");
		expect(hits[0]).toMatchObject({
			source: "openlibrary",
			sourceId: "OL40879W",
			kind: "book",
			title: "Blood Meridian",
			year: 1985,
			creators: [{ name: "Cormac McCarthy", role: "author" }],
			coverUrl: "https://covers.openlibrary.org/b/id/419991-L.jpg?default=false",
			thumbUrl: "https://covers.openlibrary.org/b/id/419991-M.jpg?default=false",
			subtitle: "Book · 354 pages",
		});
		// OL31981731W has neither an author nor a cover.
		expect(hits.at(-1)!.sourceId).toBe("OL31981731W");
		expectHostsCover(ol, hits);
	});

	test("details: description, subjects split into genres and tags, pages and ids", async () => {
		const { ctx } = fakeCtx(olRoute);
		const d = await createOpenlibrary(ctx).details("OL40879W", "book");
		expect(d).toMatchObject({
			kind: "book",
			title: "Blood Meridian",
			year: 1985,
			releaseDate: "1985",
			releaseStatus: "finished",
			unit: "none",
			totalUnits: null,
			details: { pages: 354 },
			sourceUrl: "https://openlibrary.org/works/OL40879W",
			coverUrl: "https://covers.openlibrary.org/b/id/419991-L.jpg?default=false",
		});
		expect(d.creators).toEqual([{ name: "Cormac McCarthy", role: "author" }]);
		expect(d.altTitles).toEqual(["Blood Meridian: Or the Evening Redness in the West"]);
		expect(d.synopsis?.length).toBeGreaterThan(20);
		expect(d.genres).toEqual(expect.arrayContaining(["Western", "Historical"]));
		expect(d.tags).toContain("Glanton Gang");
		expect(d.tags).not.toContain("Fiction");
		expect(d.externalIds).toContainEqual({ source: "wikidata", id: "Q581426" });
		expect(d.externalIds.some((e) => e.source === "isbn")).toBe(true);
	});

	test("browse: subject filter, sort, 30 a page, only covered works", async () => {
		const { ctx, requests } = fakeCtx(olRoute);
		const ol = createOpenlibrary(ctx);
		const res = await ol.browse!({ kinds: ["book", "comic"], sort: "trending", genre: "Fantasy", page: 1 });
		const url = new URL(requests[0]!.url);
		expect(url.searchParams.get("q")).toBe('subject:"fantasy"');
		expect(url.searchParams.get("sort")).toBe("trending");
		expect(url.searchParams.get("limit")).toBe("30");
		expect(url.searchParams.get("page")).toBe("1");
		expect(requests[0]!.cache).toBe("browse");
		expect(res.hasMore).toBe(true);
		expect(res.hits.length).toBeGreaterThan(0);
		expect(res.hits.every((h) => h.coverUrl)).toBe(true);

		await ol.browse!({ kinds: ["book"], sort: "popular", page: 2 });
		expect(new URL(requests[1]!.url).searchParams.get("sort")).toBe("readinglog");
		await ol.browse!({ kinds: ["comic"], sort: "new", yearFrom: 2010, page: 1 });
		const q = new URL(requests[2]!.url).searchParams.get("q")!;
		expect(q).toContain('subject:"graphic novels"');
		expect(q).toContain(`first_publish_year:[2010 TO ${new Date().getFullYear()}]`);
	});

	test("comics are told apart by subject; genres come from a curated list", async () => {
		expect(isComic(["Comics & graphic novels", "Superheroes"])).toBe(true);
		expect(isComic(["Fiction, westerns"])).toBe(false);
		expect(genresFromSubjects(["Fiction", "Fiction, fantasy, epic", "Dragons"])).toEqual({ genres: ["Fantasy"], tags: ["Dragons"] });
		const { ctx } = fakeCtx(olRoute);
		const genres = await createOpenlibrary(ctx).genres!(["comic"]);
		expect(genres[0]).toBe("Superheroes");
	});
});

// --- MusicBrainz -------------------------------------------------------------------------

const mbRoute: Route = (url) => {
	if (url.pathname === "/ws/2/release-group" && url.searchParams.get("query")?.startsWith("(yeezus)")) return "musicbrainz/search-yeezus.json";
	if (url.pathname === "/ws/2/release-group/5d4d0f2d-9be7-4922-bc9a-cbd2880b12c2") return "musicbrainz/release-group-5d4d0f2d.json";
	if (url.pathname === "/ws/2/release/e524e2e9-3b65-4774-8ddb-20d86c1faff1") return "musicbrainz/release-e524e2e9.json";
	return null;
};

describe("MusicBrainz", () => {
	test("search keeps official studio albums and credits the artist as printed", async () => {
		const { ctx, requests } = fakeCtx(mbRoute);
		const mb = createMusicbrainz(ctx);
		const hits = await mb.search("yeezus", ["album"]);
		const url = new URL(requests[0]!.url);
		expect(url.searchParams.get("query")).toBe("(yeezus) AND primarytype:album AND status:official");
		expect(url.searchParams.get("fmt")).toBe("json");
		expect(hits[0]).toMatchObject({
			source: "musicbrainz",
			sourceId: "5d4d0f2d-9be7-4922-bc9a-cbd2880b12c2",
			kind: "album",
			title: "Yeezus",
			year: 2013,
			subtitle: "Album · 2013",
			creators: [{ name: "Kanye West", role: "musician" }],
			coverUrl: "https://coverartarchive.org/release-group/5d4d0f2d-9be7-4922-bc9a-cbd2880b12c2/front-500",
			thumbUrl: "https://coverartarchive.org/release-group/5d4d0f2d-9be7-4922-bc9a-cbd2880b12c2/front-250",
		});
		// "lorde yeezus" is a Remix release group.
		expect(hits.some((h) => h.title === "lorde yeezus")).toBe(false);
		expectHostsCover(mb, hits);
		// The cover redirects through archive.org, so its hosts must be declared too.
		expect(isAllowedHost("ia800505.us.archive.org", mb.hosts)).toBe(true);
	});

	test("typed Lucene syntax is escaped", async () => {
		const { ctx, requests } = fakeCtx(() => "musicbrainz/search-yeezus.json");
		await createMusicbrainz(ctx).search("AC/DC: Back in Black", ["album"]);
		expect(new URL(requests[0]!.url).searchParams.get("query")).toStartWith("(AC\\/DC\\: Back in Black)");
	});

	test("details: genres, tags and the tracklist of the earliest official release", async () => {
		const { ctx, requests } = fakeCtx(mbRoute);
		const d = await createMusicbrainz(ctx).details("5d4d0f2d-9be7-4922-bc9a-cbd2880b12c2", "album");
		expect(requests.map((r) => new URL(r.url).pathname)).toEqual([
			"/ws/2/release-group/5d4d0f2d-9be7-4922-bc9a-cbd2880b12c2",
			"/ws/2/release/e524e2e9-3b65-4774-8ddb-20d86c1faff1",
		]);
		expect(new URL(requests[0]!.url).searchParams.get("inc")).toBe("artist-credits genres tags releases");
		expect(d).toMatchObject({
			title: "Yeezus",
			releaseDate: "2013-06-18",
			releaseStatus: "finished",
			unit: "none",
			totalUnits: null,
			creators: [{ name: "Kanye West", role: "musician" }],
			sourceUrl: "https://musicbrainz.org/release-group/5d4d0f2d-9be7-4922-bc9a-cbd2880b12c2",
		});
		expect(d.genres[0]).toBe("Hip hop");
		expect(d.genres).toContain("Experimental hip hop");
		expect(d.tags).not.toContain("hip hop");
		expect(d.details.tracks).toHaveLength(10);
		expect(d.details.tracks?.[0]).toEqual({ n: 1, title: "On Sight", seconds: 157 });
		expect(d.details.tracks?.[9]?.title).toBe("Bound 2");
	});

	test("a failed tracklist request still returns the album", async () => {
		const { ctx } = fakeCtx((url, r) => (url.pathname.startsWith("/ws/2/release/") ? null : mbRoute(url, r)));
		const d = await createMusicbrainz(ctx).details("5d4d0f2d-9be7-4922-bc9a-cbd2880b12c2", "album");
		expect(d.title).toBe("Yeezus");
		expect(d.details.tracks).toBeUndefined();
	});

	test("artist credits and release choice", () => {
		expect(artistLine([{ name: "JAY‐Z", joinphrase: " & " }, { name: "Kanye West", joinphrase: "" }])).toBe("JAY‐Z & Kanye West");
		expect(artistLine([])).toBeNull();
		expect(
			pickRelease([
				{ id: "boot", status: "Bootleg", date: "2013-01-01" },
				{ id: "jp", status: "Official", date: "2013-07-10", country: "JP" },
				{ id: "us", status: "Official", date: "2013-06-18", country: "US" },
				{ id: "au", status: "Official", date: "2013-06-18", country: "AU" },
			])?.id,
		).toBe("us");
	});

	test("rejects ids that aren't MBIDs without a request", async () => {
		const { ctx, requests } = fakeCtx(mbRoute);
		await expect(createMusicbrainz(ctx).details("not-an-id", "album")).rejects.toBeInstanceOf(SourceError);
		expect(requests).toHaveLength(0);
	});
});
