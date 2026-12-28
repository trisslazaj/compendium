// The keyed adapters (TMDB, IGDB, Hardcover, Last.fm) against hand-made fixtures through a fake SourceHttp.
// No network: every request is answered (or refused) by the route table in each test.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SecretAccount } from "../src/core/secrets";
import { createHardcover, hardcoverKind } from "../src/core/sources/hardcover";
import { createIgdb } from "../src/core/sources/igdb";
import { createLastfm, LASTFM_TAGS } from "../src/core/sources/lastfm";
import { createTmdb, isJapaneseAnimation, parseTmdbId } from "../src/core/sources/tmdb";
import { SourceError, type SourceContext, type SourceRequest } from "../src/core/sources/types";

const FIXTURES = join(import.meta.dir, "..", "fixtures", "sources");

/** Loads a fixture. Array responses are kept under "response" so the file can carry its _note. */
function fixture(path: string): unknown {
	const j = JSON.parse(readFileSync(join(FIXTURES, path), "utf8"));
	return "response" in j ? j.response : j;
}

type Route = (r: SourceRequest) => unknown;

function fakeCtx(route: Route, secrets: Partial<Record<SecretAccount, string>> = {}) {
	const requests: SourceRequest[] = [];
	const stored: Partial<Record<SecretAccount, string>> = { ...secrets };
	const ctx: SourceContext = {
		http: {
			async json<T>(r: SourceRequest) {
				requests.push(r);
				return route(r) as T;
			},
			async text(r: SourceRequest) {
				requests.push(r);
				return JSON.stringify(route(r));
			},
		},
		secret: async (a) => stored[a] ?? null,
		setSecret: async (a, v) => {
			stored[a] = v;
		},
	};
	return { ctx, requests, stored };
}

const notFound = (r: SourceRequest): never => {
	throw new SourceError(r.source, "notfound", `no route for ${r.url}`);
};

