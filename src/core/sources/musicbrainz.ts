// MusicBrainz + Cover Art Archive: albums. Keyless. MusicBrainz's rule is 1 request a second with a real
// User-Agent (the HTTP layer sends ours). Only studio albums count: primary type Album, minus compilations,
// live albums, remixes, DJ mixes, demos and mixtapes. Covers come from the Cover Art Archive by release group
// and redirect through archive.org; a 404 means there's no cover. Browse is Last.fm's job, not this adapter's.
import type { ReleaseStatus } from "../../shared/rpc";
import { type CatalogHit, type SourceAdapter, type SourceContext, type SourceDetails, SourceError, hit } from "./types";

const API = "https://musicbrainz.org/ws/2";
const SITE = "https://musicbrainz.org";
const CAA = "https://coverartarchive.org/release-group";

const EXCLUDED_SECONDARY = new Set(["Compilation", "Live", "Remix", "DJ-mix", "Demo", "Mixtape/Street"]);

interface ArtistCredit {
	name: string;
	joinphrase?: string | null;
	artist?: { name?: string };
}

interface Release {
	id: string;
	title?: string;
	status?: string | null;
	date?: string | null;
	country?: string | null;
}

interface ReleaseGroup {
	id: string;
	title: string;
	"primary-type"?: string | null;
	"secondary-types"?: string[] | null;
	"first-release-date"?: string | null;
	"artist-credit"?: ArtistCredit[];
	genres?: { name: string; count?: number }[];
	tags?: { name: string; count?: number }[];
	releases?: Release[];
}

interface ReleaseWithMedia {
	id: string;
	media?: { position?: number; tracks?: { position?: number; number?: string; title?: string; length?: number | null }[] }[];
}

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Kanye West", or "JAY‐Z & Kanye West": the credited names with their join phrases, as printed on the album. */
export function artistLine(credits: ArtistCredit[] | undefined): string | null {
	const line = (credits ?? []).map((c) => `${c.name}${c.joinphrase ?? ""}`).join("").trim();
	return line || null;
}

