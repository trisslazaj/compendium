// The contract every data source implements. The rest of the app never knows which API a work came from.
// See docs/SPEC.md, "Sources". Adapters are plain TypeScript running in the main process (Bun).
import type { BrowseSort, BuiltinKind, CatalogHit, ReleaseStatus, SourceId, Unit, WorkDetails } from "../../shared/rpc";
import type { SecretAccount } from "../secrets";

export type { BrowseSort, CatalogHit, SourceId };

/** Which cache a response goes in (TTLs from the spec): search 24 h, browse 6 h, details 30 days. */
export type CacheKind = "search" | "browse" | "details" | "none";

export interface SourceRequest {
	source: SourceId;
	url: string;
	method?: "GET" | "POST";
	headers?: Record<string, string>;
	body?: string;
	cache?: CacheKind;
	signal?: AbortSignal;
	priority?: "interactive" | "background";
}

export type SourceErrorKind = "network" | "throttled" | "auth" | "notfound" | "bad_response" | "cancelled" | "not_allowed";

export class SourceError extends Error {
	constructor(
		public readonly source: SourceId,
		public readonly kind: SourceErrorKind,
		message: string,
	) {
		super(message);
		this.name = "SourceError";
	}
}

/**
 * How adapters reach the network. Every call goes through the source's rate limiter, the api_cache,
 * the host allowlist (checked on every redirect hop) and throttle handling (429/503/412, Retry-After).
 * Implemented in src/core/net/sourceFetch.ts.
 */
export interface SourceHttp {
	json<T = unknown>(r: SourceRequest): Promise<T>;
	text(r: SourceRequest): Promise<string>;
}

export interface SourceContext {
	http: SourceHttp;
	/** API keys from the Keychain. Never log these. */
	secret(account: SecretAccount): Promise<string | null>;
	/** Store a non-secret value (e.g. IGDB token expiry) in settings. */
	setSecret?(account: SecretAccount, value: string): Promise<void>;
}

export interface CallOpts {
	signal?: AbortSignal;
	priority?: "interactive" | "background";
	limit?: number;
}

/** A hit with everything the detail page and the works table need. */
export interface SourceDetails extends CatalogHit {
	synopsis: string | null; // plain text: HTML stripped
	genres: string[];
	tags: string[];
	releaseDate: string | null; // YYYY, YYYY-MM or YYYY-MM-DD
	releaseStatus: ReleaseStatus | null;
	totalUnits: number | null;
	unit: Unit;
	seasonEpisodes: number[] | null; // shows: episodes per season, specials excluded
	country: string | null;
	coverColor: string | null;
	sourceUrl: string | null;
	details: WorkDetails;
	externalIds: { source: string; id: string }[];
	related: { relation: "adaptation_of" | "sequel_of"; source: SourceId; sourceId: string; kind: BuiltinKind; title: string | null }[];
}

/** Everything in a series, in the order it comes. */
export interface SourceSeries {
	id: string;
	name: string;
	titles: SeriesTitle[];
}

export interface SeriesTitle {
	hit: CatalogHit;
	/** The smaller series it belongs to within this one: "The Farseer Trilogy". */
	set?: string;
	/** Only listed if you have it: not out yet, or hardly known. */
	extra?: boolean;
	/** Another edition of this title (a remaster, a port), which only one of them stands for. */
	editionOf?: string;
}

export interface SourceBrowseQuery {
	kinds: BuiltinKind[];
	sort: BrowseSort;
	genre?: string | null;
	yearFrom?: number | null;
	yearTo?: number | null;
	tag?: string | null;
	page: number; // 1-based, in the source's own page size
}

export interface SourceAdapter {
	id: SourceId;
	name: string;
	kinds: BuiltinKind[];
	/** Keychain accounts this source needs. Empty for keyless sources. */
	keys: SecretAccount[];
	/** Hosts this source's API and images live on. Added to the allowlist. */
	hosts: string[];
	/** Requests per second ceiling, burst and concurrency (see the spec's rate-limit table). */
	limits: { perSecond: number; burst: number; concurrency?: number; perDay?: number };
	search(q: string, kinds: BuiltinKind[], o?: CallOpts): Promise<CatalogHit[]>;
	/** Other verified artwork for the same source id, requested only after the primary image fails. */
	coverAlternatives?(sourceId: string): AsyncIterable<string>;
	contents?(sourceId: string, season: number): Promise<import("../../shared/contents").Part[]>;
	details(sourceId: string, kind: BuiltinKind, o?: CallOpts): Promise<SourceDetails>;
	/** The series each of these titles is in, with everything in it. Titles in none are left out. */
	series?(sourceIds: string[], o?: CallOpts): Promise<Map<string, SourceSeries>>;
	browse?(q: SourceBrowseQuery, o?: CallOpts): Promise<{ hits: CatalogHit[]; hasMore: boolean }>;
	browseSorts?: BrowseSort[];
	genres?(kinds: BuiltinKind[]): Promise<string[]>;
	/** Cheap request that proves the key works (Settings "Test"). */
	test?(): Promise<void>;
}

/** Helper for adapters: a hit with the fields the core fills in left empty. */
export function hit(h: Omit<CatalogHit, "inLibrary" | "subtitle" | "altTitles" | "creators" | "kindFrom"> & Partial<CatalogHit>): CatalogHit {
	return { kindFrom: "source", altTitles: [], creators: [], subtitle: null, inLibrary: null, ...h };
}

/** Strips HTML tags and decodes common entities from source synopses. Never render source HTML. */
export function plainText(html: string | null | undefined): string | null {
	if (!html) return null;
	const text = html
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/p>/gi, "\n\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
		.replace(/\n{3,}/g, "\n\n")
		.trim();
	return text || null;
}