describe("TMDB", () => {
	const route: Route = (r) => {
		const u = new URL(r.url);
		if (u.pathname === "/3/search/movie") return fixture("tmdb/search-movie.json");
		if (u.pathname === "/3/search/tv") return fixture("tmdb/search-tv.json");
		if (u.pathname === "/3/movie/603") return fixture("tmdb/movie-603.json");
		if (u.pathname === "/3/tv/1399") return fixture("tmdb/tv-1399.json");
		if (u.pathname === "/3/genre/tv/list") return fixture("tmdb/genres-tv.json");
		if (u.pathname === "/3/genre/movie/list") return fixture("tmdb/genres-movie.json");
		if (u.pathname.startsWith("/3/trending/tv") || u.pathname === "/3/discover/tv") return fixture("tmdb/search-tv.json");
		if (u.pathname === "/3/configuration") return { images: {} };
		return notFound(r);
	};

	test("search namespaces ids, sends the token as Bearer and hides Japanese animation from shows", async () => {
		const { ctx, requests } = fakeCtx(route, { tmdb_token: "Bearer tok-123" });
		const tmdb = createTmdb(ctx);
		const hits = await tmdb.search("matrix", ["movie", "show"]);
		const ids = hits.map((h) => h.sourceId);
		expect(ids).toContain("movie:603");
		expect(ids).toContain("tv:1399");
		expect(ids).toContain("tv:94605"); // Arcane: animation, but not Japanese
		expect(ids).not.toContain("tv:1429"); // Attack on Titan: Kitsu covers it
		expect(ids).toContain("movie:129"); // the filter is for shows only
		expect(ids.slice(0, 2)).toEqual(["movie:603", "tv:1399"]); // interleaved
		const matrix = hits.find((h) => h.sourceId === "movie:603")!;
		expect(matrix).toMatchObject({ source: "tmdb", kind: "movie", title: "The Matrix", year: 1999, subtitle: "Movie · 1999" });
		expect(matrix.coverUrl).toBe("https://image.tmdb.org/t/p/w500/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg");
		expect(matrix.thumbUrl).toBe("https://image.tmdb.org/t/p/w342/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg");
		expect(hits.find((h) => h.sourceId === "movie:604")!.coverUrl).toBeNull();
		expect(hits.find((h) => h.sourceId === "movie:129")!.altTitles).toEqual(["千と千尋の神隠し"]);
		expect(hits.find((h) => h.sourceId === "tv:1399")!.subtitle).toBe("TV series · 2011");
		expect(requests[0]!.headers!.Authorization).toBe("Bearer tok-123");
		expect(requests.every((r) => r.cache === "search")).toBe(true);
	});

	test("search only asks for the kinds in scope", async () => {
		const { ctx, requests } = fakeCtx(route, { tmdb_token: "t" });
		const hits = await createTmdb(ctx).search("thrones", ["show"]);
		expect(requests.map((r) => new URL(r.url).pathname)).toEqual(["/3/search/tv"]);
		expect(hits.every((h) => h.kind === "show" && h.sourceId.startsWith("tv:"))).toBe(true);
	});

	test("a missing token is an auth error", async () => {
		const { ctx } = fakeCtx(route);
		await expect(createTmdb(ctx).search("x", ["movie"])).rejects.toMatchObject({ kind: "auth" });
	});

	test("movie details: directors, top 15 cast, runtime, status, imdb id", async () => {
		const { ctx, requests } = fakeCtx(route, { tmdb_token: "t" });
		const d = await createTmdb(ctx).details("movie:603", "movie");
		expect(new URL(requests[0]!.url).searchParams.get("append_to_response")).toBe("credits");
		expect(requests[0]!.cache).toBe("details");
		expect(d).toMatchObject({ source: "tmdb", sourceId: "movie:603", kind: "movie", unit: "none", releaseStatus: "finished", releaseDate: "1999-03-31", country: "US" });
		expect(d.creators).toEqual([
			{ name: "Lana Wachowski", role: "Director" },
			{ name: "Lilly Wachowski", role: "Director" },
		]);
		expect(d.details.cast).toHaveLength(15);
		expect(d.details.cast![0]).toEqual({ name: "Keanu Reeves", character: "Thomas A. Anderson / Neo" });
		expect(d.details.runtime_minutes).toBe(136);
		expect(d.genres).toEqual(["Action", "Science Fiction"]);
		expect(d.synopsis).toStartWith("Set in the 22nd century, The Matrix tells");
		expect(d.externalIds).toEqual([{ source: "imdb", id: "tt0133093" }]);
		expect(d.sourceUrl).toBe("https://www.themoviedb.org/movie/603");
		expect(d.seasonEpisodes).toBeNull();
	});

	test("show details: creators, seasons without specials, network, ended", async () => {
		const { ctx } = fakeCtx(route, { tmdb_token: "t" });
		const d = await createTmdb(ctx).details("tv:1399", "show");
		expect(d).toMatchObject({ kind: "show", unit: "episode", releaseStatus: "finished", title: "Game of Thrones", year: 2011 });
		expect(d.seasonEpisodes).toEqual([10, 10, 10, 10, 10, 10, 7, 6]);
		expect(d.totalUnits).toBe(73);
		expect(d.creators.map((c) => c.role)).toEqual(["Creator", "Creator"]);
		expect(d.details.network).toBe("HBO");
		expect(d.details.runtime_minutes).toBe(60);
		expect(d.details.cast!.map((c) => c.name)).toEqual(["Kit Harington", "Emilia Clarke", "Peter Dinklage"]);
		expect(d.details.cast![2]).toEqual({ name: "Peter Dinklage" });
		expect(d.externalIds).toEqual([
			{ source: "imdb", id: "tt0944947" },
			{ source: "tvdb", id: "121361" },
		]);
	});

	test("ids: namespaced, bare numbers fall back to the kind, junk is refused", () => {
		expect(parseTmdbId("tv:1399", "movie")).toEqual({ type: "tv", id: 1399 });
		expect(parseTmdbId("603", "movie")).toEqual({ type: "movie", id: 603 });
		expect(parseTmdbId("1399", "show")).toEqual({ type: "tv", id: 1399 });
		expect(() => parseTmdbId("tv:abc", "show")).toThrow(SourceError);
		expect(isJapaneseAnimation({ genre_ids: [16], original_language: "ja" })).toBe(true);
		expect(isJapaneseAnimation({ genre_ids: [16], original_language: "en" })).toBe(false);
		expect(isJapaneseAnimation({ genre_ids: [18], original_language: "ja" })).toBe(false);
	});

	test("browse: trending, top rated floor, genre and year filters, paging", async () => {
		const { ctx, requests } = fakeCtx(route, { tmdb_token: "t" });
		const tmdb = createTmdb(ctx);
		const trending = await tmdb.browse!({ kinds: ["show"], sort: "trending", page: 1 });
		expect(new URL(requests.at(-1)!.url).pathname).toBe("/3/trending/tv/week");
		expect(trending.hits.map((h) => h.sourceId)).toEqual(["tv:1399", "tv:94605"]);
		expect(trending.hasMore).toBe(true);
		expect(requests.at(-1)!.cache).toBe("browse");

		await tmdb.browse!({ kinds: ["show"], sort: "top_rated", genre: "Drama", yearFrom: 2010, yearTo: 2015, page: 2 });
		const u = new URL(requests.at(-1)!.url);
		expect(u.pathname).toBe("/3/discover/tv");
		expect(u.searchParams.get("sort_by")).toBe("vote_average.desc");
		expect(u.searchParams.get("vote_count.gte")).toBe("200");
		expect(u.searchParams.get("with_genres")).toBe("18");
		expect(u.searchParams.get("first_air_date.gte")).toBe("2010-01-01");
		expect(u.searchParams.get("first_air_date.lte")).toBe("2015-12-31");
		expect(u.searchParams.get("page")).toBe("2");

		// Trending can't filter, so a genre switches it to discover by popularity.
		await tmdb.browse!({ kinds: ["show"], sort: "trending", genre: "Comedy", page: 1 });
		const t = new URL(requests.at(-1)!.url);
		expect(t.pathname).toBe("/3/discover/tv");
		expect(t.searchParams.get("sort_by")).toBe("popularity.desc");

		await tmdb.browse!({ kinds: ["show"], sort: "new", page: 1 });
		const n = new URL(requests.at(-1)!.url);
		expect(n.searchParams.get("sort_by")).toBe("first_air_date.desc");
		expect(n.searchParams.get("first_air_date.lte")).toBe(new Date().toISOString().slice(0, 10));

		const none = await tmdb.browse!({ kinds: ["show"], sort: "popular", genre: "Not A Genre", page: 1 });
		expect(none).toEqual({ hits: [], hasMore: false });
	});

	test("genres come from the genre lists; test() hits /configuration uncached", async () => {
		const { ctx, requests } = fakeCtx(route, { tmdb_token: "t" });
		const tmdb = createTmdb(ctx);
		expect(await tmdb.genres!(["movie"])).toEqual(["Action", "Animation", "Comedy", "Drama", "Science Fiction"]);
		expect(await tmdb.genres!(["show"])).toContain("Sci-Fi & Fantasy");
		await tmdb.test!();
		expect(requests.at(-1)).toMatchObject({ cache: "none" });
		expect(new URL(requests.at(-1)!.url).pathname).toBe("/3/configuration");
	});
});

