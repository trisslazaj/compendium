// MangaUpdates: web novels, and the fallback for manga, manhwa, manhua and light novels. Keyless, 1 request a
// second (a polite ceiling; 412 is treated like 429 by the HTTP layer). Credit MangaUpdates on the detail page.
// Its search ranks multi-word queries poorly, so we fetch 25 and re-rank by title tokens here.
import { builtinRegistry } from "../../shared/kinds";
import type { BuiltinKind, Creator, ReleaseStatus, Unit } from "../../shared/rpc";
import { type CatalogHit, type SourceAdapter, type SourceContext, type SourceDetails, SourceError, hit, plainText } from "./types";

const API = "https://api.mangaupdates.com/v1";

interface MuImage {
	url?: { original?: string | null; thumb?: string | null } | null;
}

interface MuRecord {
	series_id: number;
	title: string;
	url?: string;
	description?: string | null;
	image?: MuImage | null;
	type?: string | null;
	year?: string | null;
	genres?: { genre: string }[];
}

interface MuSeries extends MuRecord {
	associated?: { title: string }[];
	status?: string | null;
	authors?: { name: string; type?: string }[];
	publishers?: { publisher_name?: string | null; type?: string | null }[];
	publications?: { publication_name?: string | null }[];
	categories?: { category: string; votes?: number }[];
	related_series?: { relation_type?: string; related_series_id?: number; related_series_name?: string }[];
}

interface MuSearch {
	results?: { hit_title?: string; record: MuRecord }[];
}

type Country = "KR" | "CN" | "JP";

/** MangaUpdates comic types → our kinds. The regional comic types (Thai, Filipino, …) count as manga. */
const COMIC_TYPE_KIND: Record<string, BuiltinKind> = {
	Manga: "manga",
	Manhwa: "manhwa",
	Manhua: "manhua",
	OEL: "manga",
	Doujinshi: "manga",
};
/** Not something you'd track as a series. */
const SKIP_TYPES = new Set(["Artbook", "Drama CD"]);

/** The MangaUpdates types to ask for, per kind. */
const KIND_TYPES: Partial<Record<BuiltinKind, string[]>> = {
	manga: ["Manga", "OEL"],
	manhwa: ["Manhwa"],
	manhua: ["Manhua"],
	light_novel: ["Novel"],
	web_novel: ["Novel"],
};

// Where a novel comes from decides light vs web novel. These hints are matched against original publishers,
// "Original Web Novel" links and other hosts in the description.
const COUNTRY_HOSTS: [RegExp, Country][] = [
	[/kakao\.com|naver\.com|munpia\.com|joara\.com|ridibooks\.com|novelpia\.com|mrblue\.com|bookcube\.com|lezhin\.com|toptoon\.com/i, "KR"],
	[
		/qidian\.com|jjwxc\.net|zongheng\.com|17k\.com|faloo\.com|ciweimao\.com|qq\.com|sfacg\.com|webnovel\.com|hongxiu\.com|xxsy\.net|gongzicp\.com|shuqi\.com|fanqienovel\.com|qimao\.com/i,
		"CN",
	],
	[/syosetu\.com|kakuyomu\.jp|alphapolis\.co\.jp|kadokawa\.co\.jp|bookwalker\.jp|dengekibunko\.jp|pixiv\.net/i, "JP"],
];
const COUNTRY_PUBLISHERS: [RegExp, Country][] = [
	[/munpia|kakao|naver|joara|ridi|novelpia|mr\.? ?blue|bookcube|d&c media|daewon|haksan|lezhin|toptoon|kidari/i, "KR"],
	[/qidian|china literature|yuewen|jjwxc|jinjiang|zongheng|17k|faloo|ciweimao|sfacg|tencent|hongxiu|xxsy|shuqi|fanqie|gongzicp/i, "CN"],
	[
		/kadokawa|media factory|overlap|hobby japan|fujimi|dengeki|ascii media|enterbrain|futabasha|hifumi|micro magazine|sb creative|shufu to seikatsu|to books|earth star|frontier works|shueisha|kodansha|shogakukan|square enix|mag garden|ichijinsha|gagaga|alphapolis|narou|syosetu|kakuyomu|takeshobo|shinkigensha|tokuma|houbunsha|bunko/i,
		"JP",
	],
];

function matchCountry(text: string, table: [RegExp, Country][]): Country | null {
	// Earliest hint wins: originals are usually listed before the "Official Translations" links.
	let best: { at: number; country: Country } | null = null;
	for (const [re, country] of table) {
		const m = re.exec(text);
		if (m && (!best || m.index < best.at)) best = { at: m.index, country };
	}
	return best?.country ?? null;
}

/** Guesses a novel's country from its original publishers and description links. */
export function novelCountry(description: string | null | undefined, originalPublishers: string[] = []): Country | null {
	const byPublisher = matchCountry(originalPublishers.join("\n"), COUNTRY_PUBLISHERS);
	if (byPublisher) return byPublisher;
	const text = description ?? "";
	const original = /original[^\n\]]*\]\((https?:\/\/[^)\s]+)\)/i.exec(text);
	if (original) {
		const c = matchCountry(original[1]!, COUNTRY_HOSTS);
		if (c) return c;
	}
	return matchCountry(text, COUNTRY_HOSTS);
}

