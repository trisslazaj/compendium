// Hardcover: books, comics, and the web/light novels it has. GraphQL over POST with a personal
// access token (read:catalog scope). See docs/SPEC.md, "Hardcover and Open Library".
import type { BuiltinKind, Creator, Unit } from "../../shared/rpc";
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

const API = "https://api.hardcover.app/v1/graphql";
const MAX_GENRES = 6;
const MAX_TAGS = 10;

const SEARCH = `query Search($q: String!, $perPage: Int!) {
	search(query: $q, query_type: "Book", per_page: $perPage, page: 1) { results }
}`;

const DETAILS = `query Book($id: Int!) {
	books_by_pk(id: $id) {
		id title subtitle slug release_date release_year pages description book_category_id
		cached_image cached_tags cached_contributors
	}
}`;

/** Every series these books are in, with the books of each that have a number. Translations are books of their own here. */
const SERIES = `query Series($ids: [Int!]!) {
	books(where: { id: { _in: $ids } }) {
		id contributions { author_id }
		book_series(where: { compilation: { _eq: false } }) {
			featured
			series {
				id name
				book_series(where: { position: { _is_null: false }, book: { users_count: { _gt: 0 } } }, order_by: { position: asc }, limit: 1000) {
					position
					book {
						id title release_date release_year users_count canonical_id compilation book_category_id cached_image cached_contributors
						contributions { author_id }
						book_series { position series { id name } }
					}
				}
			}
		}
	}
}`;

const KIND_LABEL: Partial<Record<BuiltinKind, string>> = { book: "Book", comic: "Comic", web_novel: "Web novel", light_novel: "Light novel" };
const UNIT: Partial<Record<BuiltinKind, Unit>> = { book: "none", comic: "volume", web_novel: "chapter", light_novel: "volume" };

/** Hardcover book_category_id → kind: 4 comic, 9 web novel, 10 light novel, anything else a book. */
export function hardcoverKind(categoryId: number | null | undefined): BuiltinKind {
	if (categoryId === 4) return "comic";
	if (categoryId === 9) return "web_novel";
	if (categoryId === 10) return "light_novel";
	return "book";
}

/**
 * A search hit's kind. A specific category wins. Otherwise, when the search was scoped to one kind
 * (say, comics), that's a better guess than "book", but it's only a guess.
 */
function hitKind(categoryId: number | null | undefined, kinds: BuiltinKind[]): { kind: BuiltinKind; kindFrom: "source" | "heuristic" } {
	const fromSource = hardcoverKind(categoryId);
	if (fromSource !== "book") return { kind: fromSource, kindFrom: "source" };
	const scoped = kinds.filter((k) => k in KIND_LABEL);
	if (scoped.length === 1 && scoped[0] !== "book") return { kind: scoped[0]!, kindFrom: "heuristic" };
	return { kind: "book", kindFrom: "source" };
}

interface SearchDocument {
	id: string | number;
	title?: string;
	release_year?: number | null;
	author_names?: string[];
	image?: { url?: string | null; color?: string | null } | null;
	book_category_id?: number | null;
	alternative_titles?: string[];
}

interface Contributor {
	author?: { name?: string };
	contribution?: string | null;
}

interface Tag {
	tag?: string;
}

interface Book {
	id: number;
	title?: string;
	subtitle?: string | null;
	slug?: string | null;
	release_date?: string | null;
	release_year?: number | null;
	pages?: number | null;
	description?: string | null;
	book_category_id?: number | null;
	cached_image?: { url?: string | null; color?: string | null } | string | null;
	cached_tags?: Record<string, Tag[]> | string | null;
	cached_contributors?: Contributor[] | string | null;
}

interface SeriesBook extends Book {
	users_count?: number;
	canonical_id?: number | null;
	compilation?: boolean;
	contributions?: { author_id: number }[];
	book_series?: { position: number | null; series: { id: number; name: string } }[];
}

interface InSeries {
	featured?: boolean;
	series: { id: number; name: string; book_series: { position: number; book: SeriesBook }[] };
}

/** Hasura returns jsonb columns as objects, but tolerate JSON strings too. */
function json<T>(v: T | string | null | undefined): T | null {
	if (v == null) return null;
	if (typeof v !== "string") return v;
	try {
		return JSON.parse(v) as T;
	} catch {
		return null;
	}
}

const hex = (c: string | null | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null);

const subtitle = (kind: BuiltinKind, year: number | null) => [KIND_LABEL[kind], year].filter(Boolean).join(" · ");

function toHit(doc: SearchDocument, kinds: BuiltinKind[]): CatalogHit {
	const { kind, kindFrom } = hitKind(doc.book_category_id, kinds);
	const year = doc.release_year ?? null;
	const url = doc.image?.url ?? null;
	return hit({
		source: "hardcover",
		sourceId: String(doc.id),
		kind,
		kindFrom,
		title: doc.title ?? "",
		altTitles: (doc.alternative_titles ?? []).slice(0, 5),
		year,
		coverUrl: url,
		thumbUrl: url,
		creators: (doc.author_names ?? []).slice(0, 3).map((name) => ({ name, role: "Author" })),
		subtitle: subtitle(kind, year),
	});
}