describe("a source's series", () => {
	test("TMDB: a movie's collection by release, with what's not out marked extra; shows have none", async () => {
		const { ctx } = fakeCtx(
			(r) => {
				const path = new URL(r.url).pathname;
				if (path === "/3/movie/603") return { id: 603, title: "The Matrix", belongs_to_collection: { id: 2344, name: "The Matrix Collection" } };
				if (path === "/3/movie/13") return { id: 13, title: "Forrest Gump", belongs_to_collection: null };
				if (path === "/3/collection/2344")
					return { id: 2344, name: "The Matrix Collection", parts: [{ id: 9, title: "The Matrix 5" }, { id: 604, title: "The Matrix Reloaded", release_date: "2003-05-15" }, { id: 603, title: "The Matrix", release_date: "1999-03-31" }] };
				return notFound(r);
			},
			{ tmdb_token: "t" },
		);
		const found = await createTmdb(ctx).series!(["movie:603", "movie:13", "tv:1399"]);
		expect([...found.keys()]).toEqual(["movie:603"]);
		const s = found.get("movie:603")!;
		expect(s).toMatchObject({ id: "2344", name: "The Matrix" });
		expect(s.titles.map((t) => [t.hit.title, t.extra])).toEqual([["The Matrix", false], ["The Matrix Reloaded", false], ["The Matrix 5", true]]);
	});

	test("IGDB: the biggest collection in order, editions with their game, and hardly rated spin-offs as extras", async () => {
		const at = (year: number) => Date.UTC(year, 0, 1) / 1000;
		const { ctx } = fakeCtx(
			(r) => {
				if (r.url.startsWith("https://id.twitch.tv/")) return fixture("igdb/token.json");
				if (r.body?.includes("where id = (1,7)"))
					return [
						{ id: 1, collections: [{ id: 50, name: "Small", games: [1, 2] }, { id: 40, name: "Metal", games: [1, 2, 3, 4, 5] }] },
						{ id: 7, collections: [{ id: 60, name: "Alone", games: [7] }] },
					];
				if (r.body?.includes("where collections = (40)"))
					return [
						{ id: 3, name: "Metal 2 HD", game_type: 9, parent_game: 2, first_release_date: at(2011), total_rating_count: 300 },
						{ id: 2, name: "Metal 2", game_type: 0, first_release_date: at(2001), total_rating_count: 900 },
						{ id: 1, name: "Metal", game_type: 0, first_release_date: at(1998), total_rating_count: 1000 },
						{ id: 4, name: "Metal Pinball", game_type: 0, first_release_date: at(1999), total_rating_count: 3 },
						{ id: 5, name: "Metal 3", game_type: 0, first_release_date: at(2030), total_rating_count: 0 },
					];
				return notFound(r);
			},
			{ igdb_client_id: "cid", igdb_client_secret: "csecret" },
		);
		const found = await createIgdb(ctx, { now: () => Date.UTC(2026, 10, 6) }).series!(["1", "7"]);
		expect([...found.keys()]).toEqual(["1"]);
		expect(found.get("1")!.name).toBe("Metal");
		expect(found.get("1")!.titles.map((t) => [t.hit.title, !!t.extra, t.editionOf])).toEqual([
			["Metal", false, undefined],
			["Metal Pinball", true, undefined],
			["Metal 2", false, undefined],
			["Metal 2 HD", true, "2"],
			["Metal 3", true, undefined],
		]);
	});

	test("Hardcover: the longest whole series by the same author, with the trilogies it's made of", async () => {
		const series = (id: number, name: string, books: unknown[]) => ({ featured: false, series: { id, name, book_series: books.map((book, i) => ({ position: i + 1, book })) } });
		const book = (id: number, users = 1000, by = 1) => ({
			id,
			title: `Book ${id}`,
			release_date: "1995-01-01",
			release_year: 1995,
			users_count: users,
			canonical_id: null,
			compilation: false,
			book_category_id: 1,
			cached_image: null,
			cached_contributors: [],
			contributions: [{ author_id: by }],
			book_series: [
				{ position: id, series: { id: 1, name: "Everything" } },
				{ position: id <= 3 ? id : id - 3, series: id <= 3 ? { id: 2, name: "First Trilogy" } : { id: 3, name: "Second Trilogy" } },
			],
		});
		const six = [1, 2, 3, 4, 5, 6].map((n) => book(n));
		const { ctx, requests } = fakeCtx(
			() => ({
				data: {
					books: [
						{
							id: 1,
							contributions: [{ author_id: 1 }],
							book_series: [
								series(2, "First Trilogy", six.slice(0, 3)),
								// With a stray at the end that hardly anyone has.
								series(1, "Everything", [...six, book(99, 2)]),
								// Longer, but a publisher's list of other people's books.
								series(9, "Classics", [book(1), ...[21, 22, 23, 24, 25, 26, 27].map((n) => book(n, 1000, n))]),
							],
						},
						{ id: 8, contributions: [{ author_id: 1 }], book_series: [] },
					],
				},
			}),
			{ hardcover_token: "t" },
		);
		const found = await createHardcover(ctx).series!(["1", "8", "not-a-number"]);
		expect(JSON.parse(requests[0]!.body!).variables).toEqual({ ids: [1, 8] });
		expect([...found.keys()]).toEqual(["1"]);
		expect(found.get("1")!.name).toBe("Everything");
		expect(found.get("1")!.titles.map((t) => [t.hit.sourceId, t.set])).toEqual([1, 2, 3, 4, 5, 6].map((n) => [String(n), n <= 3 ? "First Trilogy" : "Second Trilogy"]));
	});
});

