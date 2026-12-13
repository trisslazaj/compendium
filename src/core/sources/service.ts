// The sources service: search fan-out, the image cache, previews, adding from hits, rematching and
// browse. Everything the UI asks of a source comes through here; adapters never see the database.
import { z } from "zod";
import type { BrowseOptions, BrowseSort, BuiltinKind, CatalogHit, CoreApi, HitRef, Kind, SearchPlanItem, WorkView } from "../../shared/rpc";
import { setCover } from "../covers";
import { transaction, type Db } from "../db/database";
import { nowIso, type Clock } from "../db/time";
import * as entries from "../entries";
import { BUILTIN_KINDS, isBuiltinKind } from "../../shared/kinds";
import { BuiltinKind as BuiltinKindZ, Status as StatusZ } from "../kinds";
import { getKinds } from "../customKinds";
import { listLibrary, mediumGroups } from "../library";
import { isAllowedUrl } from "../net/allowlist";
import type { FetchFn } from "../net/http";
import { createImageCache } from "../net/images";
import { pruneApiCache } from "../net/sourceFetch";
import { confirmSuggestionLink, findSuggestion, suggestionKind, SuggestionKeyZ } from "../relations";
import type { SecretStore } from "../secrets";
import { getWorkRow } from "../works";
import { createSourceRegistry, searchOrder, type AdapterFactory, type QueueStatus } from "./registry";
import { cleanDetails, findWorkBySource, upsertWorkFromDetails } from "./store";
import { SourceError, type SourceAdapter, type SourceDetails } from "./types";

