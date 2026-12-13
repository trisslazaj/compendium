import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, transaction, type Db } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { createImageCache } from "../src/core/net/images";
import { RateLimiter } from "../src/core/net/ratelimit";
import { createSourceHttp } from "../src/core/net/sourceFetch";
import { memoryStore } from "../src/core/secrets";
import { createSourceService } from "../src/core/sources/service";
import { findWorkBySource, upsertWorkFromDetails } from "../src/core/sources/store";
import { hit, SourceError, type SourceAdapter, type SourceDetails } from "../src/core/sources/types";
import { getWorkRow, insertManualWork, updateWorkFields } from "../src/core/works";
import type { BuiltinKind, CatalogHit, Kind } from "../src/shared/rpc";

// --- helpers ---------------------------------------------------------------------------

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

const tmpDirs: string[] = [];
const tempDir = () => {
	const d = mkdtempSync(join(tmpdir(), "compendium-src-"));
	tmpDirs.push(d);
	return d;
};
afterAll(() => {
	for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function freshDb(): Db {
	const db = openDatabase(":memory:");
	migrate(db);
	return db;
}

function mutableClock(start = "2026-11-06T12:00:00.000Z") {
	let t = new Date(start).getTime();
	const clock = () => new Date(t);
	return { clock, advance: (ms: number) => (t += ms) };
}

const respond = (status: number, headers: Record<string, string> = {}, body: BodyInit | null = null) =>
	new Response(body, { status, headers });

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** A fetch that records every URL and answers from a function. */
function fakeFetch(route: Route) {
	const calls: { url: string; init?: RequestInit }[] = [];
	const fn = async (input: string | URL, init?: RequestInit) => {
		const url = String(input);
		calls.push({ url, init });
		return route(url, init);
	};
	return { fn, calls };
}

const fastLimiter = () => new RateLimiter({ perSecond: 1000, burst: 100 });
const noSleep = async () => {};

function details(id: string, over: Partial<SourceDetails> = {}): SourceDetails {
	return {
		...hit({ source: "kitsu", sourceId: id, kind: "manga", title: `Title ${id}`, year: 2010, coverUrl: `https://media.kitsu.app/${id}.png`, thumbUrl: null }),
		synopsis: "A story.",
		genres: ["Action"],
		tags: ["Swords"],
		releaseDate: "2010-04-01",
		releaseStatus: "finished",
		totalUnits: 100,
		unit: "chapter",
		seasonEpisodes: null,
		country: "JP",
		coverColor: null,
		sourceUrl: `https://kitsu.app/manga/${id}`,
		details: { magazine: "Weekly Shonen" },
		externalIds: [{ source: "mangaupdates", id: `mu-${id}` }],
		related: [{ relation: "adaptation_of", source: "kitsu", sourceId: `anime-${id}`, kind: "anime", title: "The anime" }],
		...over,
	};
}

/** A keyless fake "kitsu" with search, details and a paged browse (12 per page, 10 pages). */
function fakeKitsu(log: string[] = []): (ctx: unknown) => SourceAdapter {
	return () => ({
		id: "kitsu",
		name: "Kitsu",
		kinds: ["anime", "manga", "manhwa", "manhua", "light_novel"],
		keys: [],
		hosts: ["kitsu.app", "media.kitsu.app"],
		limits: { perSecond: 100, burst: 100 },
		async search(q: string, kinds: Kind[]) {
			log.push(`search:${q}:${kinds.join(",")}`);
			return ["1", "2", "3"].map((id) => hit({ source: "kitsu", sourceId: id, kind: "manga", title: `Title ${id}`, year: 2010, coverUrl: null, thumbUrl: null }));
		},
		async details(id: string) {
			log.push(`details:${id}`);
			if (id === "missing") throw new SourceError("kitsu", "notfound", "Not found.");
			return details(id);
		},
		browseSorts: ["trending", "popular"],
		async browse(q) {
			log.push(`browse:${q.page}:${q.sort}:${q.kinds.join(",")}`);
			const hits: CatalogHit[] = Array.from({ length: 12 }, (_, i) =>
				hit({ source: "kitsu", sourceId: `b${q.page}-${i}`, kind: "manga", title: `Browse ${q.page}-${i}`, year: 2020, coverUrl: null, thumbUrl: null }),
			);
			return { hits, hasMore: q.page < 10 };
		},
		async genres() {
			log.push("genres");
			return ["Action", "Romance"];
		},
	});
}

/** A keyed fake "tmdb" and a keyless fake "tvmaze", for routing tests. */
const fakeKeyed = (id: "tmdb" | "tvmaze", keys: SourceAdapter["keys"]) => (): SourceAdapter => ({
	id,
	name: id.toUpperCase(),
	kinds: ["show", ...(id === "tmdb" ? (["movie"] as BuiltinKind[]) : [])],
	keys,
	hosts: [],
	limits: { perSecond: 100, burst: 100 },
	async search() {
		return [hit({ source: id, sourceId: "s1", kind: "show", title: "Show", year: 2001, coverUrl: null, thumbUrl: null })];
	},
	async details() {
		throw new Error("not used");
	},
});

function makeService(opts: { keys?: Parameters<typeof memoryStore>[0]; log?: string[] } = {}) {
	const db = freshDb();
	const dataDir = tempDir();
	const { clock } = mutableClock();
	const images = fakeFetch((url) => (url.startsWith("https://media.kitsu.app/") ? respond(200, { "content-type": "image/png" }, PNG) : respond(404)));
	const service = createSourceService({
		db,
		dataDir,
		secrets: memoryStore(opts.keys ?? {}),
		clock,
		fetch: images.fn,
		sleep: noSleep,
		factories: [fakeKitsu(opts.log) as never, fakeKeyed("tmdb", ["tmdb_token"]), fakeKeyed("tvmaze", [])],
	});
	return { db, dataDir, service, fetchCalls: images.calls };
}

// --- rate limiter ------------------------------------------------------------------------

describe("RateLimiter", () => {
	test("interactive jobs jump ahead of background jobs, FIFO within each", async () => {
		const limiter = new RateLimiter({ perSecond: 50, burst: 1 });
		const order: string[] = [];
		const job = (name: string) => async () => {
			order.push(name);
		};
		await Promise.all([
			limiter.schedule(job("first")),
			limiter.schedule(job("bg1"), { priority: "background" }),
			limiter.schedule(job("bg2"), { priority: "background" }),
			limiter.schedule(job("ui1")),
			limiter.schedule(job("ui2"), { priority: "interactive" }),
		]);
		expect(order).toEqual(["first", "ui1", "ui2", "bg1", "bg2"]);
	});

	test("an aborted job leaves the queue without running or spending a token", async () => {
		const queueSizes: number[] = [];
		const limiter = new RateLimiter({ perSecond: 10, burst: 1, onQueue: (n) => queueSizes.push(n) });
		const ran: string[] = [];
		const started: Record<string, number> = {};
		const job = (name: string) => async () => {
			ran.push(name);
			started[name] = performance.now();
		};
		const ctrl = new AbortController();
		const a = limiter.schedule(job("a"));
		const b = limiter.schedule(job("b"), { signal: ctrl.signal });
		const c = limiter.schedule(job("c"));
		expect(limiter.queued).toBe(2);
		ctrl.abort();
		expect(limiter.queued).toBe(1);
		await expect(b).rejects.toThrow();
		await Promise.all([a, c]);
		expect(ran).toEqual(["a", "c"]);
		// c got b's token: one refill (100 ms), not two.
		expect(started.c! - started.a!).toBeLessThan(180);
		expect(queueSizes.at(-1)).toBe(0);
	});

	test("an already-aborted signal is rejected straight away", async () => {
		const limiter = new RateLimiter({ perSecond: 1, burst: 1 });
		const ctrl = new AbortController();
		ctrl.abort();
		let ran = false;
		await expect(limiter.schedule(async () => (ran = true), { signal: ctrl.signal })).rejects.toThrow();
		expect(ran).toBe(false);
	});

	test("the concurrency cap holds jobs until one finishes", async () => {
		const limiter = new RateLimiter({ perSecond: 1000, burst: 10, concurrency: 1 });
		let release!: () => void;
		const gate = new Promise<void>((r) => (release = r));
		const events: string[] = [];
		const first = limiter.schedule(async () => {
			events.push("first:start");
			await gate;
			events.push("first:end");
		});
		const second = limiter.schedule(async () => {
			events.push("second:start");
		});
		await Bun.sleep(20);
		expect(events).toEqual(["first:start"]);
		release();
		await Promise.all([first, second]);
		expect(events).toEqual(["first:start", "first:end", "second:start"]);
	});

	test("the daily cap fails waiting jobs instead of hanging", async () => {
		const limiter = new RateLimiter({ perSecond: 1000, burst: 10, perDay: 1 });
		await limiter.schedule(async () => 1);
		await expect(limiter.schedule(async () => 2)).rejects.toThrow("Daily");
	});
});

// --- source fetch ------------------------------------------------------------------------

describe("sourceFetch", () => {
	function http(route: Route, over: Partial<Parameters<typeof createSourceHttp>[0]> = {}) {
		const db = freshDb();
		const c = mutableClock();
		const f = fakeFetch(route);
		const sleeps: number[] = [];
		const h = createSourceHttp({
			db,
			source: "kitsu",
			hosts: ["kitsu.app"],
			limiter: fastLimiter(),
			fetch: f.fn,
			clock: c.clock,
			sleep: async (ms) => {
				sleeps.push(ms);
			},
			...over,
		});
		return { h, calls: f.calls, sleeps, advance: c.advance, db };
	}
	const ok = (body: unknown) => respond(200, { "content-type": "application/json" }, JSON.stringify(body));

	test("a cached answer is reused until it expires", async () => {
		let n = 0;
		const { h, calls, advance } = http(() => ok({ n: ++n }));
		const r = { source: "kitsu" as const, url: "https://kitsu.app/api/edge/manga?q=x", cache: "search" as const };
		expect(await h.json(r)).toEqual({ n: 1 });
		expect(await h.json(r)).toEqual({ n: 1 });
		expect(calls.length).toBe(1);
		advance(23 * 3600_000);
		expect(await h.json(r)).toEqual({ n: 1 });
		advance(2 * 3600_000); // past the 24 h search TTL
		expect(await h.json(r)).toEqual({ n: 2 });
		expect(calls.length).toBe(2);
	});

	test("requests without a cache kind always go to the network", async () => {
		const { h, calls } = http(() => ok({}));
		await h.json({ source: "kitsu", url: "https://kitsu.app/a" });
		await h.json({ source: "kitsu", url: "https://kitsu.app/a" });
		expect(calls.length).toBe(2);
	});

	test("an expired answer is served when the network is down", async () => {
		let online = true;
		const { h, advance } = http(() => {
			if (!online) throw new TypeError("fetch failed");
			return ok({ cached: true });
		});
		const r = { source: "kitsu" as const, url: "https://kitsu.app/details/1", cache: "details" as const };
		await h.json(r);
		advance(31 * 24 * 3600_000);
		online = false;
		expect(await h.json(r)).toEqual({ cached: true });
		// Nothing cached: the network error comes through.
		await expect(h.json({ ...r, url: "https://kitsu.app/details/2" })).rejects.toMatchObject({ kind: "network" });
	});

	test("hosts off the allowlist are blocked, including on a redirect hop", async () => {
		const { h, calls } = http((url) => (url.includes("kitsu.app") ? respond(302, { location: "https://evil.example/steal" }) : ok({ bad: true })));
		await expect(h.json({ source: "kitsu", url: "https://kitsu.app/x" })).rejects.toMatchObject({ kind: "not_allowed" });
		expect(calls.map((c) => c.url)).toEqual(["https://kitsu.app/x"]);
		await expect(h.json({ source: "kitsu", url: "https://evil.example/x" })).rejects.toMatchObject({ kind: "not_allowed" });
		await expect(h.json({ source: "kitsu", url: "http://kitsu.app/x" })).rejects.toMatchObject({ kind: "not_allowed" });
		expect(calls.length).toBe(1);
	});

	test("an allowed redirect is followed and drops credentials across hosts", async () => {
		const { h, calls } = http((url) => (url.startsWith("https://kitsu.app/") ? respond(301, { location: "https://media.kitsu.app/y" }) : ok({ ok: 1 })));
		expect(await h.json({ source: "kitsu", url: "https://kitsu.app/x", headers: { Authorization: "Bearer secret" } })).toEqual({ ok: 1 });
		expect(calls.length).toBe(2);
		expect((calls[0]!.init!.headers as Record<string, string>).Authorization).toBe("Bearer secret");
		expect((calls[1]!.init!.headers as Record<string, string>).Authorization).toBeUndefined();
		expect(calls[0]!.init!.redirect).toBe("manual");
	});

	test("429 is retried, honouring Retry-After (0 means 1 s)", async () => {
		let n = 0;
		const { h, sleeps } = http(() => (++n === 1 ? respond(429, { "retry-after": "0" }) : ok({ fine: true })));
		expect(await h.json({ source: "kitsu", url: "https://kitsu.app/x" })).toEqual({ fine: true });
		expect(sleeps).toEqual([1000]);
	});

	test("throttling backs off 1/2/4 s and gives up after 3 retries", async () => {
		const throttles: boolean[] = [];
		const { h, sleeps, calls } = http(() => respond(503), { onThrottle: (t) => throttles.push(t) });
		await expect(h.json({ source: "kitsu", url: "https://kitsu.app/x" })).rejects.toMatchObject({ kind: "throttled" });
		expect(sleeps).toEqual([1000, 2000, 4000]);
		expect(calls.length).toBe(4);
		expect(throttles).toEqual([true, false]);
	});

	test("412 is throttling only for MangaUpdates", async () => {
		let n = 0;
		const mu = http(() => (++n === 1 ? respond(412) : ok({})), { source: "mangaupdates", hosts: [] });
		await mu.h.json({ source: "mangaupdates", url: "https://api.mangaupdates.com/v1/series/search" });
		expect(mu.sleeps).toEqual([1000]);
		const other = http(() => respond(412));
		await expect(other.h.json({ source: "kitsu", url: "https://kitsu.app/x" })).rejects.toMatchObject({ kind: "bad_response" });
	});

	test("Last.fm error 29 on a 200 is throttling; error 10 is a bad key", async () => {
		let n = 0;
		const fm = http(() => (++n === 1 ? ok({ error: 29, message: "Rate limit exceeded" }) : ok({ albums: [] })), { source: "lastfm", hosts: [] });
		expect(await fm.h.json({ source: "lastfm", url: "https://ws.audioscrobbler.com/2.0/?method=tag.gettopalbums" })).toEqual({ albums: [] });
		expect(fm.sleeps).toEqual([1000]);
		const bad = http(() => ok({ error: 10, message: "Invalid API key" }), { source: "lastfm", hosts: [] });
		await expect(bad.h.json({ source: "lastfm", url: "https://ws.audioscrobbler.com/2.0/" })).rejects.toMatchObject({ kind: "auth" });
	});

	test("status codes map to error kinds", async () => {
		await expect(http(() => respond(401)).h.json({ source: "kitsu", url: "https://kitsu.app/x" })).rejects.toMatchObject({ kind: "auth" });
		await expect(http(() => respond(403)).h.json({ source: "kitsu", url: "https://kitsu.app/x" })).rejects.toMatchObject({ kind: "auth" });
		await expect(http(() => respond(404)).h.json({ source: "kitsu", url: "https://kitsu.app/x" })).rejects.toMatchObject({ kind: "notfound" });
		await expect(http(() => respond(200, {}, "<html>")).h.json({ source: "kitsu", url: "https://kitsu.app/x" })).rejects.toMatchObject({
			kind: "bad_response",
		});
		expect(await http(() => respond(200, {}, "<html>")).h.text({ source: "kitsu", url: "https://kitsu.app/x" })).toBe("<html>");
	});

	test("sends the default User-Agent unless the request sets one", async () => {
		const { h, calls } = http(() => ok({}));
		await h.json({ source: "kitsu", url: "https://kitsu.app/a" });
		await h.json({ source: "kitsu", url: "https://kitsu.app/b", headers: { "user-agent": "Custom/1.0" } });
		expect((calls[0]!.init!.headers as Record<string, string>)["User-Agent"]).toContain("Compendium/1.0.0");
		expect((calls[1]!.init!.headers as Record<string, string>)["user-agent"]).toBe("Custom/1.0");
		expect((calls[1]!.init!.headers as Record<string, string>)["User-Agent"]).toBeUndefined();
	});

	test("an aborted request is reported as cancelled", async () => {
		const ctrl = new AbortController();
		const { h } = http(
			(_url, init) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
				}),
		);
		const p = h.json({ source: "kitsu", url: "https://kitsu.app/slow", signal: ctrl.signal });
		await Bun.sleep(5);
		ctrl.abort();
		await expect(p).rejects.toMatchObject({ kind: "cancelled" });
	});
});