describe("IGDB", () => {
	const DAY = 24 * 60 * 60 * 1000;
	const T0 = Date.UTC(2026, 10, 6);

	function igdbRoute(opts: { rejectTokens?: Set<string>; tokens?: string[] } = {}) {
		let exchanges = 0;
		const route: Route = (r) => {
			if (r.url.startsWith("https://id.twitch.tv/oauth2/token")) {
				const t = opts.tokens?.[exchanges] ?? `tok-${exchanges + 1}`;
				exchanges++;
				return { ...(fixture("igdb/token.json") as object), access_token: t };
			}
			const bearer = r.headers?.Authorization?.replace("Bearer ", "") ?? "";
			if (opts.rejectTokens?.has(bearer)) throw new SourceError("igdb", "auth", "401");
			if (r.url === "https://api.igdb.com/v4/genres") return fixture("igdb/genres.json");
			if (r.url === "https://api.igdb.com/v4/games") {
				if (r.body?.includes("where id = 119133")) return fixture("igdb/game-details.json");
				if (r.body?.includes("where id =")) return [];
				return fixture("igdb/games-search.json");
			}
			return notFound(r);
		};
		return { route, exchanges: () => exchanges };
	}

	const keys = { igdb_client_id: "cid", igdb_client_secret: "csecret" };

	test("exchanges credentials once, stores token|expiry and sends Client-ID + Bearer", async () => {
		const r = igdbRoute();
		const { ctx, requests, stored } = fakeCtx(r.route, keys);
		const igdb = createIgdb(ctx, { now: () => T0 });
		const [a, b] = await Promise.all([igdb.search("elden ring", ["game"]), igdb.search("elden", ["game"])]);
		expect(a.length).toBe(2);
		expect(b.length).toBe(2);
		expect(r.exchanges()).toBe(1); // concurrent calls share one exchange
		const token = requests.find((q) => q.url.includes("id.twitch.tv"))!;
		expect(token.method).toBe("POST");
		expect(token.cache).toBe("none");
		const qs = new URL(token.url).searchParams;
		expect(qs.get("client_id")).toBe("cid");
		expect(qs.get("client_secret")).toBe("csecret");
		expect(qs.get("grant_type")).toBe("client_credentials");
		expect(stored.igdb_access_token).toBe(`tok-1|${T0 + 5184000 * 1000}`);
		const games = requests.find((q) => q.url.endsWith("/v4/games") && String(q.body).includes('search "elden ring";'))!;
		expect(games.headers).toMatchObject({ "Client-ID": "cid", Authorization: "Bearer tok-1" });
		expect(games.body).toContain("where game_type = (0,1,2,4,8,9,10,11) & version_parent = null; limit 30;");
		// Alongside the text search, an exact-name lookup (IGDB's search misses some exact titles).
		const named = requests.find((q) => q.url.endsWith("/v4/games") && String(q.body).includes('where name ~ "elden ring"'))!;
		expect(named.body).toContain("sort total_rating_count desc; limit 5;");
	});

	test("hits: covers at cover_big_2x / cover_small_2x, developer and publisher, short subtitle", async () => {
		const { ctx } = fakeCtx(igdbRoute().route, keys);
		const [elden, night] = await createIgdb(ctx, { now: () => T0 }).search('elden "ring"', ["game"]);
		expect(elden).toMatchObject({ source: "igdb", sourceId: "119133", kind: "game", title: "Elden Ring", year: 2022 });
		expect(elden!.coverUrl).toBe("https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co4jni.jpg");
		expect(elden!.thumbUrl).toBe("https://images.igdb.com/igdb/image/upload/t_cover_small_2x/co4jni.jpg");
		expect(elden!.creators).toEqual([
			{ name: "FromSoftware", role: "Developer" },
			{ name: "Bandai Namco Entertainment", role: "Publisher" },
		]);
		expect(elden!.subtitle).toBe("2022 · PC, PS5, Series X|S");
		expect(night!.coverUrl).toBeNull();
		expect(night!.subtitle).toBe("2025 · PC (Microsoft Windows)");
	});

	test("reuses a stored token with time left, refreshes one with under a day left", async () => {
		const r1 = igdbRoute();
		const fresh = fakeCtx(r1.route, { ...keys, igdb_access_token: `stored|${T0 + 30 * DAY}` });
		await createIgdb(fresh.ctx, { now: () => T0 }).search("x", ["game"]);
		expect(r1.exchanges()).toBe(0);
		expect(fresh.requests[0]!.headers!.Authorization).toBe("Bearer stored");

		const r2 = igdbRoute();
		const stale = fakeCtx(r2.route, { ...keys, igdb_access_token: `old|${T0 + DAY / 2}` });
		await createIgdb(stale.ctx, { now: () => T0 }).search("x", ["game"]);
		expect(r2.exchanges()).toBe(1);
		expect(stale.stored.igdb_access_token).toStartWith("tok-1|");

		// An in-memory token ages too.
		let now = T0;
		const r3 = igdbRoute();
		const aging = fakeCtx(r3.route, keys);
		const igdb = createIgdb(aging.ctx, { now: () => now });
		await igdb.search("x", ["game"]);
		now += 59 * DAY + DAY / 2; // 60-day token, half a day left
		await igdb.search("y", ["game"]);
		expect(r3.exchanges()).toBe(2);
	});

	test("retries once with a new token on an auth error", async () => {
		const r = igdbRoute({ rejectTokens: new Set(["revoked"]) });
		const { ctx, stored } = fakeCtx(r.route, { ...keys, igdb_access_token: `revoked|${T0 + 30 * DAY}` });
		const hits = await createIgdb(ctx, { now: () => T0 }).search("x", ["game"]);
		expect(hits.length).toBe(2);
		expect(r.exchanges()).toBe(1);
		expect(stored.igdb_access_token).toStartWith("tok-1|");

		// If the new token is refused too, the auth error comes through: no endless loop.
		const bad = igdbRoute({ rejectTokens: new Set(["revoked", "tok-1"]) });
		const b = fakeCtx(bad.route, { ...keys, igdb_access_token: `revoked|${T0 + 30 * DAY}` });
		await expect(createIgdb(b.ctx, { now: () => T0 }).search("x", ["game"])).rejects.toMatchObject({ kind: "auth" });
		expect(bad.exchanges()).toBe(1);
	});

	test("missing keys and refused credentials are auth errors", async () => {
		const { ctx } = fakeCtx(igdbRoute().route);
		await expect(createIgdb(ctx).search("x", ["game"])).rejects.toMatchObject({ kind: "auth" });
		const refuse = fakeCtx((r) => {
			throw new SourceError("igdb", "bad_response", `400 ${r.url}`);
		}, keys);
		await expect(createIgdb(refuse.ctx).search("x", ["game"])).rejects.toThrow("Twitch didn't accept the client ID and secret.");
	});

	test("details: platforms, genres, themes as tags, dates, deduped companies", async () => {
		const { ctx } = fakeCtx(igdbRoute().route, keys);
		const igdb = createIgdb(ctx, { now: () => T0 });
		const d = await igdb.details("119133", "game");
		expect(d).toMatchObject({ sourceId: "119133", unit: "none", releaseDate: "2022-02-25", releaseStatus: "finished", sourceUrl: "https://www.igdb.com/games/elden-ring" });
		expect(d.details.platforms).toEqual(["PC", "PS5"]);
		expect(d.genres).toEqual(["Role-playing (RPG)", "Adventure"]);
		expect(d.tags).toEqual(["Action", "Fantasy", "Open world"]);
		expect(d.altTitles).toEqual(["ER", "エルデンリング"]);
		expect(d.synopsis).toContain("Elden Ring & become");
		expect(d.creators).toEqual([
			{ name: "FromSoftware", role: "Developer" },
			{ name: "Bandai Namco Entertainment", role: "Publisher" },
			{ name: "FromSoftware", role: "Publisher" },
		]);
		await expect(igdb.details("1", "game")).rejects.toMatchObject({ kind: "notfound" });
		await expect(igdb.details("1; fields *", "game")).rejects.toMatchObject({ kind: "notfound" });
	});

	test("browse: popular/top_rated floors, new window, genre ids, offset paging", async () => {
		const { ctx, requests } = fakeCtx(igdbRoute().route, keys);
		const igdb = createIgdb(ctx, { now: () => T0 });
		expect(igdb.browseSorts).toEqual(["popular", "top_rated", "new"]);
		const res = await igdb.browse!({ kinds: ["game"], sort: "top_rated", genre: "Shooter", yearFrom: 2020, page: 3 });
		expect(res.hasMore).toBe(false);
		const body = requests.at(-1)!.body!;
		expect(body).toContain("total_rating_count > 50");
		expect(body).toContain("sort total_rating desc;");
		expect(body).toContain("genres = (5)");
		expect(body).toContain(`first_release_date >= ${Date.UTC(2020, 0, 1) / 1000}`);
		expect(body).toContain("offset 60;");
		await igdb.browse!({ kinds: ["game"], sort: "new", page: 1 });
		const nb = requests.at(-1)!.body!;
		expect(nb).toContain(`first_release_date > ${T0 / 1000 - 90 * 86400}`);
		expect(nb).toContain("sort hypes desc;");
		expect(await igdb.genres!(["game"])).toEqual(["Adventure", "Shooter", "Role-playing (RPG)"]);
	});
});

