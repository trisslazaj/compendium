// SourceHttp for one adapter: every request an adapter makes goes through here.
// In order: the host allowlist (the URL and every redirect hop), the api_cache, the source's rate
// limiter, then fetch with a timeout and throttle handling (Retry-After, else 1/2/4 s backoff).
// See docs/SPEC.md, "Covers, caching and rate limits".
import type { Db } from "../db/database";
import { nowIso, systemClock, type Clock } from "../db/time";
import type { CacheKind, SourceHttp, SourceId, SourceRequest } from "../sources/types";
import { SourceError } from "../sources/types";
import { ALLOWED_HOSTS, isAllowedUrl } from "./allowlist";
import { USER_AGENT, type FetchFn } from "./http";
import { DailyLimitError, type RateLimiter } from "./ratelimit";

const HOUR = 3600_000;
export const CACHE_TTL_MS: Record<Exclude<CacheKind, "none">, number> = {
	search: 24 * HOUR,
	browse: 6 * HOUR,
	details: 30 * 24 * HOUR,
};
const MAX_REDIRECTS = 5;
const MAX_RETRIES = 3;
const BACKOFF_MS = [1000, 2000, 4000];
/** A server asking for more than this is treated as "try later" rather than waited out. */
const MAX_RETRY_AFTER_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 20_000;

export interface SourceFetchDeps {
	db: Db;
	source: SourceId;
	/** The adapter's own hosts, added to ALLOWED_HOSTS. */
	hosts: readonly string[];
	limiter: RateLimiter;
	fetch?: FetchFn;
	clock?: Clock;
	/** Injected in tests so retries don't really wait. */
	sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
	timeoutMs?: number;
	/** Told when the source starts throttling us and when it stops. */
	onThrottle?: (throttled: boolean) => void;
}

export function cacheKey(source: string, method: string, url: string, body: string | undefined): string {
	return new Bun.CryptoHasher("sha256").update(`${source}\n${method}\n${url}\n${body ?? ""}`).digest("hex");
}

/** Drops cached responses more than 7 days past expiry (run at startup). */
export function pruneApiCache(db: Db, clock: Clock = systemClock): number {
	const cutoff = new Date(clock().getTime() - 7 * 24 * HOUR).toISOString();
	return db.query("DELETE FROM api_cache WHERE expires_at < ?").run(cutoff).changes;
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) return reject(new DOMException("The operation was aborted.", "AbortError"));
		const t = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(t);
			reject(new DOMException("The operation was aborted.", "AbortError"));
		};
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

/** Retry-After is either seconds or an HTTP date. 0 (or a date in the past) means "1 second". */
export function retryAfterMs(header: string | null, now: number): number | null {
	if (header === null || header.trim() === "") return null;
	const secs = Number(header);
	let ms: number;
	if (Number.isFinite(secs)) ms = secs * 1000;
	else {
		const at = Date.parse(header);
		if (Number.isNaN(at)) return null;
		ms = at - now;
	}
	return Math.max(1000, ms);
}

const isAbort = (e: unknown) => e instanceof Error && (e.name === "AbortError" || (e as { code?: unknown }).code === 20);
const isTimeout = (e: unknown) => e instanceof Error && e.name === "TimeoutError";

type Outcome = { kind: "ok"; body: string } | { kind: "throttled"; retryAfter: number | null };