/** The spec's heuristic for MangaUpdates "Novel": KR or CN → web novel, JP → light novel, otherwise web novel. */
export function novelKind(country: Country | null): BuiltinKind {
	return country === "JP" ? "light_novel" : "web_novel";
}

function kindOf(type: string | null | undefined, country: Country | null): { kind: BuiltinKind; kindFrom: "source" | "heuristic" } | null {
	if (!type || SKIP_TYPES.has(type)) return null;
	if (type === "Novel") return { kind: novelKind(country), kindFrom: "heuristic" };
	return { kind: COMIC_TYPE_KIND[type] ?? "manga", kindFrom: "source" };
}

function stripNovel(title: string): string {
	return title.replace(/\s*\(Novel\)\s*$/i, "").trim();
}

function yearOf(y: string | null | undefined): number | null {
	const n = y ? Number.parseInt(y, 10) : Number.NaN;
	return Number.isFinite(n) && n > 0 ? n : null;
}

const STOP = new Set(["the", "a", "an", "of"]);

function tokens(s: string): string[] {
	return s
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((t) => t && !STOP.has(t));
}

/**
 * How well a title matches the query: 3 for the same words, else the share of query words it contains.
 * Ties keep MangaUpdates' own order, which knows about popularity; a length penalty would bury long
 * romanized titles (the main Mushoku Tensei novel) under their short spin-offs.
 */
export function titleScore(query: string, title: string): number {
	const q = tokens(query);
	const t = tokens(title);
	if (!q.length || !t.length) return 0;
	if (q.join(" ") === t.join(" ")) return 3;
	const set = new Set(t);
	return q.filter((x) => set.has(x)).length / q.length;
}

/** MangaUpdates descriptions mix HTML and Markdown. Links keep their text; emphasis markers go. */
function cleanDescription(s: string | null | undefined): string | null {
	if (!s) return null;
	const md = s
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/(^|\s)\*([^*\n]+)\*/g, "$1$2")
		.replace(/[ \t]+\n/g, "\n");
	return plainText(md);
}

/** "250 Chapters (Ongoing)\n3 Volumes (Ongoing)\n\nS1: 25 Chapters…" → a total, its unit and the release status. */
export function parseStatus(status: string | null | undefined, preferred: Unit): { total: number | null; unit: Unit | null; release: ReleaseStatus | null } {
	const text = status ?? "";
	const counts: { n: number; unit: Unit; line: string }[] = [];
	for (const line of text.split("\n")) {
		// Only lines that start with the number: "S1: 25 Chapters" is a season breakdown, not the total.
		const m = /^\s*(\d+)\s+(chapter|volume|episode)s?\b/i.exec(line);
		if (m) counts.push({ n: Number(m[1]), unit: m[2]!.toLowerCase() as Unit, line });
	}
	const pick = counts.find((c) => c.unit === preferred) ?? counts[0] ?? null;
	const release = releaseOf(pick?.line ?? "") ?? releaseOf(text);
	return { total: pick && pick.n > 0 ? pick.n : null, unit: pick?.unit ?? null, release };
}

function releaseOf(s: string): ReleaseStatus | null {
	if (/\(\s*(complete|completed)\s*\)/i.test(s)) return "finished";
	if (/\(\s*ongoing\s*\)/i.test(s)) return "releasing";
	if (/\(\s*hiatus\s*\)/i.test(s)) return "hiatus";
	if (/\(\s*(cancelled|canceled|discontinued|dropped)\s*\)/i.test(s)) return "cancelled";
	return null;
}

function typeLabel(type: string | null | undefined): string {
	if (type === "OEL") return "OEL comic";
	return type || "Series";
}

function toHit(r: MuRecord, hitTitle: string | undefined, country: Country | null): CatalogHit | null {
	const k = kindOf(r.type, country);
	if (!k || !r.series_id || !r.title) return null;
	const title = stripNovel(r.title);
	const alt = hitTitle ? stripNovel(hitTitle) : null;
	const year = yearOf(r.year);
	return hit({
		source: "mangaupdates",
		sourceId: String(r.series_id),
		kind: k.kind,
		kindFrom: k.kindFrom,
		title,
		altTitles: alt && alt.toLowerCase() !== title.toLowerCase() ? [alt] : [],
		year,
		coverUrl: r.image?.url?.original ?? null,
		thumbUrl: r.image?.url?.thumb ?? r.image?.url?.original ?? null,
		subtitle: year ? `${typeLabel(r.type)} · ${year}` : typeLabel(r.type),
	});
}