// --- image cache -------------------------------------------------------------------------

describe("image cache", () => {
	test("downloads once per URL, serves an appdata:// URL and blocks unknown hosts", async () => {
		const db = freshDb();
		const dataDir = tempDir();
		const f = fakeFetch(() => respond(200, { "content-type": "image/png" }, PNG));
		const cache = createImageCache({ db, dataDir, fetch: f.fn, hosts: ["media.kitsu.app"] });
		const url = "https://media.kitsu.app/poster.png";
		const [a, b] = await Promise.all([cache.cacheImage(url), cache.cacheImage(url)]);
		expect(a).toMatch(/^appdata:\/\/cache\/img\/[0-9a-f]{64}\.png$/);
		expect(b).toBe(a);
		expect(await cache.cacheImage(url)).toBe(a);
		expect(f.calls.length).toBe(1);
		const file = await cache.cacheImageFile(url);
		expect(existsSync(file!.path)).toBe(true);
		const row = db.query("SELECT bytes, content_type FROM img_cache WHERE url = ?").get(url) as { bytes: number; content_type: string };
		expect(row).toEqual({ bytes: PNG.byteLength, content_type: "image/png" });

		expect(await cache.cacheImage("https://evil.example/x.png")).toBeNull();
		expect(await cache.cacheImage("http://media.kitsu.app/x.png")).toBeNull();
		expect(f.calls.length).toBe(1);
	});

	test("non-images and failed downloads give null", async () => {
		const db = freshDb();
		const f = fakeFetch((url) => (url.endsWith("html") ? respond(200, { "content-type": "image/png" }, "<html>") : respond(500)));
		const cache = createImageCache({ db, dataDir: tempDir(), fetch: f.fn, hosts: ["media.kitsu.app"] });
		expect(await cache.cacheImage("https://media.kitsu.app/x.html")).toBeNull();
		expect(await cache.cacheImage("https://media.kitsu.app/x.png")).toBeNull();
	});

	test("evicts least recently used files over the cap", async () => {
		const db = freshDb();
		const c = mutableClock();
		const f = fakeFetch(() => respond(200, {}, PNG));
		const cache = createImageCache({ db, dataDir: tempDir(), fetch: f.fn, clock: c.clock, hosts: ["media.kitsu.app"] });
		const urls = ["a", "b", "c"].map((x) => `https://media.kitsu.app/${x}.png`);
		for (const u of urls) {
			await cache.cacheImage(u);
			c.advance(1000);
		}
		await cache.cacheImage(urls[0]!); // touch a: b is now the oldest
		const freed = cache.evict(PNG.byteLength * 2);
		expect(freed).toBe(PNG.byteLength);
		const left = (db.query("SELECT url FROM img_cache ORDER BY url").all() as { url: string }[]).map((r) => r.url);
		expect(left).toEqual([urls[0]!, urls[2]!]);
	});
});

