// IGDB: games. Auth is a Twitch app (client ID + secret) exchanged for an app access token that lasts
// about 60 days. Queries are Apicalypse bodies POSTed to api.igdb.com. See docs/SPEC.md, "IGDB: games".
import type { Creator } from "../../shared/rpc";
import {
	hit,
	plainText,
	SourceError,
	type CacheKind,
	type CallOpts,
	type CatalogHit,
	type SourceAdapter,
	type SourceContext,
	type SourceDetails,
	type SourceSeries,
} from "./types";

const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const API = "https://api.igdb.com/v4";
const IMG = "https://images.igdb.com/igdb/image/upload";
const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE = 30;

/** game_type ids: main game, remake, remaster, expanded game, port. DLC, bundles, mods and episodes are left out. */
const GAME_TYPES = "(0,8,9,10,11)";
/** Collector's, Deluxe and GOTY editions point at the base game through version_parent; only the base game is listed. */
const BASE_GAMES = `game_type = ${GAME_TYPES} & version_parent = null`;
const TYPE_LABEL: Record<number, string> = { 1: "DLC", 2: "Expansion", 4: "Standalone expansion", 8: "Remake", 9: "Remaster", 10: "Expanded", 11: "Port" };
/** Search also finds DLC and expansions (people log Phantom Liberty or Separate Ways), listed after the games. */
const SEARCH_TYPES = "(0,1,2,4,8,9,10,11)";
const ADD_ON = new Set([1, 2, 4]);

const HIT_FIELDS =
	"name, first_release_date, cover.image_id, websites.url, game_type, platforms.abbreviation, platforms.name, " +
	"involved_companies.company.name, involved_companies.developer, involved_companies.publisher";
const DETAIL_FIELDS = `${HIT_FIELDS}, genres.name, themes.name, summary, url, total_rating_count, alternative_names.name`;

interface IgdbGame {
	id: number;
	name?: string;
	first_release_date?: number; // unix seconds
	cover?: { image_id?: string };
	websites?: { url?: string }[];
	game_type?: number;
	platforms?: { abbreviation?: string; name?: string }[];
	involved_companies?: { company?: { name?: string }; developer?: boolean; publisher?: boolean }[];
	genres?: { name: string }[];
	themes?: { name: string }[];
	summary?: string;
	url?: string;
	alternative_names?: { name: string }[];
	total_rating_count?: number;
	parent_game?: number;
	collections?: { id: number; name?: string; games?: number[] }[];
}

/** Remasters, expanded games and ports: the same game again. A remake is a game of its own. */
const EDITIONS = new Set([9, 10, 11]);

/**
 * A series as its games in order. IGDB lists everything that ever carried the name, so spin-offs hardly
 * anyone rated (fewer than 1 in 50 of the most-rated one's) and games that aren't out only count if you have them.
 */
function toSeries(id: number, name: string, games: IgdbGame[], now: number): SourceSeries {
	const byId = new Map(games.map((g) => [g.id, g]));
	const root = (g: IgdbGame): IgdbGame => {
		let at = g;
		for (let i = 0; i < 5 && EDITIONS.has(at.game_type ?? 0) && at.parent_game && byId.has(at.parent_game); i++) at = byId.get(at.parent_game)!;
		return at;
	};
	const rated = (g: IgdbGame) => g.total_rating_count ?? 0;
	const floor = Math.max(5, Math.max(0, ...games.map(rated)) / 50);
	const out = (g: IgdbGame) => !!g.first_release_date && g.first_release_date * 1000 <= now;
	const when = (g: IgdbGame) => root(g).first_release_date ?? Infinity;
	return {
		id: String(id),
		name,
		titles: [...games]
			.sort((a, b) => when(a) - when(b) || a.id - b.id)
			.map((g) => {
				const of = root(g);
				return { hit: toHit(g), extra: EDITIONS.has(g.game_type ?? 0) || !out(g) || rated(g) < floor, ...(of !== g && { editionOf: String(of.id) }) };
			}),
	};
}

/** Strips characters that would break out of an Apicalypse string. */
const quote = (s: string) => `"${s.replace(/["\\]/g, " ").trim()}"`;

const cover = (id: string | undefined, size: "t_cover_big_2x" | "t_cover_small_2x") => (id ? `${IMG}/${size}/${id}.jpg` : null);

const isoDate = (unix: number | undefined) => (unix ? new Date(unix * 1000).toISOString().slice(0, 10) : null);

function creators(g: IgdbGame): Creator[] {
	const out: Creator[] = [];
	const add = (role: string, pick: (c: NonNullable<IgdbGame["involved_companies"]>[number]) => boolean | undefined) => {
		for (const c of g.involved_companies ?? []) {
			const name = c.company?.name;
			if (name && pick(c) && !out.some((o) => o.name === name && o.role === role)) out.push({ name, role });
		}
	};
	add("Developer", (c) => c.developer);
	add("Publisher", (c) => c.publisher);
	return out;
}