export function createMangaupdates(ctx: SourceContext): SourceAdapter {
	return {
		id: "mangaupdates",
		name: "MangaUpdates",
		kinds: ["web_novel", "manga", "manhwa", "manhua", "light_novel"],
		keys: [],
		hosts: ["api.mangaupdates.com", "cdn.mangaupdates.com"],
		limits: { perSecond: 1, burst: 2, concurrency: 1 },

		async search(q, kinds, o) {
			const types = [...new Set(kinds.flatMap((k) => KIND_TYPES[k] ?? []))];
			const allTypes = Object.values(KIND_TYPES).flat();
			const body: Record<string, unknown> = { search: q, perpage: 25 };
			// Narrow server-side only when some kinds are left out; "everything" also keeps the regional comic types.
			if (types.length && !allTypes.every((t) => types.includes(t))) body.type = types;
			const res = await ctx.http.json<MuSearch>({
				source: "mangaupdates",
				url: `${API}/series/search`,
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
				cache: "search",
				signal: o?.signal,
				priority: o?.priority,
			});
			if (!res || !Array.isArray(res.results)) throw new SourceError("mangaupdates", "bad_response", "MangaUpdates sent an unexpected response.");

			const wanted = new Set(kinds);
			const wantsNovel = wanted.has("web_novel") || wanted.has("light_novel");
			const scored = res.results
				.map((r, i) => {
					const h = toHit(r.record, r.hit_title, r.record.type === "Novel" ? novelCountry(r.record.description) : null);
					if (!h) return null;
					// A guessed novel kind still belongs to a novel search, whichever of the two was asked for.
					const ok = wanted.has(h.kind) || (h.kindFrom === "heuristic" && wantsNovel);
					if (!ok) return null;
					const score = Math.max(titleScore(q, h.title), r.hit_title ? titleScore(q, stripNovel(r.hit_title)) : 0);
					return { h, score, i };
				})
				.filter((x): x is { h: CatalogHit; score: number; i: number } => !!x);
			scored.sort((a, b) => b.score - a.score || a.i - b.i);
			return scored.slice(0, o?.limit ?? 20).map((x) => x.h);
		},

		async details(sourceId, _kind, o) {
			if (!/^\d+$/.test(sourceId)) throw new SourceError("mangaupdates", "notfound", "Not found.");
			const s = await ctx.http.json<MuSeries>({
				source: "mangaupdates",
				url: `${API}/series/${sourceId}`,
				cache: "details",
				signal: o?.signal,
				priority: o?.priority,
			});
			if (!s?.series_id || !s.title) throw new SourceError("mangaupdates", "bad_response", "MangaUpdates sent an unexpected response.");

			const originals = (s.publishers ?? []).filter((p) => p.type === "Original" && p.publisher_name).map((p) => p.publisher_name!);
			const publications = (s.publications ?? []).map((p) => p.publication_name).filter((n): n is string => !!n);
			const guessed = s.type === "Novel" ? novelCountry(s.description, [...originals, ...publications]) : null;
			const base = toHit(s, undefined, guessed);
			if (!base) throw new SourceError("mangaupdates", "notfound", "This MangaUpdates entry isn't a series Compendium tracks.");
			base.altTitles = (s.associated ?? []).map((a) => stripNovel(a.title)).filter((t) => t && t.toLowerCase() !== base.title.toLowerCase());

			const creators: Creator[] = [];
			for (const a of s.authors ?? []) {
				const role = a.type === "Artist" ? "artist" : "author";
				if (a.name && !creators.some((c) => c.name === a.name && c.role === role)) creators.push({ name: a.name, role });
			}

			const parsed = parseStatus(s.status, builtinRegistry.info(base.kind).unit);
			const country: string | null =
				guessed ?? (s.type === "Manhwa" ? "KR" : s.type === "Manhua" ? "CN" : s.type === "Manga" ? "JP" : null);

			const related: SourceDetails["related"] = [];
			for (const r of s.related_series ?? []) {
				// "Adapted From" points at the original; "Prequel" means the target came first, so this is its sequel.
				const relation = r.relation_type === "Adapted From" ? "adaptation_of" : r.relation_type === "Prequel" ? "sequel_of" : null;
				if (!relation || !r.related_series_id) continue;
				const name = r.related_series_name ?? null;
				related.push({
					relation,
					source: "mangaupdates",
					sourceId: String(r.related_series_id),
					// The target's type isn't in the payload; MangaUpdates marks novels in the title.
					kind: name && /\(Novel\)\s*$/i.test(name) ? "web_novel" : "manga",
					title: name ? stripNovel(name) : null,
				});
			}

			return {
				...base,
				creators,
				synopsis: cleanDescription(s.description),
				genres: (s.genres ?? []).map((g) => g.genre).filter(Boolean),
				tags: [...(s.categories ?? [])]
					.sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0))
					.slice(0, 10)
					.map((c) => c.category),
				releaseDate: base.year ? String(base.year) : null,
				releaseStatus: parsed.release,
				totalUnits: parsed.total,
				unit: parsed.unit ?? builtinRegistry.info(base.kind).unit,
				seasonEpisodes: null,
				country,
				coverColor: null,
				sourceUrl: s.url ?? null,
				details: publications[0] ? { magazine: publications[0] } : {},
				externalIds: [],
				related,
			};
		},
	};
}