/** Authors, illustrators and editors; narrators and translators belong to an edition, not the work. */
function contributors(list: Contributor[] | null): Creator[] {
	const out: Creator[] = [];
	for (const c of list ?? []) {
		const name = c.author?.name;
		const role = c.contribution?.trim() || "Author";
		if (!name || /narrat|translat/i.test(role)) continue;
		if (!out.some((o) => o.name === name && o.role === role)) out.push({ name, role });
	}
	return out.slice(0, 6);
}

function toDetails(b: Book, today: string): SourceDetails {
	const kind = hardcoverKind(b.book_category_id);
	const image = json(b.cached_image);
	const tags = json(b.cached_tags) ?? {};
	const names = (key: string, max: number) => [...new Set((tags[key] ?? []).map((t) => t.tag).filter((t): t is string => !!t))].slice(0, max);
	const year = b.release_year ?? (b.release_date ? Number(b.release_date.slice(0, 4)) : null);
	const releaseDate = b.release_date || (year ? String(year) : null);
	return {
		...toHit({ id: b.id, title: b.title, release_year: year, image, book_category_id: b.book_category_id }, [kind]),
		creators: contributors(json(b.cached_contributors)),
		synopsis: plainText(b.description),
		genres: names("Genre", MAX_GENRES),
		tags: names("Tag", MAX_TAGS),
		releaseDate,
		releaseStatus: releaseDate ? (releaseDate > today ? "upcoming" : "finished") : null,
		totalUnits: null,
		unit: UNIT[kind] ?? "none",
		seasonEpisodes: null,
		country: null,
		coverColor: hex(image?.color),
		sourceUrl: b.slug ? `https://hardcover.app/books/${b.slug}` : null,
		details: b.pages ? { pages: b.pages } : {},
		externalIds: [],
		related: [],
	};
}

/** One book for each whole number: the one most people have, which leaves out translations and split editions. */
function numbered(s: InSeries["series"]): Map<number, SeriesBook> {
	const at = new Map<number, SeriesBook>();
	const better = (a: SeriesBook, b: SeriesBook) => Number(!b.compilation) - Number(!a.compilation) || (b.users_count ?? 0) - (a.users_count ?? 0);
	const ids = new Set(s.book_series.map((x) => x.book.id));
	for (const { position, book } of s.book_series) {
		if (!Number.isInteger(position) || position < 1) continue;
		// A translation of something else on the list.
		if (book.canonical_id && ids.has(book.canonical_id)) continue;
		const there = at.get(position);
		if (!there || better(there, book) > 0) at.set(position, book);
	}
	return at;
}

/** Not out yet, or nobody knows when. */
function isExtra(b: SeriesBook) {
	const today = new Date().toISOString().slice(0, 10);
	return b.release_date ? b.release_date > today : !b.release_year || b.release_year > Number(today.slice(0, 4));
}

const readers = (books: SeriesBook[]) => books.map((b) => b.users_count ?? 0).sort((a, b) => a - b)[books.length >> 1] ?? 0;

/** A book hardly anyone has, among ones many do: usually a mistake in the list. */
const stray = (b: SeriesBook, among: SeriesBook[]) => !isExtra(b) && (b.users_count ?? 0) * 30 < readers(among);

/**
 * A book's series, of the several it can be in ("The Farseer Trilogy", "The Realm of the Elderlings", the
 * French split edition): the longest that numbers its books 1, 2, 3… with none missing, is mostly by the
 * same people, and is one people actually read.
 */
function seriesOf(book: { contributions?: { author_id: number }[]; book_series?: InSeries[] }): SourceSeries | null {
	const by = new Set((book.contributions ?? []).map((c) => c.author_id));
	const ours = (b: SeriesBook) => (b.contributions ?? []).some((c) => by.has(c.author_id));
	const all = (book.book_series ?? []).map((s) => {
		const list = [...numbered(s.series)].sort(([a], [b]) => a - b);
		const books = list.map(([, b]) => b);
		while (books.length && stray(books.at(-1)!, books)) books.pop();
		return { ...s.series, featured: !!s.featured, last: list[books.length - 1]?.[0] ?? 0, books };
	});
	const known = Math.max(0, ...all.map((s) => readers(s.books)));
	const best = all
		.filter((s) => s.books.length > 1 && s.books.length === s.last && s.books.filter(ours).length * 3 >= s.books.length * 2 && readers(s.books) * 10 >= known && s.books.every((b) => !stray(b, s.books)))
		.sort((a, b) => b.books.length - a.books.length || Number(b.featured) - Number(a.featured) || a.id - b.id)[0];
	if (!best) return null;
	const sets = setsWithin(best.id, best.books);
	return {
		id: String(best.id),
		name: best.name,
		titles: best.books.map((b, i) => ({
			hit: toHit({ id: b.id, title: b.title, release_year: b.release_year, image: json(b.cached_image), book_category_id: b.book_category_id, author_names: contributors(json(b.cached_contributors)).map((c) => c.name) }, []),
			...(sets && { set: sets[i] }),
			extra: isExtra(b),
		})),
	};
}

