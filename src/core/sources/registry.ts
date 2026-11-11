// Builds every source adapter with its own rate limiter and SourceHttp, and knows which source
// serves which kind (search) and which medium group (browse). See docs/SPEC.md, "Sources".
import type { Db } from "../db/database";
import type { Clock } from "../db/time";
import { ALLOWED_HOSTS } from "../net/allowlist";
import type { FetchFn } from "../net/http";
import { RateLimiter } from "../net/ratelimit";
import { createSourceHttp } from "../net/sourceFetch";
import type { SecretAccount, SecretStore } from "../secrets";
import { isBuiltinKind } from "../../shared/kinds";
import type { BuiltinKind, Kind } from "../../shared/rpc";
import { createHardcover } from "./hardcover";
import { createIgdb } from "./igdb";
import { createKitsu } from "./kitsu";
import { createLastfm } from "./lastfm";
import { createMangaupdates } from "./mangaupdates";
import { createMusicbrainz } from "./musicbrainz";
import { createOpenlibrary } from "./openlibrary";
import { createTmdb } from "./tmdb";
import { createTvmaze } from "./tvmaze";
import type { SourceAdapter, SourceContext, SourceHttp, SourceId } from "./types";

export type AdapterFactory = (ctx: SourceContext) => SourceAdapter;

export const DEFAULT_FACTORIES: AdapterFactory[] = [
	createKitsu,
	createTvmaze,
	createMangaupdates,
	createOpenlibrary,
	createMusicbrainz,
	createTmdb,
	createIgdb,
	createHardcover,
	createLastfm,
];

/** Search order per kind: the first enabled source is the primary, the rest are fallbacks. Custom kinds have none. */
export const SEARCH_ORDER: Record<BuiltinKind, SourceId[]> = {
	movie: ["tmdb"],
	show: ["tmdb", "tvmaze"],
	anime: ["kitsu"],
	manga: ["kitsu", "mangaupdates"],
	manhwa: ["kitsu", "mangaupdates"],
	manhua: ["kitsu", "mangaupdates"],
	light_novel: ["kitsu", "mangaupdates"],
	web_novel: ["mangaupdates", "hardcover"],
	book: ["hardcover", "openlibrary"],
	comic: ["hardcover", "openlibrary"],
	game: ["igdb"],
	album: ["musicbrainz"],
};

/** The sources that search a kind, primary first. None for a custom kind: those are added by hand. */
export const searchOrder = (kind: Kind): SourceId[] => (isBuiltinKind(kind) ? SEARCH_ORDER[kind] : []);

/**
 * Browse source per medium group id (002_defaults.sql). The first enabled source that can browse
 * wins; later ones are keyless stand-ins used only if they implement browse.
 */
export const BROWSE_ORDER: Record<string, SourceId[]> = {
	manga_anime: ["kitsu"],
	novels: ["kitsu"],
	books: ["openlibrary"],
	shows: ["tmdb", "tvmaze"],
	movies: ["tmdb"],
	games: ["igdb"],
	music: ["lastfm"],
};

export interface QueueStatus {
	source: string;
	name: string;
	queued: number;
	throttled: boolean;
}

export interface SourceRegistryDeps {
	db: Db;
	secrets: SecretStore;
	fetch?: FetchFn;
	clock?: Clock;
	/** Replaces the 9 real adapters (tests). */
	factories?: AdapterFactory[];
	/** Injected in tests so throttle retries don't really wait. */
	sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
	onQueue?: (status: QueueStatus) => void;
}

export interface SourceRegistry {
	get(id: string): SourceAdapter | null;
	all(): SourceAdapter[];
	/** Every key in adapter.keys is saved. */
	isEnabled(id: string): Promise<boolean>;
	/** ALLOWED_HOSTS plus every adapter's hosts (for the image cache). */
	hosts(): string[];
	/** Enabled sources for a kind, primary first. */
	searchChain(kind: Kind): Promise<SourceAdapter[]>;
	/** Sources that could browse a group, in order, whether or not they're enabled. */
	browseCandidates(group: string): SourceAdapter[];
}

/** How long a Keychain read is reused: adapters read their key on every request, and each read spawns a process. */
const SECRET_TTL_MS = 5000;

export function createSourceRegistry(deps: SourceRegistryDeps): SourceRegistry {
	const adapters = new Map<string, SourceAdapter>();
	const secretCache = new Map<SecretAccount, { value: string | null; at: number }>();

	async function secret(account: SecretAccount): Promise<string | null> {
		const hit = secretCache.get(account);
		if (hit && Date.now() - hit.at < SECRET_TTL_MS) return hit.value;
		let value: string | null;
		try {
			value = await deps.secrets.get(account);
		} catch {
			value = null; // a Keychain hiccup reads as "no key" rather than crashing a search
		}
		secretCache.set(account, { value, at: Date.now() });
		return value;
	}

	for (const factory of deps.factories ?? DEFAULT_FACTORIES) {
		// The adapter has to exist before its limits and hosts are known, so http is bound just after.
		let bound: SourceHttp | null = null;
		const http: SourceHttp = {
			json: (r) => bound!.json(r),
			text: (r) => bound!.text(r),
		};
		const ctx: SourceContext = {
			http,
			secret,
			async setSecret(account, value) {
				await deps.secrets.set(account, value);
				secretCache.delete(account);
			},
		};
		const adapter = factory(ctx);
		let queued = 0;
		let throttled = false;
		const report = () => deps.onQueue?.({ source: adapter.id, name: adapter.name, queued, throttled });
		const limiter = new RateLimiter({
			perSecond: adapter.limits.perSecond,
			burst: adapter.limits.burst,
			concurrency: adapter.limits.concurrency,
			perDay: adapter.limits.perDay,
			onQueue: (n) => {
				if (n === queued) return;
				queued = n;
				report();
			},
		});
		bound = createSourceHttp({
			db: deps.db,
			source: adapter.id,
			hosts: adapter.hosts,
			limiter,
			fetch: deps.fetch,
			clock: deps.clock,
			sleep: deps.sleep,
			onThrottle: (t) => {
				if (t === throttled) return;
				throttled = t;
				report();
			},
		});
		adapters.set(adapter.id, adapter);
	}

	async function isEnabled(id: string): Promise<boolean> {
		const a = adapters.get(id);
		if (!a) return false;
		const values = await Promise.all(a.keys.map((k) => secret(k)));
		return values.every((v) => v !== null && v !== "");
	}

	return {
		get: (id) => adapters.get(id) ?? null,
		all: () => [...adapters.values()],
		isEnabled,
		hosts: () => [...ALLOWED_HOSTS, ...[...adapters.values()].flatMap((a) => a.hosts)],
		async searchChain(kind) {
			const ids = searchOrder(kind);
			const enabled = await Promise.all(ids.map((id) => isEnabled(id)));
			return ids.filter((_, i) => enabled[i]).map((id) => adapters.get(id)!);
		},
		browseCandidates: (group) => (BROWSE_ORDER[group] ?? []).map((id) => adapters.get(id)).filter((a): a is SourceAdapter => !!a),
	};
}
