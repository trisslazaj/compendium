// STUB: the sources service (search fan-out, image cache, previews, adding from hits, browse).
// Implemented by the sources-infra work. The signatures here are the contract app.ts relies on.
import type { CoreApi } from "../../shared/rpc";
import type { Db } from "../db/database";
import type { Clock } from "../db/time";
import type { FetchFn } from "../net/http";
import type { SecretStore } from "../secrets";
import type { Kind } from "../../shared/rpc";
import type { CatalogHit } from "./types";

export interface SourceServiceDeps {
	db: Db;
	dataDir: string;
	secrets: SecretStore;
	clock?: Clock;
	/** Injected in tests; defaults to global fetch. */
	fetch?: FetchFn;
	/** Called when a source's queue backs up or recovers, for the status bar ("Kitsu is rate-limiting, 4 lookups queued"). */
	onQueue?: (status: { source: string; name: string; queued: number; throttled: boolean }) => void;
}

type Api = Pick<
	CoreApi,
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
>;

export interface SourceService extends Api {
	/** For import matching: search the primary source(s) for these kinds, background priority. */
	searchForImport(q: string, kinds: Kind[], year?: number | null): Promise<CatalogHit[]>;
	/** For import commit: fetch details and store the work (no entry). Returns the work id. */
	upsertWorkFromHit(ref: { source: CatalogHit["source"]; sourceId: string; kind: Kind }): Promise<string>;
}

export function createSourceService(_deps: SourceServiceDeps): SourceService {
	const notYet = async (): Promise<never> => {
		throw new Error("Sources aren't implemented yet.");
	};
	return {
		searchPlan: async () => [],
		searchLibrary: async () => [],
		searchSource: async () => ({ hits: [], error: "Sources aren't implemented yet." }),
		cancel: async () => ({ ok: true }),
		cacheImage: async () => ({ src: null }),
		previewHit: async () => ({ error: "Sources aren't implemented yet." }),
		addFromHit: async () => ({ ok: false, error: "Sources aren't implemented yet." }),
		rematchWork: async () => ({ ok: false, error: "Sources aren't implemented yet." }),
		browseOptions: async ({ group }) => ({ group, sources: [], sorts: [], genres: [], missingKeys: [], note: null }),
		browse: async () => ({ hits: [], cursor: null, error: "Browse isn't implemented yet." }),
		testSource: async () => ({ ok: false, error: "Not implemented yet." }),
		searchForImport: async () => [],
		upsertWorkFromHit: notYet,
	};
}
