import { numberedChapters } from "../../shared/contents";
// Open Library: the keyless fallback for books and comics, and their browse source. 1 request a second
// (3 with a contact address in the User-Agent; the HTTP layer sets that). Covers come from covers.openlibrary.org
// with ?default=false, so a missing cover is a 404 rather than a blank image; they redirect through archive.org.
import type { BuiltinKind, Creator } from "../../shared/rpc";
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

const SITE = "https://openlibrary.org";
const COVERS = "https://covers.openlibrary.org/b/id";
const FIELDS = "key,title,author_name,first_publish_year,cover_i,isbn,subject,number_of_pages_median,edition_count";
const BROWSE_PAGE = 30;

interface Doc {
	key: string;
	title?: string;
	author_name?: string[];
	first_publish_year?: number;
	cover_i?: number;
	isbn?: string[];
	subject?: string[];
	number_of_pages_median?: number;
	edition_count?: number;
}

interface SearchResponse {
	numFound?: number;
	docs?: Doc[];
}

interface Work {
	key?: string;
	title?: string;
	subtitle?: string;
	description?: string | { value?: string };
	covers?: number[];
	subjects?: string[];
	authors?: { author?: { key?: string } }[];
	first_publish_date?: string;
	identifiers?: Record<string, string[]>;
}

/** Display name → the subject Open Library is searched by. Its own subject lists are too noisy to show. */
const GENRES: Record<string, string> = {
	Fantasy: "fantasy",
	"Science fiction": "science fiction",
	Mystery: "mystery",
	Thriller: "thriller",
	Crime: "crime",
	Romance: "romance",
	Horror: "horror",
	"Historical fiction": "historical fiction",
	"Literary fiction": "literary fiction",
	Classics: "classics",
	"Young adult": "young adult fiction",
	Adventure: "adventure",
	Dystopian: "dystopias",
	Westerns: "western stories",
	"Short stories": "short stories",
	Poetry: "poetry",
	Humor: "humor",
	Biography: "biography",
	History: "history",
	Philosophy: "philosophy",
	Psychology: "psychology",
	Science: "science",
	"Self-help": "self-help",
	"Graphic novels": "graphic novels",
	Superheroes: "superheroes",
	Manga: "manga",
};

/** Words in Open Library subjects that name a genre we show on the detail page. */
const SUBJECT_GENRES: [RegExp, string][] = [
	[/\bfantasy\b/i, "Fantasy"],
	[/science fiction|\bsci-fi\b/i, "Science fiction"],
	[/\bmyster(y|ies)\b|detective/i, "Mystery"],
	[/thriller|suspense/i, "Thriller"],
	[/\bcrime\b/i, "Crime"],
	[/\bromance\b|love stories/i, "Romance"],
	[/\bhorror\b/i, "Horror"],
	[/\bhistorical\b/i, "Historical"],
	[/\bwestern/i, "Western"],
	[/adventure/i, "Adventure"],
	[/dystopia/i, "Dystopian"],
	[/young adult/i, "Young adult"],
	[/\bhumou?r\b/i, "Humor"],
	[/biography|memoir/i, "Biography"],
	[/\bpoetry\b/i, "Poetry"],
	[/philosophy/i, "Philosophy"],
	[/comic|graphic novel/i, "Comics"],
];

/** Subjects too generic to be worth a tag. */
const GENERIC_SUBJECT = /^(fiction|general|fiction, general|literature|novel|novels|english fiction|american fiction.*|large type books|accessible book|protected daisy|in library|lending library|open library staff picks|nyt:.*|new york times .*)$/i;

/** Comics are told apart from books by their subjects. */
export function isComic(subjects: string[] | undefined): boolean {
	return (subjects ?? []).some((s) => /\bcomic|graphic novel|\bmanga\b/i.test(s));
}

