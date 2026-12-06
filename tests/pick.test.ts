import { describe, expect, test } from "bun:test";
import { createCore, type Shell } from "../src/core/app";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { lengthOf, pick } from "../src/core/pick";
import { memoryStore } from "../src/core/secrets";
import { getSetting, saveFindPlaces } from "../src/core/settings";
import { insertManualWork } from "../src/core/works";
import { DEFAULT_FIND_PLACES, findUrl, hasTitleSlot, isWebUrl, placesFor } from "../src/shared/find";
import type { Kind, Status, WorkInput } from "../src/shared/rpc";

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	let t = new Date(2026, 10, 5, 9, 0).getTime();
	const clock = () => new Date(t);
	const ctx = { db, clock, origin: "app" as const };
	const add = (title: string, kind: Kind, status: Status, work: Partial<WorkInput> = {}, entry: Partial<entries.EntryInit> = {}) => {
		t += 60_000;
		return transaction(db, () => {
			const workId = insertManualWork(db, { title, kind, ...work }, clock);
			const entryId = entries.insertEntry(ctx, workId, { status, ...entry });
			return { workId, entryId };
		});
	};
	return { db, clock, add };
}

/** Always the first of the window: the best fit. */
const best = { rng: () => 0 };
const miura = [{ name: "Kentaro Miura", role: "author" }];

describe("lengthOf", () => {
	test("reads whatever the work says about itself", () => {
		expect(lengthOf({ runtime_minutes: 95 }, null, "none")).toEqual({ bucket: "short", label: "1h 35m" });
		expect(lengthOf({ runtime_minutes: 120 }, null, "none")).toEqual({ bucket: "medium", label: "2h" });
		expect(lengthOf({ runtime_minutes: 181 }, null, "none")?.bucket).toBe("long");
		expect(lengthOf({ pages: 180 }, null, "page")).toEqual({ bucket: "short", label: "180 pages" });
		expect(lengthOf({ tracks: [{ n: 1, title: "a", seconds: 1500 }, { n: 2, title: "b", seconds: 1500 }] }, null, "track")).toEqual({ bucket: "medium", label: "50 min" });
		expect(lengthOf({}, 12, "episode")).toEqual({ bucket: "short", label: "12 episodes" });
		expect(lengthOf({}, 1, "volume")?.label).toBe("1 volume");
		expect(lengthOf({}, 364, "chapter")?.bucket).toBe("long");
	});

	test("is null when the work doesn't say", () => {
		expect(lengthOf({}, null, "chapter")).toBeNull();
		expect(lengthOf({}, 40, "none")).toBeNull();
		expect(lengthOf({ tracks: [{ n: 1, title: "a" }] }, null, "track")).toBeNull();
	});
});