const platformNames = (g: IgdbGame) => (g.platforms ?? []).map((p) => p.abbreviation || p.name).filter((p): p is string => !!p);

/** Only a store link supplied for this exact game. Never guess a title or accept an arbitrary image host. */
function steamPoster(g: IgdbGame): string | null {
	for (const site of g.websites ?? []) {
		const id = /^https?:\/\/store\.steampowered\.com\/app\/(\d+)(?:[/?#]|$)/i.exec(site.url ?? "")?.[1];
		if (id) return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;
	}
	return null;
}

function toHit(g: IgdbGame): CatalogHit {
	const date = isoDate(g.first_release_date);
	const year = date ? Number(date.slice(0, 4)) : null;
	const poster = g.cover?.image_id ? null : steamPoster(g);
	const platforms = platformNames(g).slice(0, 3).join(", ");
	return hit({
		source: "igdb",
		sourceId: String(g.id),
		kind: "game",
		title: g.name ?? "",
		year,
		coverUrl: cover(g.cover?.image_id, "t_cover_big_2x") ?? poster,
		thumbUrl: cover(g.cover?.image_id, "t_cover_small_2x") ?? poster,
		creators: creators(g),
		subtitle: [TYPE_LABEL[g.game_type ?? 0], year, platforms].filter(Boolean).join(" · ") || null,
	});
}

function toDetails(g: IgdbGame, now: number): SourceDetails {
	const releaseDate = isoDate(g.first_release_date);
	const platforms = platformNames(g);
	return {
		...toHit(g),
		altTitles: [...new Set((g.alternative_names ?? []).map((a) => a.name))].filter((n) => n !== g.name).slice(0, 5),
		synopsis: plainText(g.summary),
		genres: (g.genres ?? []).map((x) => x.name),
		tags: (g.themes ?? []).map((x) => x.name),
		releaseDate,
		releaseStatus: g.first_release_date ? (g.first_release_date * 1000 > now ? "upcoming" : "finished") : null,
		totalUnits: null,
		unit: "none",
		seasonEpisodes: null,
		country: null,
		coverColor: null,
		sourceUrl: g.url ?? null,
		details: platforms.length ? { platforms } : {},
		externalIds: [],
		related: [],
	};
}

export interface IgdbOptions {
	/** Injected in tests. */
	now?: () => number;
}

export function createIgdb(ctx: SourceContext, opts: IgdbOptions = {}): SourceAdapter {
	const now = opts.now ?? Date.now;
	let token: { value: string; expiresAt: number } | null = null;
	let exchanging: Promise<{ value: string; expiresAt: number }> | null = null;
	let genreMap: Promise<{ id: number; name: string }[]> | null = null;

	async function credentials() {
		const [id, secret] = await Promise.all([ctx.secret("igdb_client_id"), ctx.secret("igdb_client_secret")]);
		if (!id || !secret) throw new SourceError("igdb", "auth", "Add your Twitch client ID and secret in Settings.");
		return { id: id.trim(), secret: secret.trim() };
	}

	const fresh = (t: { expiresAt: number } | null) => !!t && t.expiresAt - now() > DAY_MS;

	/** A token with more than a day left: from memory, then the Keychain, then a new exchange. */
	async function accessToken(force: boolean) {
		if (!force && fresh(token)) return token!.value;
		if (!force && !token) {
			const stored = parseStored(await ctx.secret("igdb_access_token"));
			if (fresh(stored)) {
				token = stored;
				return stored!.value;
			}
		}
		// Concurrent callers share one exchange.
		exchanging ??= exchange().finally(() => (exchanging = null));
		token = await exchanging;
		return token.value;
	}

	async function exchange() {
		const { id, secret } = await credentials();
		const qs = new URLSearchParams({ client_id: id, client_secret: secret, grant_type: "client_credentials" });
		let res: { access_token?: string; expires_in?: number };
		try {
			res = await ctx.http.json({ source: "igdb", url: `${TOKEN_URL}?${qs}`, method: "POST", cache: "none", priority: "interactive" });
		} catch (e) {
			if (e instanceof SourceError && (e.kind === "auth" || e.kind === "bad_response" || e.kind === "notfound")) {
				throw new SourceError("igdb", "auth", "Twitch didn't accept the client ID and secret.");
			}
			throw e;
		}
		if (!res?.access_token) throw new SourceError("igdb", "auth", "Twitch didn't return an access token.");
		const t = { value: res.access_token, expiresAt: now() + (res.expires_in ?? 0) * 1000 };
		await ctx.setSecret?.("igdb_access_token", `${t.value}|${t.expiresAt}`);
		return t;
	}

	async function query<T>(endpoint: string, body: string, cache: CacheKind, o?: CallOpts): Promise<T> {
		const { id } = await credentials();
		const send = async (force: boolean) =>
			ctx.http.json<T>({
				source: "igdb",
				url: `${API}/${endpoint}`,
				method: "POST",
				headers: { "Client-ID": id, Authorization: `Bearer ${await accessToken(force)}`, Accept: "application/json", "Content-Type": "text/plain" },
				body,
				cache,
				signal: o?.signal,
				priority: o?.priority,
			});
		try {
			return await send(false);
		} catch (e) {
			// The token may have been revoked or belong to an old client ID: get a new one and try once more.
			if (!(e instanceof SourceError && e.kind === "auth")) throw e;
			token = null;
			return send(true);
		}
	}

	// Search and Browse already include the store link. Hold a bounded index for their lazy images.
	const stores = new Map<string, string | null>();
	function remember(g: IgdbGame) {
		stores.set(String(g.id), steamPoster(g));
		if (stores.size > 2048) stores.delete(stores.keys().next().value!);
		return g;
	}

	// Collapse a row of failed thumbnails into one Helix request. Twitch accepts up to 100 IGDB ids.
	type BoxArt = { igdb_id: string; box_art_url: string };
	const pending = new Map<string, (url: string | null) => void>();
	async function flush() {
		const batch = [...pending].slice(0, 100);
		for (const [id] of batch) pending.delete(id);
		if (pending.size) setTimeout(flush, 40);
		const urls = new Map<string, string>();
		try {
			const { id } = await credentials();
			const params = new URLSearchParams(batch.map(([key]) => ["igdb_id", key]));
			const response = await ctx.http.json<{ data: BoxArt[] }>({
				source: "igdb", url: `https://api.twitch.tv/helix/games?${params}`,
				headers: { "Client-ID": id, Authorization: `Bearer ${await accessToken(false)}` },
				cache: "details", priority: "background",
			});
			for (const game of response.data) {
				const url = game.box_art_url?.replace("{width}", "600").replace("{height}", "800");
				if (/^https:\/\/static-cdn\.jtvnw\.net\/ttv-boxart\//.test(url) && !url.includes("404_boxart"))
					urls.set(String(game.igdb_id), url);
			}
		} catch {
			// Art is optional. Release every waiting card on network or authentication failure.
		} finally {
			for (const [key, done] of batch) done(urls.get(key) ?? null);
		}
	}
	const looking = new Map<string, Promise<string | null>>();
	function twitchPoster(key: string) {
		const active = looking.get(key);
		if (active) return active;
		const result = new Promise<string | null>((resolve) => {
			pending.set(key, resolve);
			if (pending.size === 1) setTimeout(flush, 40);
		}).finally(() => looking.delete(key));
		looking.set(key, result);
		return result;
	}

	function genres() {
		genreMap ??= query<{ id: number; name: string }[]>("genres", "fields name; sort name asc; limit 100;", "details");
		genreMap.catch(() => (genreMap = null));
		return genreMap;
	}

	return {
		id: "igdb",
		name: "IGDB",
		kinds: ["game"],
		keys: ["igdb_client_id", "igdb_client_secret"],
		hosts: ["id.twitch.tv", "api.twitch.tv", "api.igdb.com", "images.igdb.com", "shared.fastly.steamstatic.com", "static-cdn.jtvnw.net"],
		limits: { perSecond: 4, burst: 4, concurrency: 8 },
		browseSorts: ["popular", "top_rated", "new"],

		async *coverAlternatives(sourceId) {
			if (!/^\d+$/.test(sourceId)) return;
			if (!stores.has(sourceId)) {
				// A restored work, or an add from a previous session.
				const [game] = await query<IgdbGame[]>("games", `fields websites.url; where id = ${sourceId}; limit 1;`, "details", { priority: "background" }).catch(() => []);
				if (game && String(game.id) === sourceId) remember(game);
			}
			const store = stores.get(sourceId);
			if (store) yield store;
			const twitch = await twitchPoster(sourceId);
			if (twitch) yield twitch;
		},

		async search(q, _kinds, o) {
			const text = q.replace(/["\\]/g, " ").trim();
			if (!text) return [];
			const limit = Math.min(o?.limit ?? 10, 50);
			const where = `game_type = ${SEARCH_TYPES} & version_parent = null`;
			// IGDB's text search misses some exact titles (it never returns Control or The Forest for those
			// words), so an exact-name lookup runs alongside it. A wider batch leaves room for the base game
			// when DLC packs crowd the results (Rainbow Six Siege has dozens).
			const [named, found] = await Promise.all([
				query<IgdbGame[]>("games", `fields ${HIT_FIELDS}; where name ~ ${quote(text)} & ${where}; sort total_rating_count desc; limit 5;`, "search", o).catch(
					() => [] as IgdbGame[],
				),
				query<IgdbGame[]>("games", `search ${quote(text)}; fields ${HIT_FIELDS}; where ${where}; limit ${Math.min(limit * 3, 50)};`, "search", o),
			]);
			const seen = new Set<number>();
			const games = [...named, ...found].filter((g) => !seen.has(g.id) && seen.add(g.id));
			// Exact titles first, then games, then DLC and expansions ("Elden Ring" above "Elden Ring Nightreign").
			const rank = (g: IgdbGame) => (g.name?.toLowerCase() === text.toLowerCase() ? 0 : ADD_ON.has(g.game_type ?? 0) ? 2 : 1);
			return games
				.map((g, i) => ({ g, i }))
				.sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i)
				.slice(0, limit)
				.map(({ g }) => toHit(remember(g)));
		},

		async details(sourceId, _kind, o) {
			if (!/^\d+$/.test(sourceId)) throw new SourceError("igdb", "notfound", `Not an IGDB id: ${sourceId}`);
			const [g] = await query<IgdbGame[]>("games", `fields ${DETAIL_FIELDS}; where id = ${sourceId}; limit 1;`, "details", o);
			if (!g) throw new SourceError("igdb", "notfound", "IGDB doesn't have that game.");
			return toDetails(remember(g), now());
		},

		async series(sourceIds, o) {
			const ids = sourceIds.filter((id) => /^\d+$/.test(id));
			if (!ids.length) return new Map();
			const games = await query<IgdbGame[]>("games", `fields collections.name, collections.games; where id = (${ids.join(",")}) & collections != null; limit 500;`, "details", o);
			// A game can be in several ("Metal Gear" and "Metal Gear Solid"): the one that holds the most.
			const mine = new Map(games.map((g) => [String(g.id), [...(g.collections ?? [])].sort((a, b) => (b.games?.length ?? 0) - (a.games?.length ?? 0) || a.id - b.id)[0]!]));
			const wanted = new Map([...mine.values()].filter((c) => (c.games?.length ?? 0) > 1).map((c) => [c.id, c]));
			const made = new Map<number, SourceSeries>();
			await Promise.all(
				[...wanted.values()].map(async (c) => {
					const body = `fields ${HIT_FIELDS}, total_rating_count, parent_game; where collections = (${c.id}) & ${BASE_GAMES}; limit 500;`;
					made.set(c.id, toSeries(c.id, c.name ?? "", (await query<IgdbGame[]>("games", body, "details", o)).map(remember), now()));
				}),
			);
			return new Map([...mine].flatMap(([id, c]) => (made.has(c.id) ? [[id, made.get(c.id)!] as const] : [])));
		},

		async browse(q, o) {
			const where = [BASE_GAMES];
			let sort = "total_rating_count desc";
			const nowSec = Math.floor(now() / 1000);
			if (q.sort === "new") {
				// The last 90 days, released ones only: upcoming games aren't "new" yet.
				where.push(`first_release_date > ${nowSec - 90 * 86400}`, `first_release_date <= ${nowSec}`);
				sort = "hypes desc";
			} else {
				where.push("total_rating_count > 50");
				if (q.sort === "top_rated") sort = "total_rating desc";
			}
			if (q.genre) {
				const g = (await genres()).find((x) => x.name.toLowerCase() === q.genre!.toLowerCase());
				if (!g) return { hits: [], hasMore: false };
				where.push(`genres = (${g.id})`);
			}
			if (q.yearFrom) where.push(`first_release_date >= ${Date.UTC(q.yearFrom, 0, 1) / 1000}`);
			if (q.yearTo) where.push(`first_release_date < ${Date.UTC(q.yearTo + 1, 0, 1) / 1000}`);
			const offset = (Math.max(1, q.page) - 1) * PAGE;
			const body = `fields ${HIT_FIELDS}; where ${where.join(" & ")}; sort ${sort}; limit ${PAGE}; offset ${offset};`;
			const games = await query<IgdbGame[]>("games", body, "browse", o);
			return { hits: games.map((g) => toHit(remember(g))), hasMore: games.length === PAGE };
		},

		async genres() {
			return (await genres()).map((g) => g.name);
		},

		async test() {
			await accessToken(true);
			await query("games", "fields name; limit 1;", "none");
		},
	};
}

/** The Keychain keeps "token|expiresAtMs". */
function parseStored(raw: string | null): { value: string; expiresAt: number } | null {
	if (!raw) return null;
	const i = raw.lastIndexOf("|");
	if (i <= 0) return null;
	const expiresAt = Number(raw.slice(i + 1));
	return Number.isFinite(expiresAt) ? { value: raw.slice(0, i), expiresAt } : null;
}