/** The smaller series a long one is made of, by book, when they cover all of it one after another. */
function setsWithin(id: number, books: SeriesBook[]): string[] | null {
	const runs = new Map<number, { name: string; at: number[] }>();
	books.forEach((b, i) => {
		for (const s of b.book_series ?? []) {
			if (s.series.id === id || !Number.isInteger(s.position)) continue;
			const run = runs.get(s.series.id) ?? { name: s.series.name, at: [] };
			// Only while it counts up along with the long one.
			if (s.position === run.at.length + 1 && (!run.at.length || run.at.at(-1) === i - 1)) run.at.push(i);
			runs.set(s.series.id, run);
		}
	});
	const names: string[] = [];
	for (const run of [...runs.values()].filter((r) => r.at.length > 1).sort((a, b) => b.at.length - a.at.length))
		if (run.at.length < books.length && run.at.every((i) => !names[i])) for (const i of run.at) names[i] = run.name;
	return new Set(names).size > 1 && books.every((_, i) => names[i]) ? names : null;
}

export function createHardcover(ctx: SourceContext): SourceAdapter {
	async function gql<T>(query: string, variables: Record<string, unknown>, cache: CacheKind, o?: CallOpts): Promise<T> {
		const raw = await ctx.secret("hardcover_token");
		const token = raw?.replace(/^Bearer\s+/i, "").trim();
		if (!token) throw new SourceError("hardcover", "auth", "Add your Hardcover token in Settings.");
		const res = await ctx.http.json<{ data?: T; errors?: { message?: string; extensions?: { code?: string } }[] }>({
			source: "hardcover",
			url: API,
			method: "POST",
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
			body: JSON.stringify({ query, variables }),
			cache,
			signal: o?.signal,
			priority: o?.priority,
		});
		// GraphQL reports failures with a 200 and an errors list.
		if (res?.errors?.length) {
			const e = res.errors[0]!;
			const text = `${e.message ?? ""} ${e.extensions?.code ?? ""}`;
			if (/invalid[_ ]token|jwt|unauthori[sz]ed|access[- ]denied/i.test(text)) {
				throw new SourceError("hardcover", "auth", "Hardcover didn't accept the token. It may have expired.");
			}
			if (/throttl|rate limit|too many/i.test(text)) throw new SourceError("hardcover", "throttled", "Hardcover is rate-limiting.");
			throw new SourceError("hardcover", "bad_response", `Hardcover: ${e.message ?? "unknown error"}`);
		}
		if (!res?.data) throw new SourceError("hardcover", "bad_response", "Hardcover sent an empty answer.");
		return res.data;
	}

	async function search(q: string, perPage: number, cache: CacheKind, o?: CallOpts) {
		const data = await gql<{ search?: { results?: unknown } }>(SEARCH, { q, perPage }, cache, o);
		const results = json(data.search?.results as { hits?: { document?: SearchDocument }[] } | string | null);
		return (results?.hits ?? []).map((h) => h.document).filter((d): d is SearchDocument => !!d && d.id != null);
	}

	return {
		id: "hardcover",
		name: "Hardcover",
		kinds: ["book", "comic", "web_novel", "light_novel"],
		keys: ["hardcover_token"],
		hosts: ["api.hardcover.app", "assets.hardcover.app"],
		limits: { perSecond: 1, burst: 10, perDay: 5000 },

		async search(query, kinds, o) {
			const q = query.trim();
			if (!q) return [];
			const docs = await search(q, Math.min(o?.limit ?? 10, 25), "search", o);
			return docs.map((d) => toHit(d, kinds));
		},

		async details(sourceId, _kind, o) {
			if (!/^\d+$/.test(sourceId)) throw new SourceError("hardcover", "notfound", `Not a Hardcover id: ${sourceId}`);
			const data = await gql<{ books_by_pk?: Book | null }>(DETAILS, { id: Number(sourceId) }, "details", o);
			if (!data.books_by_pk) throw new SourceError("hardcover", "notfound", "Hardcover doesn't have that book.");
			return toDetails(data.books_by_pk, new Date().toISOString().slice(0, 10));
		},

		async series(sourceIds, o) {
			const found = new Map<string, SourceSeries>();
			const ids = sourceIds.filter((id) => /^\d+$/.test(id)).map(Number);
			// A few at a time: one answer holds every book of every series they're in.
			for (let i = 0; i < ids.length; i += 4) {
				const data = await gql<{ books?: (Book & { contributions?: { author_id: number }[]; book_series?: InSeries[] })[] }>(SERIES, { ids: ids.slice(i, i + 4) }, "details", o);
				for (const b of data.books ?? []) {
					const s = seriesOf(b);
					if (s) found.set(String(b.id), s);
				}
			}
			return found;
		},

		async test() {
			await search("dune", 1, "none");
		},
	};
}