describe("pick", () => {
	test("an empty pool says so", () => {
		const { db } = setup();
		expect(pick(db, { from: "backlog" })).toEqual({ pick: null, others: [], pool: 0, fits: 0, genres: [], wrapped: false });
	});

	test("the next best come back with the pick, best first, without it or anything already handed out", () => {
		const { db, add } = setup();
		add("Berserk", "manga", "completed", { creators: miura }, { rating: 10 });
		add("Slop Isekai", "manga", "completed", {}, { rating: 4 });
		const giganto = add("Gigantomakhia", "manga", "backlog", { creators: miura });
		add("Aaa", "manga", "backlog");
		add("Bbb", "manga", "backlog");
		const r = pick(db, { from: "backlog" }, best);
		expect(r.pick?.card.title).toBe("Gigantomakhia");
		expect(r.others.map((c) => c.title)).toEqual(["Aaa", "Bbb"]);
		const next = pick(db, { from: "backlog", seen: [giganto.entryId] }, best);
		expect(next.pick?.card.title).toBe("Aaa");
		expect(next.others.map((c) => c.title)).toEqual(["Bbb"]);
	});

	test("prefers a creator you rated highly, and says why", () => {
		const { db, add } = setup();
		add("Berserk", "manga", "completed", { creators: miura, genres: ["Dark Fantasy"] }, { rating: 10 });
		add("Slop Isekai", "manga", "completed", { genres: ["Isekai"] }, { rating: 4 });
		add("Gigantomakhia", "manga", "backlog", { creators: miura });
		add("Another Isekai", "manga", "backlog", { genres: ["Isekai"] });
		const r = pick(db, { from: "backlog" }, best);
		expect(r.pool).toBe(2);
		expect(r.pick?.card.title).toBe("Gigantomakhia");
		expect(r.pick?.reasons).toEqual(["From Kentaro Miura, who made Berserk (★★★★★)."]);
	});

	test("genres you rate above your average count, on three works or more", () => {
		const { db, add } = setup();
		for (const t of ["A", "B", "C"]) add(t, "movie", "completed", { genres: ["Noir"] }, { rating: 10 });
		for (const t of ["D", "E", "F"]) add(t, "movie", "completed", { genres: ["Musical"] }, { rating: 4 });
		add("Chinatown", "movie", "backlog", { genres: ["Noir"] });
		add("Cats", "movie", "backlog", { genres: ["Musical"] });
		const r = pick(db, { from: "backlog" }, best);
		expect(r.pick?.card.title).toBe("Chinatown");
		expect(r.pick?.reasons).toEqual(["You rate Noir highly."]);
		expect(r.genres).toEqual(["Musical", "Noir"]);
	});

	test("with nothing to go on, the reason is how long it's waited", () => {
		const { db, add } = setup();
		add("Dune", "book", "backlog");
		expect(pick(db, { from: "backlog" }).pick?.reasons).toEqual(["In your backlog since Nov 2026."]);
	});

	test("group, genre, length and year narrow it; unknown lengths never fit a length", () => {
		const { db, add } = setup();
		add("Short Film", "movie", "backlog", { details: { runtime_minutes: 80 }, genres: ["Drama"], releaseDate: "1995" });
		add("Long Film", "movie", "backlog", { details: { runtime_minutes: 200 }, genres: ["Drama"], releaseDate: "2021" });
		add("Mystery Film", "movie", "backlog", { genres: ["Drama"] });
		add("A Manga", "manga", "backlog", { totalUnits: 20, genres: ["Drama"] });
		const group = getSetting(db, "medium_groups").find((g) => g.kinds.includes("movie"))!.id;
		expect(pick(db, { from: "backlog", group }).pool).toBe(3);
		const short = pick(db, { from: "backlog", group, length: "short" });
		expect([short.fits, short.pick?.card.title, short.pick?.length]).toEqual([1, "Short Film", "1h 20m"]);
		expect(pick(db, { from: "backlog", length: "short" }).fits).toBe(2); // the 20-chapter manga too
		expect(pick(db, { from: "backlog", yearFrom: 2020, yearTo: 2029 }).pick?.card.title).toBe("Long Film");
		expect(pick(db, { from: "backlog", genre: "Horror" })).toMatchObject({ pick: null, pool: 4, fits: 0 });
	});

	test("Another doesn't repeat until every fit was seen, then starts over without the last one", () => {
		const { db, add } = setup();
		const ids = ["One", "Two", "Three"].map((t) => add(t, "game", "backlog").entryId);
		const seen: string[] = [];
		for (let i = 0; i < 3; i++) {
			const r = pick(db, { from: "backlog", seen });
			expect(r.wrapped).toBe(false);
			expect(seen).not.toContain(r.pick!.card.entryId);
			seen.push(r.pick!.card.entryId);
		}
		expect([...seen].sort()).toEqual([...ids].sort());
		const again = pick(db, { from: "backlog", seen });
		expect(again.wrapped).toBe(true);
		expect(again.pick!.card.entryId).not.toBe(seen[2]);
	});

	test("paused draws from on hold and revisit, and says where you left off", () => {
		const { db, add } = setup();
		add("Vagabond", "manga", "hiatus");
		add("Dropped Thing", "manga", "dropped");
		add("Monster", "manga", "on_hold", {}, { progress: { value: 42 } });
		const r = pick(db, { from: "paused" });
		expect(r.pool).toBe(1);
		expect(r.pick?.reasons[0]).toBe("You left off at Ch. 42.");
	});

	test("an old favourite is finished and rated ★★★★ or more, or loved", () => {
		const { db, add } = setup();
		add("Fine", "movie", "completed", {}, { rating: 6 });
		add("Great", "movie", "completed", {}, { rating: 9, finishedOn: "2019" });
		add("Loved", "movie", "completed", {}, { loved: true });
		add("Unfinished", "movie", "in_progress", {}, { rating: 10 });
		const r = pick(db, { from: "again" }, best);
		expect(r.pool).toBe(2);
		expect(r.pick?.card.title).toBe("Great");
		expect(r.pick?.reasons).toEqual(["You gave it ★★★★½.", "You last finished it in 2019."]);
	});
});

