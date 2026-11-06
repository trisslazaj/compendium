// Last.fm: browsing albums by tag, nothing else. Its artwork can't be used, so covers come from the
// Cover Art Archive by release mbid. Opening or adding a hit resolves the release to its MusicBrainz
// release-group, so the stored work is a MusicBrainz album. See docs/SPEC.md, "MusicBrainz, Cover Art
// Archive and Last.fm".
import {
	hit,
	SourceError,
	type CacheKind,
	type CallOpts,
	type CatalogHit,
	type SourceAdapter,
	type SourceContext,
	type SourceDetails,
} from "./types";

const API = "https://ws.audioscrobbler.com/2.0/";
const MB = "https://musicbrainz.org/ws/2";
const CAA = "https://coverartarchive.org";
const PAGE = 50;

/** Curated tags for the genre picker. Last.fm tags are free-form, so a fixed list keeps them sensible. */
export const LASTFM_TAGS = [
	"hip-hop",
	"rap",
	"k-pop",
	"jazz",
	"rock",
	"indie",
	"electronic",
	"r&b",
	"soul",
	"metal",
	"pop",
	"classical",
	"soundtrack",
	"ambient",
	"punk",
];

interface LastfmAlbum {
	name?: string;
	mbid?: string;
	url?: string;
	artist?: { name?: string } | string;
}

interface TopAlbums {
	error?: number;
	message?: string;
	albums?: { album?: LastfmAlbum[] | LastfmAlbum; "@attr"?: { page?: string; totalPages?: string } };
}

interface MbCredit {
	name?: string;
	joinphrase?: string;
	artist?: { name?: string };
}

interface MbRelease {
	id: string;
	title?: string;
	date?: string;
	country?: string | null;
	"artist-credit"?: MbCredit[];
	"release-group"?: { id: string; title?: string; "first-release-date"?: string; "artist-credit"?: MbCredit[] };
}

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const releaseCover = (mbid: string, size: 500 | 250) => `${CAA}/release/${mbid}/front-${size}`;

/** "Kanye West", or "JAY-Z & Kanye West" with MusicBrainz's join phrases. */
export const creditName = (credits: MbCredit[] | undefined) =>
	(credits ?? []).map((c) => `${c.name ?? c.artist?.name ?? ""}${c.joinphrase ?? ""}`).join("").trim();

/** Last.fm error codes that arrive with HTTP 200. 29 is throttling: it must reach the rate limiter, not be swallowed. */
function checkError(res: { error?: number; message?: string }) {
	if (res?.error === undefined) return;
	if (res.error === 29) throw new SourceError("lastfm", "throttled", "Last.fm is rate-limiting.");
	if (res.error === 10 || res.error === 26) throw new SourceError("lastfm", "auth", "Last.fm didn't accept the API key.");
	if (res.error === 6) throw new SourceError("lastfm", "notfound", res.message ?? "Last.fm doesn't know that tag.");
	throw new SourceError("lastfm", "bad_response", `Last.fm: ${res.message ?? `error ${res.error}`}`);
}