describe("Hardcover", () => {
	const route: Route = (r) => {
		const body = JSON.parse(r.body ?? "{}");
		if (body.query.includes("books_by_pk")) {
			const d = fixture("hardcover/book-details.json") as { data: { books_by_pk: Record<string, unknown> } };
			if (body.variables.id === 379631) return d;
			if (body.variables.id === 10) return { data: { books_by_pk: { ...d.data.books_by_pk, id: 10, book_category_id: 10 } } };
			return { data: { books_by_pk: null } };
		}
		if (body.query.includes("search(")) return fixture("hardcover/search.json");
		return notFound(r);
	};

	test("search: strips a pasted Bearer prefix, reads Typesense documents", async () => {
		const { ctx, requests } = fakeCtx(route, { hardcover_token: "Bearer hc-tok" });
		const hits = await createHardcover(ctx).search("red rising", ["book", "comic"]);
		expect(requests[0]!.headers!.Authorization).toBe("Bearer hc-tok");
		expect(requests[0]!.method).toBe("POST");
		expect(requests[0]!.url).toBe("https://api.hardcover.app/v1/graphql");
		const body = JSON.parse(requests[0]!.body!);
		expect(body.variables).toEqual({ q: "red rising", perPage: 10 });
		expect(body.query).toContain('query_type: "Book"');
		expect(hits.map((h) => h.sourceId)).toEqual(["379631", "554106", "700001"]);
		expect(hits[0]).toMatchObject({ source: "hardcover", kind: "book", kindFrom: "source", title: "Red Rising", year: 2014, subtitle: "Book · 2014" });
		expect(hits[0]!.coverUrl).toBe("https://assets.hardcover.app/edition/30574087/red-rising.jpg");
		expect(hits[0]!.creators).toEqual([{ name: "Pierce Brown", role: "Author" }]);
		expect(hits[1]).toMatchObject({ kind: "comic", kindFrom: "source", subtitle: "Comic · 2012" });
		expect(hits[2]).toMatchObject({ coverUrl: null, year: null, subtitle: "Book" });
	});

	test("a search scoped to one kind guesses that kind when the category is generic", async () => {
		const { ctx } = fakeCtx(route, { hardcover_token: "t" });
		const hits = await createHardcover(ctx).search("x", ["web_novel"]);
		expect(hits[0]).toMatchObject({ kind: "web_novel", kindFrom: "heuristic" });
		expect(hits[1]).toMatchObject({ kind: "comic", kindFrom: "source" }); // a real category still wins
	});

	test("kind mapping from book_category_id", () => {
		expect(hardcoverKind(4)).toBe("comic");
		expect(hardcoverKind(9)).toBe("web_novel");
		expect(hardcoverKind(10)).toBe("light_novel");
		expect(hardcoverKind(1)).toBe("book");
		expect(hardcoverKind(7)).toBe("book");
		expect(hardcoverKind(null)).toBe("book");
	});

	test("details: tags by category, colour, contributors without narrators or translators", async () => {
		const { ctx } = fakeCtx(route, { hardcover_token: "t" });
		const hc = createHardcover(ctx);
		const d = await hc.details("379631", "book");
		expect(d).toMatchObject({ kind: "book", unit: "none", releaseDate: "2014-01-28", releaseStatus: "finished", coverColor: "#7a1f1a", sourceUrl: "https://hardcover.app/books/red-rising" });
		expect(d.genres).toEqual(["Science fiction", "Dystopian"]);
		expect(d.tags).toEqual(["Space", "Mars"]);
		expect(d.creators).toEqual([
			{ name: "Pierce Brown", role: "Author" },
			{ name: "Jane Artist", role: "Illustrator" },
		]);
		expect(d.details.pages).toBe(382);
		expect(d.synopsis).toBe("The Earth is dying. Darrow is a Red, a miner in the depths of Mars.\n\nBreak the chains.");

		const ln = await hc.details("10", "book");
		expect(ln).toMatchObject({ kind: "light_novel", unit: "volume", subtitle: "Light novel · 2014" });
		await expect(hc.details("99", "book")).rejects.toMatchObject({ kind: "notfound" });
	});

	test("GraphQL errors on a 200 become source errors", async () => {
		const expired = fakeCtx(() => ({ errors: [{ message: "Could not verify JWT: JWTExpired", extensions: { code: "invalid-jwt" } }] }), { hardcover_token: "t" });
		await expect(createHardcover(expired.ctx).search("x", ["book"])).rejects.toMatchObject({ kind: "auth" });
		const other = fakeCtx(() => ({ errors: [{ message: "field 'nope' not found" }] }), { hardcover_token: "t" });
		await expect(createHardcover(other.ctx).search("x", ["book"])).rejects.toMatchObject({ kind: "bad_response" });
		const none = fakeCtx(route);
		await expect(createHardcover(none.ctx).search("x", ["book"])).rejects.toMatchObject({ kind: "auth" });
	});

	test("test() is a one-result uncached search", async () => {
		const { ctx, requests } = fakeCtx(route, { hardcover_token: "t" });
		await createHardcover(ctx).test!();
		expect(requests[0]!.cache).toBe("none");
		expect(JSON.parse(requests[0]!.body!).variables.perPage).toBe(1);
	});
});