// --- store -------------------------------------------------------------------------------

describe("upsertWorkFromDetails", () => {
	test("inserts, then updates in place without touching overridden fields", () => {
		const db = freshDb();
		const id = transaction(db, () => upsertWorkFromDetails(db, details("7")));
		const row = getWorkRow(db, id)!;
		expect(row.title).toBe("Title 7");
		expect(row.source).toBe("kitsu");
		expect(row.source_id).toBe("7");
		expect(JSON.parse(row.details)).toEqual({ magazine: "Weekly Shonen" });
		const ids = db.query("SELECT source, source_id FROM work_ids WHERE work_id = ? ORDER BY source").all(id);
		expect(ids).toEqual([
			{ source: "kitsu", source_id: "7" },
			{ source: "mangaupdates", source_id: "mu-7" },
		]);
		expect(db.query("SELECT target_source_id FROM link_suggestions WHERE work_id = ?").all(id)).toEqual([{ target_source_id: "anime-7" }]);

		updateWorkFields(db, id, { title: "My Title" });
		const again = transaction(db, () => upsertWorkFromDetails(db, details("7", { title: "New Source Title", synopsis: "Updated." })));
		expect(again).toBe(id);
		const after = getWorkRow(db, id)!;
		expect(after.title).toBe("My Title");
		expect(after.synopsis).toBe("Updated.");
		expect((db.query("SELECT COUNT(*) AS n FROM works").get() as { n: number }).n).toBe(1);
	});

	test("drops malformed fields instead of storing them", () => {
		const db = freshDb();
		const bad = details("8", {
			details: { magazine: "OK", runtime_minutes: -5, nonsense: true } as never,
			creators: [{ name: " ", role: "author" }, { name: "Real Person", role: "" }],
			releaseDate: "April 2010",
			coverColor: "red",
		});
		const id = transaction(db, () => upsertWorkFromDetails(db, bad));
		const row = getWorkRow(db, id)!;
		expect(JSON.parse(row.details)).toEqual({ magazine: "OK" });
		expect(JSON.parse(row.creators)).toEqual([{ name: "Real Person", role: "creator" }]);
		expect(row.release_date).toBeNull();
		expect(row.year).toBe(2010);
		expect(row.cover_color).toBeNull();
	});
});

