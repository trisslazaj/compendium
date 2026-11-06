// The image cache for search and browse covers: cache/img/<sha256(url)>.<ext> in the data folder,
// tracked in img_cache (LRU, 500 MB cap). The window never loads a remote image; it gets an
// appdata:// URL for the local copy. Adding a work stores its cover from the cached file.
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { sniffImage } from "../covers";
import type { Db } from "../db/database";
import { nowIso, systemClock, type Clock } from "../db/time";
import { ALLOWED_HOSTS, isAllowedUrl } from "./allowlist";
import { MAX_IMAGE_BYTES, USER_AGENT, type FetchFn } from "./http";
import { RateLimiter } from "./ratelimit";

export const IMAGE_CACHE_MAX_BYTES = 500 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 20_000;

/** Polite per-host pacing. Cover Art Archive has no documented limit, so it gets the spec's 5/s. */
function limitsFor(host: string) {
	if (host === "coverartarchive.org" || host === "archive.org" || host.endsWith(".archive.org")) return { perSecond: 5, burst: 5, concurrency: 4 };
	return { perSecond: 10, burst: 10, concurrency: 6 };
}

export interface ImageCacheDeps {
	db: Db;
	dataDir: string;
	/** Adapter hosts, added to ALLOWED_HOSTS. A function so it can be read lazily. */
	hosts?: readonly string[] | (() => readonly string[]);
	fetch?: FetchFn;
	clock?: Clock;
}

export interface CachedImage {
	/** appdata:// URL for the window. */
	src: string;
	/** Absolute path of the cached file, for setCover({ path }). */
	path: string;
	contentType: string;
}

export interface ImageCache {
	/** Downloads (or reuses) a remote cover. Null when the URL isn't allowed or the download fails. */
	cacheImage(url: string): Promise<string | null>;
	cacheImageFile(url: string): Promise<CachedImage | null>;
	/** Deletes least-recently-used files until the cache fits. Returns bytes freed. */
	evict(maxBytes?: number): number;
	dir: string;
}

interface Row {
	url: string;
	file: string;
	bytes: number;
	content_type: string | null;
}

export function createImageCache(deps: ImageCacheDeps): ImageCache {
	const { db } = deps;
	const clock = deps.clock ?? systemClock;
	const doFetch = deps.fetch ?? fetch;
	const dir = join(deps.dataDir, "cache", "img");
	const limiters = new Map<string, RateLimiter>();
	const inflight = new Map<string, Promise<CachedImage | null>>();

	const allowed = () => {
		const extra = typeof deps.hosts === "function" ? deps.hosts() : (deps.hosts ?? []);
		return [...ALLOWED_HOSTS, ...extra];
	};

	const limiterFor = (host: string) => {
		let l = limiters.get(host);
		if (!l) limiters.set(host, (l = new RateLimiter(limitsFor(host))));
		return l;
	};

	const view = (file: string, contentType: string | null): CachedImage => ({
		src: `appdata://cache/img/${file}`,
		path: join(dir, file),
		contentType: contentType ?? "image/*",
	});

	async function download(raw: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
		let url: URL;
		try {
			url = new URL(raw);
		} catch {
			return null;
		}
		const list = allowed();
		for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
			if (!isAllowedUrl(url, list)) return null;
			const target = url;
			const res = await limiterFor(target.hostname).schedule(() =>
				doFetch(target, {
					redirect: "manual",
					headers: { "User-Agent": USER_AGENT, Accept: "image/*" },
					signal: AbortSignal.timeout(TIMEOUT_MS),
				}),
			);
			if (res.status >= 300 && res.status < 400) {
				const location = res.headers.get("location");
				if (!location) return null;
				url = new URL(location, url);
				continue;
			}
			if (!res.ok) return null;
			if (Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) return null;
			const bytes = new Uint8Array(await res.arrayBuffer());
			if (bytes.byteLength > MAX_IMAGE_BYTES) return null;
			const contentType = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
			return { bytes, contentType };
		}
		return null;
	}

	async function fetchAndStore(url: string): Promise<CachedImage | null> {
		const row = db.query("SELECT url, file, bytes, content_type FROM img_cache WHERE url = ?").get(url) as Row | null;
		if (row && existsSync(join(dir, row.file))) {
			db.query("UPDATE img_cache SET last_used_at = ? WHERE url = ?").run(nowIso(clock), url);
			return view(row.file, row.content_type);
		}
		let got: Awaited<ReturnType<typeof download>>;
		try {
			got = await download(url);
		} catch {
			return null; // offline, timed out or refused: the UI shows a placeholder
		}
		if (!got) return null;
		const type = sniffImage(got.bytes);
		if (!type) return null;
		const file = `${new Bun.CryptoHasher("sha256").update(url).digest("hex")}.${type.ext}`;
		mkdirSync(dir, { recursive: true });
		await Bun.write(join(dir, file), got.bytes);
		const contentType = got.contentType.startsWith("image/") ? got.contentType : `image/${type.ext === "jpg" ? "jpeg" : type.ext}`;
		db.query(
			`INSERT INTO img_cache (url, file, bytes, content_type, last_used_at) VALUES (?, ?, ?, ?, ?)
			 ON CONFLICT(url) DO UPDATE SET file = excluded.file, bytes = excluded.bytes,
			   content_type = excluded.content_type, last_used_at = excluded.last_used_at`,
		).run(url, file, got.bytes.byteLength, contentType, nowIso(clock));
		return view(file, contentType);
	}

	function cacheImageFile(url: string): Promise<CachedImage | null> {
		if (typeof url !== "string" || !url.startsWith("https://")) return Promise.resolve(null);
		// One download per URL, however many cards ask for it at once.
		let p = inflight.get(url);
		if (!p) {
			p = fetchAndStore(url).finally(() => inflight.delete(url));
			inflight.set(url, p);
		}
		return p;
	}

	function evict(maxBytes = IMAGE_CACHE_MAX_BYTES): number {
		let total = (db.query("SELECT COALESCE(SUM(bytes), 0) AS n FROM img_cache").get() as { n: number }).n;
		if (total <= maxBytes) return 0;
		let freed = 0;
		const rows = db.query("SELECT url, file, bytes FROM img_cache ORDER BY last_used_at ASC").all() as Row[];
		for (const r of rows) {
			if (total <= maxBytes) break;
			rmSync(join(dir, r.file), { force: true });
			db.query("DELETE FROM img_cache WHERE url = ?").run(r.url);
			total -= r.bytes;
			freed += r.bytes;
		}
		return freed;
	}

	return {
		cacheImageFile,
		cacheImage: async (url) => (await cacheImageFile(url))?.src ?? null,
		evict,
		dir,
	};
}