export function createLastfm(ctx: SourceContext): SourceAdapter {
	// What a browse showed for each mbid, so a stale mbid can still be found by artist and title.
	const seen = new Map<string, { title: string; artist: string }>();

	async function topAlbums(tag: string, page: number, limit: number, cache: CacheKind, o?: CallOpts) {
		const key = (await ctx.secret("lastfm_api_key"))?.trim();
		if (!key) throw new SourceError("lastfm", "auth", "Add your Last.fm API key in Settings.");
		const qs = new URLSearchParams({ method: "tag.gettopalbums", tag, limit: String(limit), page: String(page), api_key: key, format: "json" });
		const res = await ctx.http.json<TopAlbums>({ source: "lastfm", url: `${API}?${qs}`, cache, signal: o?.signal, priority: o?.priority });
		checkError(res);
		return res;
	}

	function toHit(a: LastfmAlbum): CatalogHit | null {
		const mbid = a.mbid?.trim().toLowerCase();
		const title = a.name?.trim();
		if (!mbid || !MBID.test(mbid) || !title) return null;
		const artist = (typeof a.artist === "string" ? a.artist : a.artist?.name)?.trim() ?? "";
		if (seen.size > 5000) seen.clear(); // a lookup aid, not a cache worth growing forever
		seen.set(mbid, { title, artist });
		return hit({
			source: "lastfm",
			sourceId: mbid,
			kind: "album",
			title,
			year: null,
			coverUrl: releaseCover(mbid, 500),
			thumbUrl: releaseCover(mbid, 250),
			creators: artist ? [{ name: artist, role: "Artist" }] : [],
			subtitle: "Album",
		});
	}

	const mb = <T>(path: string, cache: CacheKind, o?: CallOpts) =>
		// MusicBrainz's own 1-per-second rule applies, so these go through its limiter.
		ctx.http.json<T>({ source: "musicbrainz", url: `${MB}${path}`, headers: { Accept: "application/json" }, cache, signal: o?.signal, priority: o?.priority });

	/** When Last.fm's mbid is stale, look the album up by artist and title instead. */
	async function findReleaseGroup(mbid: string, o?: CallOpts) {
		const known = seen.get(mbid);
		if (!known?.artist) return null;
		const esc = (s: string) => s.replace(/(["\\])/g, "\\$1");
		const query = `releasegroup:"${esc(known.title)}" AND artist:"${esc(known.artist)}" AND primarytype:album`;
		const res = await mb<{ "release-groups"?: { id: string; title?: string; "first-release-date"?: string; "artist-credit"?: MbCredit[] }[] }>(
			`/release-group?${new URLSearchParams({ query, fmt: "json", limit: "1" })}`,
			"search",
			o,
		);
		return res["release-groups"]?.[0] ?? null;
	}

	return {
		id: "lastfm",
		name: "Last.fm",
		kinds: ["album"],
		keys: ["lastfm_api_key"],
		hosts: ["ws.audioscrobbler.com", "coverartarchive.org", "musicbrainz.org"],
		limits: { perSecond: 1, burst: 2 },
		browseSorts: ["popular"],

		// Search belongs to MusicBrainz; Last.fm is only for browsing.
		async search() {
			return [];
		},

		async details(sourceId, _kind, o) {
			const mbid = sourceId.trim().toLowerCase();
			if (!MBID.test(mbid)) throw new SourceError("lastfm", "notfound", `Not a MusicBrainz id: ${sourceId}`);
			let group: MbRelease["release-group"] | null = null;
			let release: MbRelease | null = null;
			try {
				release = await mb<MbRelease>(`/release/${mbid}?inc=release-groups+artist-credits&fmt=json`, "details", o);
				group = release["release-group"] ?? null;
			} catch (e) {
				if (!(e instanceof SourceError && e.kind === "notfound")) throw e;
			}
			group ??= await findReleaseGroup(mbid, o);
			if (!group?.id) throw new SourceError("lastfm", "notfound", "Couldn't find that album on MusicBrainz.");

			const releaseDate = group["first-release-date"] || release?.date || null;
			const year = releaseDate ? Number(releaseDate.slice(0, 4)) || null : null;
			const artist = creditName(group["artist-credit"]) || creditName(release?.["artist-credit"]) || seen.get(mbid)?.artist || "";
			// The cover the browse grid showed; the release-group might pick a different pressing.
			const coverId = release ? mbid : null;
			const country = release?.country && !/^X[WE]$/.test(release.country) ? release.country : null;
			const today = new Date().toISOString().slice(0, 10);
			const details: SourceDetails = {
				...hit({
					source: "musicbrainz",
					sourceId: group.id,
					kind: "album",
					title: group.title || release?.title || seen.get(mbid)?.title || "",
					year,
					coverUrl: coverId ? releaseCover(coverId, 500) : `${CAA}/release-group/${group.id}/front-500`,
					thumbUrl: coverId ? releaseCover(coverId, 250) : `${CAA}/release-group/${group.id}/front-250`,
					creators: artist ? [{ name: artist, role: "Artist" }] : [],
					subtitle: ["Album", year].filter(Boolean).join(" · "),
				}),
				synopsis: null,
				genres: [],
				tags: [],
				releaseDate,
				releaseStatus: releaseDate ? (releaseDate > today ? "upcoming" : "finished") : null,
				totalUnits: null,
				unit: "none",
				seasonEpisodes: null,
				country,
				coverColor: null,
				sourceUrl: `https://musicbrainz.org/release-group/${group.id}`,
				details: {},
				// Lets the core map this Last.fm hit to the stored work (work_ids).
				externalIds: [{ source: "lastfm", id: mbid }],
				related: [],
			};
			return details;
		},

		async browse(q, o) {
			const tag = (q.tag || q.genre || LASTFM_TAGS[0]!).trim().toLowerCase();
			const page = Math.max(1, q.page);
			let res: TopAlbums;
			try {
				res = await topAlbums(tag, page, PAGE, "browse", o);
			} catch (e) {
				if (e instanceof SourceError && e.kind === "notfound") return { hits: [], hasMore: false };
				throw e;
			}
			const raw = res.albums?.album;
			const albums = Array.isArray(raw) ? raw : raw ? [raw] : [];
			const hits: CatalogHit[] = [];
			for (const a of albums) {
				const h = toHit(a);
				if (h && !hits.some((x) => x.sourceId === h.sourceId)) hits.push(h);
			}
			const totalPages = Number(res.albums?.["@attr"]?.totalPages ?? 0);
			return { hits, hasMore: page < totalPages };
		},

		async genres() {
			return [...LASTFM_TAGS];
		},

		async test() {
			await topAlbums("rock", 1, 1, "none");
		},
	};
}