describe("Last.fm", () => {
	const YEEZUS = "2ad4bd1f-1d58-4a9f-a4f0-7e2b1f0d6a0e";
	const route: Route = (r) => {
		const u = new URL(r.url);
		if (u.host === "ws.audioscrobbler.com") return u.searchParams.get("tag") === "slow" ? fixture("lastfm/error-29.json") : fixture("lastfm/topalbums.json");
		if (u.pathname === `/ws/2/release/${YEEZUS}`) return fixture("lastfm/musicbrainz-release.json");
		if (u.pathname.startsWith("/ws/2/release/")) throw new SourceError("musicbrainz", "notfound", "404");
		if (u.pathname === "/ws/2/release-group") return { "release-groups": [{ id: "aaaaaaaa-1111-4222-8333-444444444444", title: "To Pimp a Butterfly", "first-release-date": "2015-03-15", "artist-credit": [{ name: "Kendrick Lamar" }] }] };
		return notFound(r);
	};

	test("browse: albums with an mbid only, covers from the Cover Art Archive, deduped", async () => {
		const { ctx, requests } = fakeCtx(route, { lastfm_api_key: "lf-key" });
		const lf = createLastfm(ctx);
		const res = await lf.browse!({ kinds: ["album"], sort: "popular", tag: "hip-hop", page: 1 });
		const u = new URL(requests[0]!.url);
		expect(u.searchParams.get("method")).toBe("tag.gettopalbums");
		expect(u.searchParams.get("tag")).toBe("hip-hop");
		expect(u.searchParams.get("api_key")).toBe("lf-key");
		expect(u.searchParams.get("format")).toBe("json");
		expect(requests[0]!.cache).toBe("browse");
		expect(res.hasMore).toBe(true);
		expect(res.hits.map((h) => h.sourceId)).toEqual([YEEZUS, "8e5d6d2b-6a8c-4d5e-9e8f-0a1b2c3d4e5f"]);
		expect(res.hits[0]).toMatchObject({ source: "lastfm", kind: "album", title: "Yeezus", creators: [{ name: "Kanye West", role: "Artist" }] });
		expect(res.hits[0]!.coverUrl).toBe(`https://coverartarchive.org/release/${YEEZUS}/front-500`);
		expect(res.hits[0]!.thumbUrl).toBe(`https://coverartarchive.org/release/${YEEZUS}/front-250`);
		expect(res.hits.every((h) => !h.coverUrl!.includes("last.fm") && !h.coverUrl!.includes("lastfm"))).toBe(true);
		// The genre picker's value works too.
		await lf.browse!({ kinds: ["album"], sort: "popular", genre: "Jazz", page: 2 });
		expect(new URL(requests.at(-1)!.url).searchParams.get("tag")).toBe("jazz");
		expect(new URL(requests.at(-1)!.url).searchParams.get("page")).toBe("2");
	});

	test("details resolves the release to its MusicBrainz release-group", async () => {
		const { ctx, requests } = fakeCtx(route, { lastfm_api_key: "k" });
		const d = await createLastfm(ctx).details(YEEZUS, "album");
		const mb = requests.at(-1)!;
		expect(mb.source).toBe("musicbrainz");
		expect(mb.url).toBe(`https://musicbrainz.org/ws/2/release/${YEEZUS}?inc=release-groups+artist-credits&fmt=json`);
		expect(d).toMatchObject({
			source: "musicbrainz",
			sourceId: "6f8e5a0c-3b2d-4c1e-9f0a-1b2c3d4e5f60",
			kind: "album",
			title: "Yeezus",
			year: 2013,
			unit: "none",
			releaseDate: "2013-06-18",
			releaseStatus: "finished",
			country: null, // XW is "worldwide", not a country
			sourceUrl: "https://musicbrainz.org/release-group/6f8e5a0c-3b2d-4c1e-9f0a-1b2c3d4e5f60",
		});
		expect(d.creators).toEqual([{ name: "Ye", role: "Artist" }]);
		expect(d.coverUrl).toBe(`https://coverartarchive.org/release/${YEEZUS}/front-500`);
		expect(d.externalIds).toEqual([{ source: "lastfm", id: YEEZUS }]);
	});

	test("a stale mbid falls back to an artist + title search", async () => {
		const { ctx, requests } = fakeCtx(route, { lastfm_api_key: "k" });
		const lf = createLastfm(ctx);
		await lf.browse!({ kinds: ["album"], sort: "popular", page: 1 });
		const d = await lf.details("8e5d6d2b-6a8c-4d5e-9e8f-0a1b2c3d4e5f", "album");
		const q = new URL(requests.at(-1)!.url).searchParams.get("query");
		expect(q).toBe('releasegroup:"To Pimp a Butterfly" AND artist:"Kendrick Lamar" AND primarytype:album');
		expect(d).toMatchObject({ source: "musicbrainz", sourceId: "aaaaaaaa-1111-4222-8333-444444444444", year: 2015 });
		expect(d.coverUrl).toBe("https://coverartarchive.org/release-group/aaaaaaaa-1111-4222-8333-444444444444/front-500");
		// Never seen in a browse: nothing to search by.
		await expect(createLastfm(ctx).details("bbbbbbbb-1111-4222-8333-444444444444", "album")).rejects.toMatchObject({ kind: "notfound" });
	});

	test("error 29 on a 200 is throttling, not an empty page", async () => {
		const { ctx } = fakeCtx(route, { lastfm_api_key: "k" });
		await expect(createLastfm(ctx).browse!({ kinds: ["album"], sort: "popular", tag: "slow", page: 1 })).rejects.toMatchObject({ kind: "throttled" });
		const badKey = fakeCtx(() => ({ error: 10, message: "Invalid API key" }), { lastfm_api_key: "k" });
		await expect(createLastfm(badKey.ctx).test!()).rejects.toMatchObject({ kind: "auth" });
		const noTag = fakeCtx(() => ({ error: 6, message: "Tag not found" }), { lastfm_api_key: "k" });
		expect(await createLastfm(noTag.ctx).browse!({ kinds: ["album"], sort: "popular", tag: "zzz", page: 1 })).toEqual({ hits: [], hasMore: false });
	});

	test("search is empty, genres are the curated tags, test() asks for one album", async () => {
		const { ctx, requests } = fakeCtx(route, { lastfm_api_key: "k" });
		const lf = createLastfm(ctx);
		expect(await lf.search("yeezus", ["album"])).toEqual([]);
		expect(requests).toHaveLength(0);
		expect(await lf.genres!(["album"])).toEqual(LASTFM_TAGS);
		expect(LASTFM_TAGS).toContain("r&b");
		await lf.test!();
		expect(new URL(requests[0]!.url).searchParams.get("limit")).toBe("1");
		expect(requests[0]!.cache).toBe("none");
	});
});