// --- service -----------------------------------------------------------------------------

describe("sources service", () => {
	test("searchPlan picks the first enabled source per kind", async () => {
		const { service } = makeService();
		const plan = await service.searchPlan({ scope: ["show", "manga", "anime", "game"] });
		expect(plan).toEqual([
			{ source: "tvmaze", name: "TVMAZE", kinds: ["show"] },
			{ source: "kitsu", name: "Kitsu", kinds: ["manga", "anime"] },
		]);
		const keyed = makeService({ keys: { tmdb_token: "tok" } });
		expect((await keyed.service.searchPlan({ scope: ["show", "movie"] }))[0]).toEqual({ source: "tmdb", name: "TMDB", kinds: ["show", "movie"] });
	});

	test("addFromHit stores the work, its cover and an entry; a second add never duplicates", async () => {
		const { service, db, dataDir } = makeService();
		const r = await service.addFromHit({ source: "kitsu", sourceId: "42", kind: "manga", status: "in_progress" });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		const work = getWorkRow(db, r.workId)!;
		expect(work.title).toBe("Title 42");
		expect(work.cover_file).toBe(`${r.workId}.png`);
		expect(work.cover_url).toBe("https://media.kitsu.app/42.png");
		expect(existsSync(join(dataDir, "covers/full", `${r.workId}.png`))).toBe(true);
		expect(existsSync(join(dataDir, "covers/thumb", `${r.workId}.jpg`))).toBe(true);
		expect((db.query("SELECT COUNT(*) AS n FROM img_cache").get() as { n: number }).n).toBe(1);
		expect(entries.getEntryForWork(db, r.workId)!.status).toBe("in_progress");

		const again = await service.addFromHit({ source: "kitsu", sourceId: "42", kind: "manga", status: "completed", rating: 8 });
		expect(again).toEqual({ ok: true, workId: r.workId, entryId: r.entryId });
		expect((db.query("SELECT COUNT(*) AS n FROM entries").get() as { n: number }).n).toBe(1);
		const entry = entries.getEntryForWork(db, r.workId)!;
		expect(entry.status).toBe("completed");
		expect(entry.rating).toBe(8);
	});

	test("addFromHit reports source errors plainly", async () => {
		const { service } = makeService();
		expect(await service.addFromHit({ source: "kitsu", sourceId: "missing", kind: "manga", status: "backlog" })).toEqual({
			ok: false,
			error: "Kitsu doesn't have that title.",
		});
		expect((await service.addFromHit({ source: "nope" as never, sourceId: "1", kind: "manga", status: "backlog" })).ok).toBe(false);
	});

	test("searchSource marks hits already in the library", async () => {
		const { service } = makeService();
		const added = await service.addFromHit({ source: "kitsu", sourceId: "2", kind: "manga", status: "backlog" });
		if (!added.ok) throw new Error(added.error);
		const r = await service.searchSource({ source: "kitsu", q: "title", kinds: ["manga"], requestId: "r1" });
		expect(r.error).toBeNull();
		expect(r.hits.map((h) => h.sourceId)).toEqual(["1", "2", "3"]);
		expect(r.hits[1]!.inLibrary).toEqual({ workId: added.workId, entryId: added.entryId });
		expect(r.hits[0]!.inLibrary).toBeNull();
		// Found through work_ids too: the MangaUpdates id from the stored details.
		const marked = await service.searchForImport("title", ["manga"]);
		expect(marked.find((h) => h.sourceId === "2")!.inLibrary?.workId).toBe(added.workId);
	});

	test("searchSource needs the key for keyed sources", async () => {
		const { service } = makeService();
		const r = await service.searchSource({ source: "tmdb", q: "x", kinds: ["movie"], requestId: "r2" });
		expect(r.hits).toEqual([]);
		expect(r.error).toContain("needs an API key");
	});

	test("searchLibrary finds your entries locally", async () => {
		const { service } = makeService();
		await service.addFromHit({ source: "kitsu", sourceId: "9", kind: "manga", status: "backlog" });
		expect((await service.searchLibrary({ q: "Title 9" })).map((c) => c.title)).toEqual(["Title 9"]);
		expect(await service.searchLibrary({ q: "  " })).toEqual([]);
	});

	test("browse assembles 30 hits across source pages and continues from the cursor", async () => {
		const log: string[] = [];
		const { service } = makeService({ log });
		const opts = await service.browseOptions({ group: "manga_anime" });
		expect(opts.sources).toEqual([{ id: "kitsu", name: "Kitsu" }]);
		expect(opts.sorts).toEqual(["trending", "popular"]);
		expect(opts.genres).toEqual(["Action", "Romance"]);
		await service.browseOptions({ group: "manga_anime" });
		expect(log.filter((l) => l === "genres").length).toBe(1);

		const first = await service.browse({ group: "manga_anime", sort: "popular", requestId: "b1" });
		expect(first.error).toBeNull();
		expect(first.hits.length).toBe(36);
		expect(first.cursor).toBe("kitsu:4");
		expect(log.filter((l) => l.startsWith("browse:"))).toEqual([
			"browse:1:popular:anime,manga,manhwa,manhua",
			"browse:2:popular:anime,manga,manhwa,manhua",
			"browse:3:popular:anime,manga,manhwa,manhua",
		]);
		const next = await service.browse({ group: "manga_anime", sort: "popular", cursor: first.cursor, requestId: "b2" });
		expect(next.hits[0]!.sourceId).toBe("b4-0");
	});

	test("browse explains a missing key", async () => {
		const { service } = makeService();
		const opts = await service.browseOptions({ group: "games" });
		expect(opts.sources).toEqual([]);
		const r = await service.browse({ group: "games", sort: "popular", requestId: "b3" });
		expect(r.hits).toEqual([]);
		expect(r.error).toBeTruthy();
	});

	test("previewHit returns a WorkView with cached covers, without storing anything", async () => {
		const { service, db } = makeService();
		const r = await service.previewHit({ source: "kitsu", sourceId: "5", kind: "manga" });
		if ("error" in r) throw new Error(r.error);
		expect(r.work.title).toBe("Title 5");
		expect(r.work.cover.full).toMatch(/^appdata:\/\/cache\/img\//);
		expect(r.inLibrary).toBeNull();
		expect((db.query("SELECT COUNT(*) AS n FROM works").get() as { n: number }).n).toBe(0);
	});

	test("rematchWork points a hand-made work at a source title and keeps the entry", async () => {
		const { service, db } = makeService();
		const workId = transaction(db, () => {
			const id = insertManualWork(db, { title: "my manga", kind: "manga" });
			entries.insertEntry({ db }, id, { status: "in_progress", progress: { value: 12 } });
			return id;
		});
		expect(await service.rematchWork({ workId, source: "kitsu", sourceId: "11", kind: "manga" })).toEqual({ ok: true });
		const row = getWorkRow(db, workId)!;
		expect(row.source).toBe("kitsu");
		expect(row.source_id).toBe("11");
		expect(row.title).toBe("Title 11");
		expect(row.cover_file).toBe(`${workId}.png`);
		expect(entries.getEntryForWork(db, workId)!.progress_value).toBe(12);

		// A second work can't claim the same source title.
		const other = transaction(db, () => insertManualWork(db, { title: "dupe", kind: "manga" }));
		const clash = await service.rematchWork({ workId: other, source: "kitsu", sourceId: "11", kind: "manga" });
		expect(clash.ok).toBe(false);
	});

	test("upsertWorkFromHit stores a work without an entry, once", async () => {
		const log: string[] = [];
		const { service, db } = makeService({ log });
		const id = await service.upsertWorkFromHit({ source: "kitsu", sourceId: "77", kind: "manga" });
		expect(await service.upsertWorkFromHit({ source: "kitsu", sourceId: "77", kind: "manga" })).toBe(id);
		expect(log.filter((l) => l === "details:77").length).toBe(1);
		expect(entries.getEntryForWork(db, id)).toBeNull();
		expect(findWorkBySource(db, "mangaupdates", "mu-77")).toBe(id);
	});

	test("cancel aborts an in-flight search quietly", async () => {
		const db = freshDb();
		let seen: AbortSignal | undefined;
		const slow = (): SourceAdapter => ({
			...fakeKitsu()(null),
			search: (_q, _k, o) =>
				new Promise((_resolve, reject) => {
					seen = o?.signal;
					o?.signal?.addEventListener("abort", () => reject(new SourceError("kitsu", "cancelled", "Cancelled.")));
				}),
		});
		const service = createSourceService({ db, dataDir: tempDir(), secrets: memoryStore(), factories: [slow] });
		const p = service.searchSource({ source: "kitsu", q: "x", kinds: ["manga"], requestId: "slow" });
		await Bun.sleep(5);
		expect(await service.cancel({ requestId: "slow" })).toEqual({ ok: true });
		expect(seen?.aborted).toBe(true);
		expect(await p).toEqual({ hits: [], error: null });
	});

	test("testSource needs the key first", async () => {
		const { service } = makeService();
		expect(await service.testSource({ sourceId: "tmdb" })).toEqual({ ok: false, error: "Add the key first." });
		expect(await service.testSource({ sourceId: "kitsu" })).toEqual({ ok: true });
	});
});

describe("game artwork", () => {
	const game = {
		id: 1985,
		name: "Example",
		game_type: 0,
		cover: { image_id: "co1v85" },
		websites: [{ url: "https://somewhere.invalid/app/777/" }, { url: "https://store.steampowered.com/app/287700/Example/" }],
	};
	const storeUrl = "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/287700/library_600x900.jpg";
	const ref = { source: "igdb" as const, sourceId: "1985", kind: "game" as const };
	const art = () => respond(200, { "content-type": "image/png" }, PNG);
	function setupGame(image: Route, onCoverMiss?: () => void) {
		const db = freshDb(),
			dataDir = tempDir();
		const { fn, calls } = fakeFetch((url, init) => {
			if (url === "https://api.igdb.com/v4/games") return Response.json([game]);
			return image(url, init);
		});
		const secrets = memoryStore({ igdb_client_id: "example", igdb_client_secret: "example", igdb_access_token: "token|4102444800000" });
		const service = createSourceService({ db, dataDir, secrets, fetch: fn, onCoverMiss });
		return { db, dataDir, service, calls };
	}
	test("IGDB 403 falls back to the same Steam app for search, preview and add. The image is downloaded once", async () => {
		const { service, db, dataDir, calls } = setupGame((url) => (url === storeUrl ? art() : respond(403)));
		const search = await service.searchSource({ source: "igdb", q: "Example", kinds: ["game"], requestId: "one" });
		const thumb = await service.cacheImage({ url: search.hits[0]!.thumbUrl! });
		expect(thumb.src).toStartWith("appdata://cache/img/");
		const preview = await service.previewHit(ref);
		expect(preview).toMatchObject({ work: { cover: { full: thumb.src, thumb: thumb.src } } });
		const r = await service.addFromHit({ ...ref, status: "backlog" });
		if (!r.ok) throw new Error(r.error);
		expect(getWorkRow(db, r.workId)?.cover_url).toBe(storeUrl);
		expect(existsSync(join(dataDir, "covers/full", r.workId + ".png"))).toBe(true);
		expect(existsSync(join(dataDir, "covers/thumb", r.workId + ".jpg"))).toBe(true);
		expect(calls.filter((c) => c.url === storeUrl)).toHaveLength(1);
		expect(calls.some((c) => c.url.includes("helix") || c.url.includes("somewhere.invalid"))).toBe(false);
		expect(new Headers(calls.find((c) => c.url === storeUrl)?.init?.headers).has("Authorization")).toBe(false);
	});
	test("a working primary never contacts the alternates", async () => {
		const { service, calls } = setupGame((url) => (url.includes("images.igdb.com") ? art() : respond(404)));
		const r = await service.addFromHit({ ...ref, status: "backlog" });
		expect(r.ok).toBe(true);
		expect(calls.map((c) => new URL(c.url).hostname)).toEqual(["api.igdb.com", "images.igdb.com"]);
	});
	test("Twitch covers require a matching IGDB id and use a single lookup for both sizes", async () => {
		const { service, calls } = setupGame((url) => {
			if (url === "https://api.twitch.tv/helix/games?igdb_id=1985")
				return Response.json({
					data: [
						{ igdb_id: "1984", box_art_url: "https://static-cdn.jtvnw.net/ttv-boxart/wrong.jpg" },
						{ igdb_id: "1985", box_art_url: "https://static-cdn.jtvnw.net/ttv-boxart/correct-{width}x{height}.jpg" },
					],
				});
			return url.endsWith("correct-600x800.jpg") ? art() : respond(403);
		});
		const preview = await service.previewHit(ref);
		if (!("work" in preview)) throw new Error(preview.error);
		expect(preview.work.cover.full).toStartWith("appdata://cache/img/");
		expect(calls.filter((c) => c.url.includes("helix"))).toHaveLength(1);
		expect(calls.some((c) => c.url.includes("wrong.jpg"))).toBe(false);
	});
	test("offline add keeps the game. A later pass repairs a null file, respects removals and skips existing covers", async () => {
		let online = false,
			misses = 0;
		const { service, db, dataDir } = setupGame(
			(url) => (online && url === storeUrl ? art() : respond(404)),
			() => misses++,
		);
		const r = await service.addFromHit({ ...ref, status: "in_progress" });
		if (!r.ok) throw new Error(r.error);
		expect(misses).toBe(1);
		expect(getWorkRow(db, r.workId)?.cover_file).toBeNull();
		online = true;
		const { createCoverRefill, removeCover } = await import("../src/core/covers");
		let done!: () => void;
		const finished = new Promise<void>((resolve) => (done = resolve));
		const refill = createCoverRefill({ db, dataDir, store: (id, url) => service.storeCover(id, url, true), onChange: done });
		expect(refill.start()).toBe(1);
		await finished;
		expect(getWorkRow(db, r.workId)?.cover_file).toBe(r.workId + ".png");
		expect(entries.getEntryForWork(db, r.workId)?.status).toBe("in_progress");
		expect(refill.start()).toBe(0);
		removeCover({ db, dataDir }, r.workId);
		expect(refill.start()).toBe(0);
	});
});