export function createSourceHttp(deps: SourceFetchDeps): SourceHttp {
	const { db, source, limiter } = deps;
	const clock = deps.clock ?? systemClock;
	const doFetch = deps.fetch ?? fetch;
	const sleep = deps.sleep ?? abortableSleep;
	const allowed = [...ALLOWED_HOSTS, ...deps.hosts];
	const fail = (kind: ConstructorParameters<typeof SourceError>[1], message: string) => new SourceError(source, kind, message);

	function readCache(key: string): { body: string; fresh: boolean } | null {
		const row = db.query("SELECT body, expires_at FROM api_cache WHERE key = ?").get(key) as { body: string; expires_at: string } | null;
		if (!row) return null;
		return { body: row.body, fresh: row.expires_at > nowIso(clock) };
	}

	function writeCache(key: string, kind: CacheKind, body: string) {
		if (kind === "none") return;
		const now = clock();
		db.query(
			`INSERT INTO api_cache (key, body, fetched_at, expires_at) VALUES (?, ?, ?, ?)
			 ON CONFLICT(key) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at, expires_at = excluded.expires_at`,
		).run(key, body, now.toISOString(), new Date(now.getTime() + CACHE_TTL_MS[kind]).toISOString());
	}

	/** One attempt: follows redirects by hand so every hop is checked against the allowlist. */
	async function attempt(r: SourceRequest, parseJson: boolean): Promise<Outcome> {
		let url: URL;
		try {
			url = new URL(r.url);
		} catch {
			throw fail("bad_response", `Bad request URL: ${r.url}`);
		}
		let method = r.method ?? "GET";
		let body = r.body;
		const headers: Record<string, string> = { ...r.headers };
		if (!Object.keys(headers).some((h) => h.toLowerCase() === "user-agent")) headers["User-Agent"] = USER_AGENT;
		const timeout = AbortSignal.timeout(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
		const signal = r.signal ? AbortSignal.any([r.signal, timeout]) : timeout;

		for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
			if (!isAllowedUrl(url, allowed)) throw fail("not_allowed", `Blocked a request to ${url.protocol}//${url.host}.`);
			let res: Response;
			try {
				res = await doFetch(url, { method, headers: { ...headers }, body, redirect: "manual", signal });
			} catch (e) {
				if (r.signal?.aborted || (isAbort(e) && !timeout.aborted)) throw fail("cancelled", "Cancelled.");
				if (timeout.aborted || isTimeout(e)) throw fail("network", "The server took too long to answer.");
				throw fail("network", "Couldn't reach the server.");
			}
			if (res.status >= 300 && res.status < 400 && res.status !== 304) {
				const location = res.headers.get("location");
				if (!location) throw fail("bad_response", `Redirected (${res.status}) without a location.`);
				const next = new URL(location, url);
				// Credentials stay with the host they were meant for.
				if (next.host !== url.host) {
					for (const h of Object.keys(headers)) if (h.toLowerCase() === "authorization") delete headers[h];
				}
				if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
					method = "GET";
					body = undefined;
				}
				url = next;
				continue;
			}
			const throttledStatus = res.status === 429 || res.status === 503 || (res.status === 412 && source === "mangaupdates");
			if (throttledStatus) return { kind: "throttled", retryAfter: retryAfterMs(res.headers.get("retry-after"), clock().getTime()) };
			if (res.status === 401 || res.status === 403) throw fail("auth", `The server refused the request (${res.status}).`);
			if (res.status === 404) throw fail("notfound", "Not found.");
			if (res.status >= 500) throw fail("network", `The server had a problem (${res.status}).`);
			if (!res.ok) throw fail("bad_response", `The server answered ${res.status}.`);
			let text: string;
			try {
				text = await res.text();
			} catch (e) {
				if (r.signal?.aborted) throw fail("cancelled", "Cancelled.");
				throw fail("network", timeout.aborted || isTimeout(e) ? "The server took too long to answer." : "The connection dropped.");
			}
			if ((parseJson || source === "lastfm") && inspectJson(text, parseJson) === "throttled") return { kind: "throttled", retryAfter: null };
			return { kind: "ok", body: text };
		}
		throw fail("bad_response", "Too many redirects.");
	}

	/** Checks a body is JSON (when required) and turns Last.fm's in-band errors into SourceErrors. */
	function inspectJson(text: string, required: boolean): "throttled" | null {
		let data: unknown;
		try {
			data = JSON.parse(text);
		} catch {
			if (required) throw fail("bad_response", "The server sent something that isn't JSON.");
			return null;
		}
		// Last.fm reports errors inside a 200 response: { error: 29, message: "Rate limit exceeded" }.
		const code = source === "lastfm" ? lastfmCode(data) : null;
		if (code === null) return null;
		if (code === 29) return "throttled";
		if (code === 10 || code === 26 || code === 4 || code === 9) throw fail("auth", "Last.fm rejected the API key.");
		if (code === 6) throw fail("notfound", "Not found.");
		throw fail("bad_response", `Last.fm error ${code}.`);
	}

	async function request(r: SourceRequest, parseJson: boolean): Promise<string> {
		const method = r.method ?? "GET";
		const kind = r.cache ?? "none";
		const key = cacheKey(source, method, r.url, r.body);
		const cached = kind === "none" ? null : readCache(key);
		if (cached?.fresh) return cached.body;
		if (r.signal?.aborted) throw fail("cancelled", "Cancelled.");

		let throttled = false;
		try {
			for (let retry = 0; ; retry++) {
				const outcome = await limiter
					.schedule(() => attempt(r, parseJson), { signal: r.signal, priority: r.priority ?? "interactive" })
					.catch((e: unknown) => {
						if (e instanceof SourceError) throw e;
						if (e instanceof DailyLimitError) throw fail("throttled", "The daily request limit for this source is used up.");
						if (isAbort(e)) throw fail("cancelled", "Cancelled.");
						throw e;
					});
				if (outcome.kind === "ok") {
					writeCache(key, kind, outcome.body);
					return outcome.body;
				}
				if (!throttled) {
					throttled = true;
					deps.onThrottle?.(true);
				}
				if (retry >= MAX_RETRIES) throw fail("throttled", "The source is rate-limiting; try again shortly.");
				const wait = outcome.retryAfter ?? BACKOFF_MS[retry]!;
				if (wait > MAX_RETRY_AFTER_MS) throw fail("throttled", "The source is rate-limiting; try again later.");
				try {
					await sleep(wait, r.signal);
				} catch {
					throw fail("cancelled", "Cancelled.");
				}
			}
		} catch (e) {
			// Offline or the source is struggling: an expired answer beats none.
			if (cached && e instanceof SourceError && (e.kind === "network" || e.kind === "throttled")) return cached.body;
			throw e;
		} finally {
			if (throttled) deps.onThrottle?.(false);
		}
	}

	return {
		async json<T = unknown>(r: SourceRequest): Promise<T> {
			const text = await request(r, true);
			try {
				return JSON.parse(text) as T;
			} catch {
				throw fail("bad_response", "The server sent something that isn't JSON.");
			}
		},
		text: (r) => request(r, false),
	};
}

function lastfmCode(data: unknown): number | null {
	if (data && typeof data === "object" && "error" in data) {
		const code = Number((data as { error: unknown }).error);
		return Number.isFinite(code) ? code : null;
	}
	return null;
}