export interface SourceServiceDeps {
	db: Db;
	dataDir: string;
	secrets: SecretStore;
	clock?: Clock;
	/** Injected in tests; defaults to global fetch. */
	fetch?: FetchFn;
	/** Called when a source's queue backs up or recovers, for the window's rate-limit line ("Kitsu is rate-limiting, 4 lookups queued"). */
	onQueue?: (status: QueueStatus) => void;
	onCoverMiss?: () => void;
	/** Tests: replace the 9 real adapters. */
	factories?: AdapterFactory[];
	/** Tests: so throttle retries don't really wait. */
	sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

type Api = Pick<
	CoreApi,
	| "getContents"
	| "searchPlan"
	| "searchLibrary"
	| "searchSource"
	| "cancel"
	| "cacheImage"
	| "previewHit"
	| "addFromHit"
	| "rematchWork"
	| "browseOptions"
	| "browse"
	| "testSource"
	| "confirmLinkSuggestion"
	| "addWorkToLibrary"
>;

export interface SourceService extends Api {
	/** For import matching: search the primary source(s) for these kinds, background priority. */
	searchForImport(q: string, kinds: Kind[], year?: number | null): Promise<CatalogHit[]>;
	/** For import commit: fetch details and store the work (no entry). Returns the work id. */
	upsertWorkFromHit(ref: HitRef): Promise<string>;
	/** Downloads and stores a work's cover from its URL through the image cache and rate limiters. Never throws. Used after a restore. */
	storeCover(workId: string, coverUrl: string | null, refill?: boolean): Promise<void>;
}

const SEARCH_LIMIT = 8;
const BROWSE_PAGE_SIZE = 30;
/** Stop assembling a browse page after this many source pages, even if it's short. */
const MAX_BROWSE_PAGES = 6;
const ALL_SORTS: BrowseSort[] = ["trending", "popular", "top_rated", "new"];
const HOUR = 3600_000;

// Hits come from sources, so their kind is always a built-in one.
const HitRefZ = z.object({ source: z.string().min(1).max(40), sourceId: z.string().min(1).max(300), kind: BuiltinKindZ });
const AddZ = HitRefZ.extend({ status: StatusZ, rating: z.number().int().min(2).max(10).nullable().optional() });

/** Short, plain words for the UI. Raw server details stay out of it. */
export function sourceMessage(e: unknown, name: string): string {
	if (e instanceof SourceError) {
		switch (e.kind) {
			case "cancelled":
				return "Cancelled.";
			case "throttled":
				return `${name} is rate-limiting. Try again in a moment.`;
			case "auth":
				return `${name} rejected the API key. Check it in Settings.`;
			case "notfound":
				return `${name} doesn't have that title.`;
			case "network":
				return `Couldn't reach ${name}. Check your connection.`;
			case "not_allowed":
				return `${name} tried to reach a server Compendium doesn't trust.`;
			case "bad_response":
				return `${name} sent something unexpected.`;
		}
	}
	if (e instanceof Error && e.name === "AbortError") return "Cancelled.";
	if (e instanceof z.ZodError) return e.issues.map((i) => i.message).join("; ");
	if (e instanceof entries.EntryError) return e.message;
	return e instanceof Error && e.message ? `${name}: ${e.message}` : `${name} didn't answer.`;
}

export function createSourceService(deps: SourceServiceDeps): SourceService {
	const { db, clock } = deps;
	const registry = createSourceRegistry({
		db,
		secrets: deps.secrets,
		fetch: deps.fetch,
		clock,
		factories: deps.factories,
		sleep: deps.sleep,
		onQueue: deps.onQueue,
	});
	const images = createImageCache({ db, dataDir: deps.dataDir, hosts: () => registry.hosts(), fetch: deps.fetch, clock });
	const entryCtx = { db, clock, origin: "app" as const };
	const coverCtx = { db, dataDir: deps.dataDir, clock, fetch: deps.fetch };
	const requests = new Map<string, Set<AbortController>>();
	const genreCache = new Map<string, string[]>();

	// Housekeeping: stale API answers and the image cache's size cap, now and every hour.
	const housekeeping = () => {
		try {
			pruneApiCache(db, clock);
			images.evict();
		} catch {
			// the database may already be closed (tests, quitting)
		}
	};
	housekeeping();
	const timer = setInterval(housekeeping, HOUR);
	(timer as { unref?: () => void }).unref?.();

	// --- helpers -------------------------------------------------------------------

	function track(requestId: string) {
		const ctrl = new AbortController();
		let set = requests.get(requestId);
		if (!set) requests.set(requestId, (set = new Set()));
		set.add(ctrl);
		return {
			signal: ctrl.signal,
			done() {
				const s = requests.get(requestId);
				s?.delete(ctrl);
				if (s && s.size === 0) requests.delete(requestId);
			},
		};
	}

	// The renderer only knows the requested URL. Associate lazy thumbnails with their exact game id.
	const gameImages = new Map<string, string>();
	function rememberGameImage(h: CatalogHit) {
		if (h.source !== "igdb") return;
		for (const url of [h.coverUrl, h.thumbUrl]) {
			if (!url) continue;
			gameImages.set(url, h.sourceId);
			if (gameImages.size > 4096) gameImages.delete(gameImages.keys().next().value!);
		}
	}

	type LibraryMatch = { workId: string; entryId: string | null };

	/** Fills hit.inLibrary: the same source id, any known external id, then title + year + kind. */
	function markInLibrary(hits: CatalogHit[]): CatalogHit[] {
		const bySource = db.query(
			"SELECT w.id AS workId, e.id AS entryId FROM works w LEFT JOIN entries e ON e.work_id = w.id WHERE w.source = ? AND w.source_id = ?",
		);
		const byIds = db.query(
			"SELECT wi.work_id AS workId, e.id AS entryId FROM work_ids wi LEFT JOIN entries e ON e.work_id = wi.work_id WHERE wi.source = ? AND wi.source_id = ?",
		);
		const byTitle = db.query(
			`SELECT w.id AS workId, e.id AS entryId FROM works w JOIN entries e ON e.work_id = w.id
			 WHERE w.kind = ? AND w.year = ? AND lower(w.title) = lower(?) LIMIT 1`,
		);
		return hits.map((h) => {
			rememberGameImage(h);
			const match =
				(bySource.get(h.source, h.sourceId) as LibraryMatch | null) ??
				(byIds.get(h.source, h.sourceId) as LibraryMatch | null) ??
				(h.year !== null ? (byTitle.get(h.kind, h.year, h.title.trim()) as LibraryMatch | null) : null);
			return { ...h, inLibrary: match ? { workId: match.workId, entryId: match.entryId ?? null } : null };
		});
	}

	function adapterFor(source: string): SourceAdapter {
		const a = registry.get(source);
		if (!a) throw new Error(`Unknown source "${source}".`);
		return a;
	}

	/** Details for a hit, with ids normalised so the hit's own id is always recorded. */
	async function fetchDetails(adapter: SourceAdapter, ref: { sourceId: string; kind: BuiltinKind }, priority: "interactive" | "background") {
		const d = await adapter.details(ref.sourceId, ref.kind, { priority });
		const details: SourceDetails = { ...d, source: d.source ?? adapter.id, sourceId: d.sourceId ? String(d.sourceId) : ref.sourceId };
		// Some sources resolve a hit to another id on details (a MusicBrainz release to its release group).
		if (details.sourceId !== ref.sourceId) details.externalIds = [...(details.externalIds ?? []), { source: adapter.id, id: ref.sourceId }];
		return details;
	}

	/** Keep every candidate on the normal image allowlist, rate limiter, disk cache and in-flight deduplication path. */
	async function* coverFiles(url: string | null, gameId?: string | null) {
		if (url) {
			const cached = await images.cacheImageFile(url);
			if (cached) yield { ...cached, url };
		}
		const igdb = gameId && registry.get("igdb");
		if (!igdb || !igdb.coverAlternatives || !gameId) return;
		for await (const alt of igdb.coverAlternatives(gameId)) {
			if (alt === url) continue;
			const cached = await images.cacheImageFile(alt);
			if (cached) yield { ...cached, url: alt };
		}
	}

	async function cachedArt(url: string | null, gameId?: string) {
		for await (const file of coverFiles(url, gameId)) return file.src;
		return null;
	}

	/** A cover failure must never roll back a successful add. */
	async function storeCover(workId: string, coverUrl: string | null, refill = false) {
		const row = getWorkRow(db, workId);
		if (!row) return;
		const gameId = row.source === "igdb" ? row.source_id : null;
		if (!coverUrl && !gameId) return;
		if (refill && row.cover_url !== coverUrl) return;
		try {
			if (gameId && JSON.parse(row.overrides || "{}").cover) return;
			for await (const file of coverFiles(coverUrl, gameId)) {
				try {
					await setCover(coverCtx, workId, { path: file.path }, { url: file.url, expected: row });
					return;
				} catch {
					// An undecodable image may still have a usable alternative.
				}
			}
			// Keep the original direct retry for other providers. Do not repeat a blocked IGDB request.
			if (!gameId && coverUrl && isAllowedUrl(new URL(coverUrl), registry.hosts())) {
				await setCover(coverCtx, workId, { url: coverUrl });
				return;
			}
		} catch {
			// Offline or no alternate artwork.
		}
		if (gameId && !refill) deps.onCoverMiss?.();
	}

	/** Inserts the entry, or updates the status of the one already there. Never a duplicate. */
	function addOrUpdateEntry(workId: string, status: z.infer<typeof StatusZ>, rating: number | null | undefined): string {
		return transaction(db, () => {
			const existing = entries.getEntryForWork(db, workId);
			if (!existing) return entries.insertEntry(entryCtx, workId, { status, rating: rating ?? null });
			const patch: Parameters<typeof entries.updateEntry>[2] = { status };
			if (rating !== undefined && rating !== null) patch.rating = rating;
			entries.updateEntry(entryCtx, existing.id, patch);
			return existing.id;
		});
	}

	type BrowsePlan = { adapter: SourceAdapter | null; kinds: BuiltinKind[]; missing: SourceAdapter[] };

	async function planBrowse(group: string): Promise<BrowsePlan> {
		// The groups the UI shows, trailing "Other" included.
		const g = mediumGroups(db, getKinds(db)).find((x) => x.id === group);
		let candidates = registry.browseCandidates(group);
		if (candidates.length === 0 && g) {
			// A group you made yourself: try the sources that search its kinds.
			const ids = [...new Set(g.kinds.flatMap(searchOrder))];
			candidates = ids.map((id) => registry.get(id)).filter((a): a is SourceAdapter => !!a);
		}
		candidates = candidates.filter((a) => typeof a.browse === "function");
		const enabled = await Promise.all(candidates.map((a) => registry.isEnabled(a.id)));
		const adapter = candidates.find((_, i) => enabled[i]) ?? null;
		const missing = candidates.filter((a, i) => !enabled[i] && a.keys.length > 0);
		const groupKinds = (g?.kinds ?? []).filter(isBuiltinKind); // a custom kind has nothing to browse
		const kinds = adapter ? groupKinds.filter((k) => adapter.kinds.includes(k)) : groupKinds;
		return { adapter, kinds: kinds.length ? kinds : (adapter?.kinds ?? groupKinds), missing };
	}

	async function genresFor(adapter: SourceAdapter, kinds: BuiltinKind[]): Promise<string[]> {
		if (!adapter.genres) return [];
		const key = `${adapter.id}:${kinds.join(",")}`;
		const hit = genreCache.get(key);
		if (hit) return hit;
		try {
			const list = await adapter.genres(kinds);
			genreCache.set(key, list);
			return list;
		} catch {
			return []; // try again next time
		}
	}

	const missingKeyMessage = (missing: SourceAdapter[]) =>
		missing.length
			? `Add a ${missing.map((a) => a.name).join(" or ")} key in Settings to browse this.`
			: "Nothing can browse this yet.";

	// --- the service -----------------------------------------------------------------

	return {
		storeCover,

		async getContents({ workId, season }) {
			const row = getWorkRow(db, workId);
			if (!row || !Number.isInteger(season) || season < 1 || season > 1000) return [];
			if (row.kind === "book") {
				const saved = JSON.parse(row.details).chapters;
				if (saved?.length) return saved;
				if (row.source !== "openlibrary") return [];
			} else if (row.kind !== "show" || !["tvmaze", "tmdb"].includes(row.source)) return [];
			const adapter = registry.get(row.source);
			if (!adapter?.contents || !row.source_id) return [];
			if (row.source === "tmdb") {
				// A linked IMDb id permits a precise keyless fallback. Never match by title.
				const link = db.query("SELECT source_id FROM work_ids WHERE work_id=? AND source='imdb'").get(workId) as {source_id: string} | null;
				const fallback = registry.get("tvmaze");
				if (link && /^tt\d+$/.test(link.source_id) && fallback?.contents) {
					if (await registry.isEnabled("tmdb")) {
						const list = await adapter.contents(row.source_id, season).catch(() => []);
						if (list.length) return list;
					}
					return fallback.contents(link.source_id, season);
				}
			}
			return (await registry.isEnabled(row.source)) ? adapter.contents(row.source_id, season) : [];
		},

		async searchPlan(p) {
			// Custom kinds drop out here: no source searches them.
			const scope = p.scope === "all" ? [...BUILTIN_KINDS] : (p.scope ?? []).filter(isBuiltinKind);
			const plan = new Map<string, SearchPlanItem>();
			for (const kind of scope) {
				const primary = (await registry.searchChain(kind))[0];
				if (!primary) continue;
				const item = plan.get(primary.id) ?? { source: primary.id, name: primary.name, kinds: [] };
				item.kinds.push(kind);
				plan.set(primary.id, item);
			}
			return [...plan.values()];
		},

		async searchLibrary(p) {
			const q = String(p.q ?? "").trim().slice(0, 200);
			if (!q) return [];
			return listLibrary(db, { status: "all", q, sort: "updated" }).cards.slice(0, SEARCH_LIMIT);
		},

		async searchSource(p) {
			const adapter = registry.get(p.source);
			if (!adapter) return { hits: [], error: "Unknown source." };
			const q = String(p.q ?? "").trim();
			if (!q) return { hits: [], error: null };
			if (!(await registry.isEnabled(adapter.id))) return { hits: [], error: `${adapter.name} needs an API key. Add it in Settings.` };
			const wanted = (p.kinds ?? []).filter(isBuiltinKind).filter((k) => adapter.kinds.includes(k));
			const kinds = wanted.length ? wanted : adapter.kinds;
			const t = track(String(p.requestId));
			try {
				const hits = await adapter.search(q, kinds, { signal: t.signal, priority: "interactive", limit: SEARCH_LIMIT });
				return { hits: markInLibrary(hits.slice(0, SEARCH_LIMIT)), error: null };
			} catch (e) {
				// A cancelled search is superseded by a newer one: nothing to report.
				if (t.signal.aborted) return { hits: [], error: null };
				return { hits: [], error: sourceMessage(e, adapter.name) };
			} finally {
				t.done();
			}
		},

		async cancel(p) {
			const set = requests.get(String(p.requestId));
			if (set) {
				for (const c of set) c.abort();
				requests.delete(String(p.requestId));
			}
			return { ok: true };
		},

		async cacheImage(p) {
			const url = String(p.url ?? "");
			return { src: await cachedArt(url, gameImages.get(url)) };
		},

		async previewHit(p) {
			const parsed = HitRefZ.safeParse(p);
			if (!parsed.success) return { error: "That isn't a title Compendium can look up." };
			const ref = parsed.data;
			const adapter = registry.get(ref.source);
			if (!adapter) return { error: "Unknown source." };
			try {
				const d = await fetchDetails(adapter, ref, "interactive");
				const c = cleanDetails(d);
				const gameId = d.source === "igdb" ? d.sourceId : undefined;
				const [full, thumb] = await Promise.all([cachedArt(c.coverUrl, gameId), cachedArt(d.thumbUrl ?? c.coverUrl, gameId)]);
				const now = nowIso(clock);
				const work: WorkView = {
					id: `${adapter.id}:${d.sourceId}`,
					kind: c.kind,
					title: c.title,
					altTitles: c.altTitles,
					year: c.year,
					releaseDate: c.releaseDate,
					releaseStatus: c.releaseStatus,
					creators: c.creators,
					genres: c.genres,
					tags: c.tags,
					synopsis: c.synopsis,
					country: c.country,
					totalUnits: c.totalUnits,
					unit: c.unit,
					seasonEpisodes: c.seasonEpisodes,
					details: c.details,
					cover: { thumb: thumb ?? full, full: full ?? thumb },
					coverColor: c.coverColor,
					source: adapter.id,
					sourceUrl: c.sourceUrl,
					editable: false,
					createdAt: now,
					updatedAt: now,
				};
				const workId = findWorkBySource(db, ref.source, ref.sourceId) ?? findWorkBySource(db, adapter.id, d.sourceId);
				return { work, inLibrary: workId ? { workId } : null };
			} catch (e) {
				return { error: sourceMessage(e, adapter.name) };
			}
		},

		async addFromHit(p) {
			const parsed = AddZ.safeParse(p);
			if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
			const { status, rating, ...ref } = parsed.data;
			const adapter = registry.get(ref.source);
			if (!adapter) return { ok: false, error: "Unknown source." };
			let workId = findWorkBySource(db, ref.source, ref.sourceId);
			try {
				if (!workId) {
					const d = await fetchDetails(adapter, ref, "interactive");
					workId = transaction(db, () => upsertWorkFromDetails(db, d, clock));
					await storeCover(workId, cleanDetails(d).coverUrl);
				} else {
					// Already stored (an earlier add, or an import): fill in a missing cover, keep the rest.
					const row = getWorkRow(db, workId);
					if (row && !row.cover_file) await storeCover(workId, row.cover_url);
				}
				const entryId = addOrUpdateEntry(workId, status, rating);
				return { ok: true, workId, entryId };
			} catch (e) {
				return { ok: false, error: sourceMessage(e, adapter.name) };
			}
		},

		async rematchWork(p) {
			const parsed = HitRefZ.extend({ workId: z.string().min(1) }).safeParse(p);
			if (!parsed.success) return { ok: false, error: "That isn't a title Compendium can look up." };
			const { workId, ...ref } = parsed.data;
			const work = getWorkRow(db, workId);
			if (!work) return { ok: false, error: "That work no longer exists." };
			const adapter = registry.get(ref.source);
			if (!adapter) return { ok: false, error: "Unknown source." };
			const taken = "Another work in your library is already linked to that title.";
			const other = findWorkBySource(db, ref.source, ref.sourceId);
			if (other && other !== workId) return { ok: false, error: taken };
			try {
				const d = await fetchDetails(adapter, ref, "interactive");
				const clash = db.query("SELECT id FROM works WHERE source = ? AND source_id = ? AND id != ?").get(d.source, d.sourceId, workId);
				if (clash) return { ok: false, error: taken };
				transaction(db, () => upsertWorkFromDetails(db, d, clock, { workId }));
				await storeCover(workId, cleanDetails(d).coverUrl);
				return { ok: true };
			} catch (e) {
				return { ok: false, error: sourceMessage(e, adapter.name) };
			}
		},

		async browseOptions(p): Promise<BrowseOptions> {
			const group = String(p.group ?? "");
			const plan = await planBrowse(group);
			const a = plan.adapter;
			let note: string | null = null;
			if (!a) note = missingKeyMessage(plan.missing);
			else if (group === "novels") note = "Light novels only. Web novels can't be browsed.";
			else if (group === "music") note = "Pick a tag, like hip-hop or jazz.";
			return {
				group,
				sources: a ? [{ id: a.id, name: a.name }] : [],
				sorts: a ? (a.browseSorts ?? ALL_SORTS) : [],
				genres: a ? await genresFor(a, plan.kinds) : [],
				missingKeys: plan.missing.map((m) => ({ id: m.id, name: m.name })),
				note,
			};
		},

		async browse(p) {
			const plan = await planBrowse(String(p.group ?? ""));
			const adapter = plan.adapter;
			if (!adapter?.browse) return { hits: [], cursor: null, error: missingKeyMessage(plan.missing) };
			const sorts = adapter.browseSorts ?? ALL_SORTS;
			const sort = sorts.includes(p.sort) ? p.sort : sorts[0]!;
			// The cursor is "<source>:<next source page>"; a cursor from another source starts over.
			const m = /^([a-z]+):(\d+)$/.exec(p.cursor ?? "");
			let page = m && m[1] === adapter.id ? Math.max(1, Number(m[2])) : 1;
			const t = track(String(p.requestId));
			const seen = new Set<string>();
			const hits: CatalogHit[] = [];
			let more = true;
			try {
				for (let n = 0; n < MAX_BROWSE_PAGES && hits.length < BROWSE_PAGE_SIZE && more; n++) {
					const r = await adapter.browse(
						{ kinds: plan.kinds, sort, genre: p.genre ?? null, yearFrom: p.yearFrom ?? null, yearTo: p.yearTo ?? null, tag: p.tag ?? null, page },
						{ signal: t.signal, priority: "interactive" },
					);
					for (const h of r.hits) {
						const key = `${h.source}:${h.sourceId}`;
						if (seen.has(key)) continue;
						seen.add(key);
						hits.push(h);
					}
					more = r.hasMore && r.hits.length > 0;
					page++;
				}
				return { hits: markInLibrary(hits), cursor: more ? `${adapter.id}:${page}` : null, error: null };
			} catch (e) {
				if (t.signal.aborted) return { hits: [], cursor: null, error: null };
				// Keep what arrived; "More" retries the page that failed.
				if (hits.length) return { hits: markInLibrary(hits), cursor: `${adapter.id}:${page}`, error: null };
				return { hits: [], cursor: null, error: sourceMessage(e, adapter.name) };
			} finally {
				t.done();
			}
		},

		async testSource(p) {
			const adapter = registry.get(String(p.sourceId ?? ""));
			if (!adapter) return { ok: false, error: "Unknown source." };
			if (!(await registry.isEnabled(adapter.id))) return { ok: false, error: "Add the key first." };
			try {
				if (adapter.test) await adapter.test();
				else await adapter.search("star", adapter.kinds.slice(0, 1), { priority: "interactive", limit: 1 });
				return { ok: true };
			} catch (e) {
				return { ok: false, error: sourceMessage(e, adapter.name) };
			}
		},

		async searchForImport(q, kinds, year) {
			const query = q.trim();
			if (!query) return [];
			// Kinds that share a source chain are searched together.
			const chains = new Map<string, { chain: SourceAdapter[]; kinds: BuiltinKind[] }>();
			for (const kind of kinds.filter(isBuiltinKind)) {
				const chain = await registry.searchChain(kind);
				if (!chain.length) continue;
				const key = chain.map((a) => a.id).join(",");
				const entry = chains.get(key) ?? { chain, kinds: [] };
				entry.kinds.push(kind);
				chains.set(key, entry);
			}
			const results = await Promise.all(
				[...chains.values()].map(async ({ chain, kinds: ks }) => {
					for (const a of chain) {
						const wanted = ks.filter((k) => a.kinds.includes(k));
						try {
							const hits = await a.search(query, wanted.length ? wanted : ks, { priority: "background", limit: SEARCH_LIMIT });
							if (hits.length) return hits.slice(0, SEARCH_LIMIT);
						} catch {
							// try the fallback
						}
					}
					return [] as CatalogHit[];
				}),
			);
			let hits = results.flat();
			if (year) {
				// Same-year hits first; the importer scores the rest.
				const close = (h: CatalogHit) => (h.year === year ? 0 : 1);
				hits = hits.map((h, i) => ({ h, i })).sort((a, b) => close(a.h) - close(b.h) || a.i - b.i).map((x) => x.h);
			}
			return markInLibrary(hits);
		},

		async upsertWorkFromHit(ref) {
			const r = HitRefZ.parse(ref);
			const existing = findWorkBySource(db, r.source, r.sourceId);
			if (existing) return existing;
			const adapter = adapterFor(r.source);
			const d = await fetchDetails(adapter, r, "background");
			const workId = transaction(db, () => upsertWorkFromDetails(db, d, clock));
			await storeCover(workId, cleanDetails(d).coverUrl);
			return workId;
		},

		// --- links between works --------------------------------------------------------

		/**
		 * Confirming a suggested link (spec: "confirm, which fetches and stores the target work"): the
		 * target is fetched from its source and stored as a work with its cover, unless it's stored
		 * already, and then the two works are linked. It isn't added to your library.
		 */
		async confirmLinkSuggestion(p) {
			const parsed = SuggestionKeyZ.safeParse(p);
			if (!parsed.success) return { ok: false, error: "That suggestion isn't one Compendium knows." };
			const key = parsed.data;
			if (!getWorkRow(db, key.workId)) return { ok: false, error: "That work no longer exists." };
			if (!findSuggestion(db, key)) return { ok: false, error: "That suggestion is gone." };
			const adapter = registry.get(key.source);
			if (!adapter) return { ok: false, error: "Unknown source." };
			try {
				let targetId = findWorkBySource(db, key.source, key.sourceId);
				if (!targetId) {
					const d = await fetchDetails(adapter, { sourceId: key.sourceId, kind: suggestionKind(key.source, key.sourceId) }, "interactive");
					// The source may answer with another id for a title that's stored already.
					targetId = findWorkBySource(db, d.source, d.sourceId) ?? transaction(db, () => upsertWorkFromDetails(db, d, clock));
					const row = getWorkRow(db, targetId);
					if (row && !row.cover_file) await storeCover(targetId, cleanDetails(d).coverUrl);
				}
				if (targetId === key.workId) return { ok: false, error: "That suggestion points back at this work." };
				confirmSuggestionLink(db, key, targetId);
				return { ok: true, workId: targetId };
			} catch (e) {
				return { ok: false, error: sourceMessage(e, adapter.name) };
			}
		},

		/** A stored work into the library, e.g. one you linked: like adding a hit, minus the fetch. */
		async addWorkToLibrary(p) {
			const parsed = z.object({ workId: z.string().min(1), status: StatusZ }).safeParse(p);
			if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
			const row = getWorkRow(db, parsed.data.workId);
			if (!row) return { ok: false, error: "That work no longer exists." };
			try {
				if (!row.cover_file) await storeCover(row.id, row.cover_url);
				return { ok: true, entryId: addOrUpdateEntry(row.id, parsed.data.status, undefined) };
			} catch (e) {
				return { ok: false, error: sourceMessage(e, "Compendium") };
			}
		},
	};
}