/** Keeps Lucene's operators in a typed query from being read as syntax. */
function escapeLucene(s: string): string {
	return s.replace(/([+\-!(){}[\]^"~*?:\\/]|&&|\|\|)/g, "\\$1");
}

function yearOf(date: string | null | undefined): number | null {
	const y = date ? Number.parseInt(date.slice(0, 4), 10) : Number.NaN;
	return Number.isFinite(y) ? y : null;
}

function isAlbum(rg: ReleaseGroup): boolean {
	if (rg["primary-type"] && rg["primary-type"] !== "Album") return false;
	return !(rg["secondary-types"] ?? []).some((t) => EXCLUDED_SECONDARY.has(t));
}

function capitalize(s: string): string {
	return s.charAt(0).toUpperCase() + s.slice(1);
}

function toHit(rg: ReleaseGroup): CatalogHit {
	const year = yearOf(rg["first-release-date"]);
	const artist = artistLine(rg["artist-credit"]);
	return hit({
		source: "musicbrainz",
		sourceId: rg.id,
		kind: "album",
		title: rg.title,
		year,
		coverUrl: `${CAA}/${rg.id}/front-500`,
		thumbUrl: `${CAA}/${rg.id}/front-250`,
		creators: artist ? [{ name: artist, role: "musician" }] : [],
		subtitle: year ? `Album · ${year}` : "Album",
	});
}

/** The release whose tracklist we show: the earliest official one, worldwide or US/UK editions first on a tie. */
export function pickRelease(releases: Release[] | undefined): Release | null {
	const rank = (c: string | null | undefined) => {
		const i = ["XW", "US", "GB"].indexOf(c ?? "");
		return i === -1 ? 3 : i;
	};
	const official = (releases ?? []).filter((r) => r.status === "Official");
	const pool = official.length ? official : (releases ?? []);
	return (
		[...pool].sort((a, b) => {
			// Undated releases sort last.
			const da = a.date || "9999";
			const db = b.date || "9999";
			return da < db ? -1 : da > db ? 1 : rank(a.country) - rank(b.country);
		})[0] ?? null
	);
}

export function createMusicbrainz(ctx: SourceContext): SourceAdapter {
	return {
		id: "musicbrainz",
		name: "MusicBrainz",
		kinds: ["album"],
		keys: [],
		hosts: ["musicbrainz.org", "coverartarchive.org", "archive.org", "*.archive.org"],
		limits: { perSecond: 1, burst: 1, concurrency: 1 },

		async search(q, _kinds, o) {
			const query = `(${escapeLucene(q)}) AND primarytype:album AND status:official`;
			const res = await ctx.http.json<{ "release-groups"?: ReleaseGroup[] }>({
				source: "musicbrainz",
				url: `${API}/release-group?query=${encodeURIComponent(query)}&fmt=json&limit=25`,
				cache: "search",
				signal: o?.signal,
				priority: o?.priority,
			});
			if (!res || !Array.isArray(res["release-groups"])) throw new SourceError("musicbrainz", "bad_response", "MusicBrainz sent an unexpected response.");
			return res["release-groups"]
				.filter((rg) => rg.id && rg.title && isAlbum(rg))
				.slice(0, o?.limit ?? 10)
				.map(toHit);
		},

		async details(sourceId, _kind, o) {
			if (!MBID.test(sourceId)) throw new SourceError("musicbrainz", "notfound", "Not found.");
			const rg = await ctx.http.json<ReleaseGroup>({
				source: "musicbrainz",
				url: `${API}/release-group/${sourceId}?inc=artist-credits+genres+tags+releases&fmt=json`,
				cache: "details",
				signal: o?.signal,
				priority: o?.priority,
			});
			if (!rg?.id || !rg.title) throw new SourceError("musicbrainz", "bad_response", "MusicBrainz sent an unexpected response.");

			// The tracklist is a nice-to-have: if that second request fails, the album still opens.
			const release = pickRelease(rg.releases);
			let tracks: { n: number; title: string; seconds?: number }[] = [];
			if (release) {
				try {
					const full = await ctx.http.json<ReleaseWithMedia>({
						source: "musicbrainz",
						url: `${API}/release/${release.id}?inc=recordings&fmt=json`,
						cache: "details",
						signal: o?.signal,
						priority: o?.priority,
					});
					// Discs are numbered straight through: a 2-disc album's tracks run 1…N.
					tracks = (full?.media ?? [])
						.flatMap((m) => m.tracks ?? [])
						.map((t, i) => ({
							n: i + 1,
							title: t.title ?? "",
							...(t.length ? { seconds: Math.round(t.length / 1000) } : {}),
						}));
				} catch (e) {
					if (e instanceof SourceError && e.kind === "cancelled") throw e;
				}
			}

			const byCount = <T extends { count?: number }>(xs: T[] | undefined) => [...(xs ?? [])].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
			const genres = byCount(rg.genres)
				.slice(0, 5)
				.map((g) => capitalize(g.name));
			const genreSet = new Set(genres.map((g) => g.toLowerCase()));
			const tags = byCount(rg.tags)
				.map((t) => t.name)
				.filter((t) => !genreSet.has(t.toLowerCase()))
				.slice(0, 10);

			const date = rg["first-release-date"] || null;
			const today = new Date().toISOString().slice(0, 10);
			const releaseStatus: ReleaseStatus | null = date ? (date > today ? "upcoming" : "finished") : null;

			const externalIds: SourceDetails["externalIds"] = [];
			if (release) externalIds.push({ source: "musicbrainz_release", id: release.id });

			return {
				...toHit(rg),
				synopsis: null, // MusicBrainz has no album descriptions
				genres,
				tags,
				releaseDate: date,
				releaseStatus,
				totalUnits: null, // albums have no progress
				unit: "none",
				seasonEpisodes: null,
				country: null, // a release's country is where that edition came out, not where the album is from
				coverColor: null,
				sourceUrl: `${SITE}/release-group/${rg.id}`,
				details: tracks.length ? { tracks } : {},
				externalIds,
				related: [],
			};
		},
	};
}