function workId(key: string): string {
	return key.replace(/^\/works\//, "");
}

function coverUrls(id: number | null | undefined): { coverUrl: string | null; thumbUrl: string | null } {
	if (!id || id <= 0) return { coverUrl: null, thumbUrl: null };
	return { coverUrl: `${COVERS}/${id}-L.jpg?default=false`, thumbUrl: `${COVERS}/${id}-M.jpg?default=false` };
}

function plural(n: number, word: string): string {
	return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function toHit(d: Doc, kind: BuiltinKind): CatalogHit {
	const label = kind === "comic" ? "Comic" : "Book";
	return hit({
		source: "openlibrary",
		sourceId: workId(d.key),
		kind,
		title: d.title ?? "Untitled",
		year: d.first_publish_year ?? null,
		...coverUrls(d.cover_i),
		creators: (d.author_name ?? []).slice(0, 3).map((name) => ({ name, role: "author" })),
		subtitle: d.number_of_pages_median ? `${label} · ${plural(d.number_of_pages_median, "page")}` : label,
	});
}

function kindFor(d: Doc, kinds: BuiltinKind[]): BuiltinKind | null {
	const kind: BuiltinKind = isComic(d.subject) ? "comic" : "book";
	if (kinds.includes(kind)) return kind;
	// A comic is still a book: show it in a book-only search, but not the other way round.
	if (kind === "comic" && kinds.includes("book")) return "book";
	return null;
}

/** Splits Open Library's subject strings into a few headline genres and the remaining tags. */
export function genresFromSubjects(subjects: string[]): { genres: string[]; tags: string[] } {
	const genres: string[] = [];
	const tags: string[] = [];
	for (const s of subjects) {
		const g = SUBJECT_GENRES.find(([re]) => re.test(s))?.[1];
		if (g) {
			if (!genres.includes(g)) genres.push(g);
		} else if (!GENERIC_SUBJECT.test(s.trim()) && !tags.some((t) => t.toLowerCase() === s.toLowerCase())) {
			tags.push(s);
		}
	}
	return { genres: genres.slice(0, 5), tags: tags.slice(0, 10) };
}

function descriptionOf(w: Work): string | null {
	const raw = typeof w.description === "string" ? w.description : (w.description?.value ?? null);
	if (!raw) return null;
	// Descriptions are Markdown-ish, often with a "----------" footer listing other editions.
	const body = raw.split(/\n-{4,}\s*\n/)[0]!.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
	return plainText(body);
}

function quote(s: string): string {
	return `"${s.replace(/"/g, "")}"`;
}

export function createOpenlibrary(ctx: SourceContext): SourceAdapter {
	function search(params: Record<string, string>, cache: "search" | "browse" | "details", o?: CallOpts): Promise<SearchResponse> {
		const qs = new URLSearchParams({ ...params, fields: FIELDS });
		return ctx.http.json<SearchResponse>({
			source: "openlibrary",
			url: `${SITE}/search.json?${qs}`,
			cache,
			signal: o?.signal,
			priority: o?.priority,
		});
	}

	return {
		id: "openlibrary",
		name: "Open Library",
		kinds: ["book", "comic"],
		keys: [],
		hosts: ["openlibrary.org", "covers.openlibrary.org", "archive.org", "*.archive.org"],
		limits: { perSecond: 1, burst: 2 },
		browseSorts: ["trending", "popular", "top_rated", "new"],

		async search(q, kinds, o) {
			const limit = o?.limit ?? 10;
			const res = await search({ q, limit: String(Math.min(limit * 2, 40)) }, "search", o);
			if (!res || !Array.isArray(res.docs)) throw new SourceError("openlibrary", "bad_response", "Open Library sent an unexpected response.");
			const hits = res.docs
				.filter((d) => d.key && d.title)
				.map((d, i) => {
					const kind = kindFor(d, kinds);
					// Records with neither an author nor a cover are usually stray editions; keep them, but last.
					const weak = !d.author_name?.length && !d.cover_i;
					return kind ? { h: toHit(d, kind), weak, i } : null;
				})
				.filter((x): x is { h: CatalogHit; weak: boolean; i: number } => !!x);
			hits.sort((a, b) => Number(a.weak) - Number(b.weak) || a.i - b.i);
			return hits.slice(0, limit).map((x) => x.h);
		},

		async contents(id) {
			if (!/^OL\d+W$/.test(id)) return [];
			type Row = { label?: string; title?: string };
			const work = await ctx.http.json<{ table_of_contents?: Row[] }>({
				source: "openlibrary", url: `${SITE}/works/${id}.json`, cache: "details",
			});
			return numberedChapters((work.table_of_contents ?? []).map((r) => [r.label, r.title].filter(Boolean).join(" ")));
		},

		async details(sourceId, kind, o) {
			const id = sourceId.replace(/^\/works\//, "");
			if (!/^OL\d+W$/.test(id)) throw new SourceError("openlibrary", "notfound", "Not found.");
			const [work, found] = await Promise.all([
				ctx.http.json<Work>({ source: "openlibrary", url: `${SITE}/works/${id}.json`, cache: "details", signal: o?.signal, priority: o?.priority }),
				// The work record has author keys but not names; the search index has both, in one request.
				search({ q: `key:${quote(`/works/${id}`)}`, limit: "1" }, "details", o).catch(() => null),
			]);
			if (!work?.title) throw new SourceError("openlibrary", "bad_response", "Open Library sent an unexpected response.");
			const doc = found?.docs?.[0];

			let creators: Creator[] = (doc?.author_name ?? []).slice(0, 5).map((name) => ({ name, role: "author" }));
			if (!creators.length) {
				const keys = (work.authors ?? []).map((a) => a.author?.key).filter((k): k is string => !!k && k.startsWith("/authors/"));
				const names = await Promise.all(
					keys.slice(0, 2).map((k) =>
						ctx.http
							.json<{ name?: string }>({ source: "openlibrary", url: `${SITE}${k}.json`, cache: "details", signal: o?.signal, priority: o?.priority })
							.then((a) => a?.name ?? null)
							.catch(() => null),
					),
				);
				creators = names.filter((n): n is string => !!n).map((name) => ({ name, role: "author" }));
			}

			const subjects = work.subjects ?? doc?.subject ?? [];
			const resolvedKind: BuiltinKind = kind === "book" || kind === "comic" ? kind : isComic(subjects) ? "comic" : "book";
			const { genres, tags } = genresFromSubjects(subjects);
			const year = doc?.first_publish_year ?? (work.first_publish_date ? Number.parseInt(work.first_publish_date.slice(-4), 10) || null : null);
			const coverId = doc?.cover_i ?? (work.covers ?? []).find((c) => c > 0) ?? null;
			const pages = doc?.number_of_pages_median ?? null;

			const externalIds: SourceDetails["externalIds"] = [];
			if (doc?.isbn?.[0]) externalIds.push({ source: "isbn", id: doc.isbn[0] });
			for (const [site, ids] of Object.entries(work.identifiers ?? {})) if (ids[0]) externalIds.push({ source: site, id: ids[0] });

			const label = resolvedKind === "comic" ? "Comic" : "Book";
			return {
				...hit({
					source: "openlibrary",
					sourceId: id,
					kind: resolvedKind,
					title: work.title,
					altTitles: work.subtitle ? [`${work.title}: ${work.subtitle}`] : [],
					year,
					...coverUrls(coverId),
					creators,
					subtitle: pages ? `${label} · ${plural(pages, "page")}` : label,
				}),
				synopsis: descriptionOf(work),
				genres,
				tags,
				releaseDate: year ? String(year) : null,
				releaseStatus: year ? "finished" : null,
				totalUnits: null,
				unit: resolvedKind === "comic" ? "volume" : "none",
				seasonEpisodes: null,
				country: null,
				coverColor: null,
				sourceUrl: `${SITE}/works/${id}`,
				details: pages ? { pages } : {},
				externalIds,
				related: [],
			};
		},

		async browse(q: SourceBrowseQuery, o) {
			const comicsOnly = q.kinds.includes("comic") && !q.kinds.includes("book");
			// Plain "trending" uses Open Library's weekly trending list: what people are reading now.
			// Searching a subject sorted by trending gave odd picks (an 1848 novel, mostly untranslated titles).
			if (q.sort === "trending" && !q.genre && !q.yearFrom && !q.yearTo && !comicsOnly) {
				const qs = new URLSearchParams({ limit: String(BROWSE_PAGE), page: String(q.page) });
				const res = await ctx.http.json<{ works?: Doc[] }>({
					source: "openlibrary", url: `${SITE}/trending/weekly.json?${qs}`, cache: "browse", signal: o?.signal, priority: o?.priority,
				});
				if (!res || !Array.isArray(res.works)) throw new SourceError("openlibrary", "bad_response", "Open Library sent an unexpected response.");
				const hits = res.works.filter((d) => d.key && d.title && d.cover_i).map((d) => toHit(d, "book"));
				return { hits, hasMore: res.works.length === BROWSE_PAGE };
			}
			const subject = q.genre ? (GENRES[q.genre] ?? q.genre.toLowerCase()) : comicsOnly ? "graphic novels" : "fiction";
			const parts = [`subject:${quote(subject)}`];
			if (comicsOnly && q.genre) parts.push(`subject:${quote("graphic novels")}`);
			// "new" sorts by date, and Open Library has records dated decades ahead, so cap it at this year.
			const to = q.yearTo ?? (q.sort === "new" ? new Date().getFullYear() : null);
			if (q.yearFrom || to) parts.push(`first_publish_year:[${q.yearFrom ?? "*"} TO ${to ?? "*"}]`);
			const sort = q.sort === "popular" ? "readinglog" : q.sort === "top_rated" ? "rating" : q.sort;
			const res = await search({ q: parts.join(" "), sort, limit: String(BROWSE_PAGE), page: String(q.page) }, "browse", o);
			if (!res || !Array.isArray(res.docs)) throw new SourceError("openlibrary", "bad_response", "Open Library sent an unexpected response.");
			const hits = res.docs
				.filter((d) => d.key && d.title && d.cover_i) // a browse grid of blank covers isn't useful
				.map((d) => {
					const kind = kindFor(d, q.kinds.length ? q.kinds : ["book", "comic"]);
					return kind ? toHit(d, kind) : null;
				})
				.filter((h): h is CatalogHit => !!h);
			return { hits, hasMore: (res.numFound ?? 0) > q.page * BROWSE_PAGE };
		},

		async genres(kinds) {
			const names = Object.keys(GENRES);
			// Comics-only browsing gets the comic-flavoured subjects first.
			if (kinds.includes("comic") && !kinds.includes("book")) return ["Superheroes", "Manga", ...names.filter((n) => n !== "Superheroes" && n !== "Manga")];
			return names;
		},
	};
}