describe("where to find", () => {
	test("a link fills in the title, creator and year, encoded", () => {
		expect(findUrl({ url: "https://x.test/s?q={title}" }, { title: "Dungeon Meshi & Co." })).toBe("https://x.test/s?q=Dungeon%20Meshi%20%26%20Co.");
		expect(findUrl({ url: "https://x.test/s?q=%s" }, { title: "Dune" })).toBe("https://x.test/s?q=Dune");
		expect(findUrl({ url: "https://x.test/{title}%20{creator}?y={year}" }, { title: "Blue", creator: "Joni Mitchell", year: 1971 })).toBe("https://x.test/Blue%20Joni%20Mitchell?y=1971");
		// No creator: no stray space left at the end of the search.
		expect(findUrl({ url: "https://x.test/s?q={title}%20{creator}" }, { title: "Blue" })).toBe("https://x.test/s?q=Blue");
	});

	test("only web links open", () => {
		expect(findUrl({ url: "file:///etc/passwd?{title}" }, { title: "x" })).toBeNull();
		expect(findUrl({ url: "javascript:alert('{title}')" }, { title: "x" })).toBeNull();
		expect(isWebUrl("https://a.test/?q={title}")).toBe(true);
		expect(hasTitleSlot("https://a.test/")).toBe(false);
	});

	test("the built-in places are valid, uniquely named, and every built-in kind has one of its own", () => {
		const names = DEFAULT_FIND_PLACES.map((p) => p.name.toLowerCase());
		expect(new Set(names).size).toBe(names.length);
		for (const p of DEFAULT_FIND_PLACES) expect(isWebUrl(p.url) && hasTitleSlot(p.url)).toBe(true);
		for (const kind of ["movie", "show", "anime", "manga", "manhwa", "manhua", "light_novel", "web_novel", "book", "comic", "game", "album"])
			expect(placesFor(DEFAULT_FIND_PLACES, kind).some((p) => p.kinds.length)).toBe(true);
		// A kind of your own still gets the places meant for everything.
		expect(placesFor(DEFAULT_FIND_PLACES, "podcast").map((p) => p.name)).toEqual(["Web Search"]);
	});

	test("saving checks names and links; opening builds the link from the stored place", async () => {
		const { db } = setup();
		const opened: string[] = [];
		const shell: Shell = { pickFolder: async () => null, pickImageFile: async () => null, pickImportFile: async () => null, reveal: () => {}, openExternal: (url) => void opened.push(url) };
		const core = createCore({ db, secrets: memoryStore(), shell, app: { name: "Compendium", version: "0.1.0", channel: "test", dataDir: "/data", dbPath: ":memory:", snapshot: null } });
		expect((await core.getFindPlaces({})).isDefault).toBe(true);

		const mine = { name: "My Shelf", url: "https://shelf.test/find?q={title}", kinds: ["manga", "nonsense_kind"] };
		expect(saveFindPlaces(db, [mine, { ...mine, name: "my shelf" }])).toEqual({ ok: false, error: 'There are two places called "my shelf".' });
		expect(saveFindPlaces(db, [{ ...mine, url: "shelf.test/{title}" }]).ok).toBe(false);
		expect(saveFindPlaces(db, [{ ...mine, url: "https://shelf.test/" }])).toEqual({ ok: false, error: 'Put {title} in the link for "My Shelf", where the title goes.' });
		expect(await core.saveFindPlaces({ places: [mine] })).toEqual({ ok: true });
		expect(await core.getFindPlaces({})).toEqual({ places: [{ ...mine, kinds: ["manga"] }], isDefault: false });

		expect(await core.openFindPlace({ place: "My Shelf", title: "Blame!" })).toEqual({ ok: true });
		expect(opened).toEqual(["https://shelf.test/find?q=Blame!"]);
		expect((await core.openFindPlace({ place: "JustWatch", title: "Heat" })).ok).toBe(false);

		expect(await core.resetFindPlaces({})).toEqual({ ok: true });
		expect((await core.getFindPlaces({})).isDefault).toBe(true);
		expect((await core.pick({ from: "backlog" })).pool).toBe(0);
	});
});
