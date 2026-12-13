import { episodes } from "../../shared/contents";
// TVmaze: the keyless stand-in for shows until a TMDB key is added. Data is CC BY-SA (credit TVmaze and link
// back; the detail page's source link does that). Limit: at least 20 calls every 10 seconds per IP.
import type { Creator, ReleaseStatus } from "../../shared/rpc";
import { type CatalogHit, type SourceAdapter, type SourceContext, type SourceDetails, SourceError, hit, plainText } from "./types";

const API = "https://api.tvmaze.com";

interface Image {
	medium?: string | null;
	original?: string | null;
}

interface Channel {
	name?: string;
	country?: { code?: string | null } | null;
}

interface Show {
	id: number;
	url?: string;
	name: string;
	type?: string | null;
	language?: string | null;
	genres?: string[];
	status?: string | null;
	runtime?: number | null;
	averageRuntime?: number | null;
	premiered?: string | null;
	ended?: string | null;
	network?: Channel | null;
	webChannel?: Channel | null;
	externals?: { tvrage?: number | null; thetvdb?: number | null; imdb?: string | null } | null;
	image?: Image | null;
	summary?: string | null;
	_embedded?: {
		seasons?: { number: number; episodeOrder?: number | null }[];
		cast?: { person?: { name?: string }; character?: { name?: string } }[];
		crew?: { type?: string; person?: { name?: string } }[];
	};
}

const STATUS: Record<string, ReleaseStatus> = {
	Running: "releasing",
	Ended: "finished",
	"To Be Determined": "hiatus", // between seasons with no renewal news
	"In Development": "upcoming",
};

const TYPE_LABEL: Record<string, string> = {
	Scripted: "TV series",
	Animation: "Animated series",
	Reality: "Reality series",
	Documentary: "Documentary series",
	"Talk Show": "Talk show",
	"Game Show": "Game show",
	News: "News",
	Sports: "Sports",
	Variety: "Variety show",
	"Award Show": "Award show",
	Panel: "Panel show",
};

function yearOf(date: string | null | undefined): number | null {
	const y = date ? Number.parseInt(date.slice(0, 4), 10) : Number.NaN;
	return Number.isFinite(y) ? y : null;
}

function toHit(s: Show): CatalogHit {
	const year = yearOf(s.premiered);
	const label = TYPE_LABEL[s.type ?? ""] ?? "TV series";
	return hit({
		source: "tvmaze",
		sourceId: String(s.id),
		kind: "show",
		title: s.name,
		year,
		coverUrl: s.image?.original ?? s.image?.medium ?? null,
		thumbUrl: s.image?.medium ?? s.image?.original ?? null,
		subtitle: year ? `${label} · ${year}` : label,
	});
}

/** Episodes per season. A season whose order isn't announced yet counts 0 inside the list and is dropped at the end. */
export function seasonEpisodesOf(seasons: { number: number; episodeOrder?: number | null }[] | undefined): number[] | null {
	const list = (seasons ?? []).filter((s) => s.number > 0).sort((a, b) => a.number - b.number);
	const counts = list.map((s) => s.episodeOrder ?? 0);
	while (counts.length && counts[counts.length - 1] === 0) counts.pop();
	return counts.length ? counts : null;
}

export function createTvmaze(ctx: SourceContext): SourceAdapter {
	return {
		id: "tvmaze",
		name: "TVmaze",
		kinds: ["show"],
		keys: [],
		hosts: ["api.tvmaze.com", "static.tvmaze.com"],
		limits: { perSecond: 2, burst: 5 },

		async search(q, _kinds, o) {
			const rows = await ctx.http.json<{ score: number; show: Show }[]>({
				source: "tvmaze",
				url: `${API}/search/shows?q=${encodeURIComponent(q)}`,
				cache: "search",
				signal: o?.signal,
				priority: o?.priority,
			});
			if (!Array.isArray(rows)) throw new SourceError("tvmaze", "bad_response", "TVmaze sent an unexpected response.");
			return rows
				.filter((r) => r?.show?.id && r.show.name)
				.slice(0, o?.limit ?? 20)
				.map((r) => toHit(r.show));
		},

		async contents(id, season) {
			if (/^tt\d+$/.test(id)) {
				const match = await ctx.http.json<{ id: number }>({ source: "tvmaze", url: `${API}/lookup/shows?imdb=${id}`, cache: "details" });
				id = String(match.id);
			}
			if (!/^\d+$/.test(id)) return [];
			const rows = await ctx.http.json<{season: number; number: number | null; name: string}[]>({
				source: "tvmaze", url: `${API}/shows/${id}/episodes`, cache: "details",
			});
			return episodes(rows.filter((r) => r.season === season).map((r) => ({ n: r.number, title: r.name })));
		},

		async details(sourceId, _kind, o) {
			const id = Number.parseInt(sourceId, 10);
			if (!Number.isFinite(id)) throw new SourceError("tvmaze", "notfound", "Not found.");
			const s = await ctx.http.json<Show>({
				source: "tvmaze",
				url: `${API}/shows/${id}?embed%5B%5D=seasons&embed%5B%5D=cast&embed%5B%5D=crew`,
				cache: "details",
				signal: o?.signal,
				priority: o?.priority,
			});
			if (!s?.id || !s.name) throw new SourceError("tvmaze", "bad_response", "TVmaze sent an unexpected response.");

			const creators: Creator[] = [];
			for (const c of s._embedded?.crew ?? []) {
				const name = c.person?.name;
				if (c.type === "Creator" && name && !creators.some((x) => x.name === name)) creators.push({ name, role: "creator" });
			}
			const cast = (s._embedded?.cast ?? [])
				.filter((c) => c.person?.name)
				.slice(0, 12)
				.map((c) => ({ name: c.person!.name!, ...(c.character?.name ? { character: c.character.name } : {}) }));
			const seasonEpisodes = seasonEpisodesOf(s._embedded?.seasons);
			const total = seasonEpisodes?.reduce((a, b) => a + b, 0) || null;
			const network = s.network?.name ?? s.webChannel?.name;
			const runtime = s.runtime ?? s.averageRuntime;

			const externalIds: SourceDetails["externalIds"] = [];
			if (s.externals?.imdb) externalIds.push({ source: "imdb", id: s.externals.imdb });
			if (s.externals?.thetvdb) externalIds.push({ source: "thetvdb", id: String(s.externals.thetvdb) });
			if (s.externals?.tvrage) externalIds.push({ source: "tvrage", id: String(s.externals.tvrage) });

			return {
				...toHit(s),
				creators,
				synopsis: plainText(s.summary),
				genres: s.genres ?? [],
				tags: [],
				releaseDate: s.premiered ?? null,
				releaseStatus: STATUS[s.status ?? ""] ?? null,
				totalUnits: total,
				unit: "episode",
				seasonEpisodes,
				country: s.network?.country?.code ?? s.webChannel?.country?.code ?? null,
				coverColor: null,
				sourceUrl: s.url ?? `https://www.tvmaze.com/shows/${s.id}`,
				details: {
					...(cast.length ? { cast } : {}),
					...(runtime ? { runtime_minutes: runtime } : {}),
					...(network ? { network } : {}),
				},
				externalIds,
				related: [],
			};
		},
	};
}
