import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { openDatabase, transaction, type Db } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import { nowIso } from "../src/core/db/time";
import { ulid } from "../src/core/db/ulid";
import * as entries from "../src/core/entries";
import { renderCompendium } from "../src/core/export/compendium";
import { backloggdDrafts, takeRating } from "../src/core/import/backloggd";
import { compendiumDrafts } from "../src/core/import/compendium";
import { parseCsv, parseCsvObjects, toCsv } from "../src/core/import/csv";
import { classifyPath, letterboxdDrafts, readLetterboxdPath } from "../src/core/import/letterboxd";
import { matchKey, pickAutoMatch } from "../src/core/import/match";
import { createImportService } from "../src/core/import/service";
import { builtinRegistry } from "../src/shared/kinds";
import { getSetting } from "../src/core/settings";
import type { SourceService } from "../src/core/sources/service";
import { insertManualWork } from "../src/core/works";
import type { BuiltinKind, CatalogHit, HitRef, Kind, SourceId } from "../src/shared/rpc";

// A clock we can move: Nov 6 2026, 9:00 local.
function makeClock(start = new Date(2026, 10, 6, 9, 0)) {
	let t = start.getTime();
	return Object.assign(() => new Date(t), { advance: (ms: number) => (t += ms) });
}

const hit = (source: SourceId, sourceId: string, kind: BuiltinKind, title: string, year: number | null = null, altTitles: string[] = []): CatalogHit => ({
	source,
	sourceId,
	kind,
	kindFrom: "source",
	title,
	altTitles,
	year,
	coverUrl: null,
	thumbUrl: null,
	creators: [],
	subtitle: null,
	inLibrary: null,
});

/** A works row as the sources service would store it. */
function insertSourcedWork(db: Db, h: { source: string; sourceId: string; kind: Kind; title: string; year?: number | null }): string {
	const id = ulid();
	const now = nowIso();
	db.query("INSERT INTO works (id, kind, title, year, source, source_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
		id,
		h.kind,
		h.title,
		h.year ?? null,
		h.source,
		h.sourceId,
		now,
		now,
	);
	return id;
}

/** A SourceService that answers from a fixed catalogue and never touches the network. */
function fakeSources(db: Db, catalog: CatalogHit[]) {
	const calls = { search: [] as string[], upsert: [] as string[], rematch: [] as string[] };
	const sources = {
		async searchForImport(q: string, kinds: Kind[]) {
			calls.search.push(q);
			const k = matchKey(q);
			return catalog.filter((h) => kinds.includes(h.kind) && [h.title, ...h.altTitles].some((t) => matchKey(t).includes(k) || k.includes(matchKey(t))));
		},
		async upsertWorkFromHit(ref: HitRef) {
			calls.upsert.push(`${ref.source}:${ref.sourceId}`);
			const h = catalog.find((c) => c.source === ref.source && c.sourceId === ref.sourceId);
			if (!h) throw new Error("not found");
			return insertSourcedWork(db, { ...h, year: h.year });
		},
		async rematchWork(p: { workId: string } & HitRef) {
			calls.rematch.push(`${p.workId}->${p.source}:${p.sourceId}`);
			db.query("UPDATE works SET source = ?, source_id = ? WHERE id = ?").run(p.source, p.sourceId, p.workId);
			return { ok: true as const };
		},
	};
	return { sources: sources as unknown as SourceService, calls };
}

function setup(catalog: CatalogHit[] = []) {
	const db = openDatabase(":memory:");
	migrate(db);
	const clock = makeClock();
	const { sources, calls } = fakeSources(db, catalog);
	const svc = createImportService({ db, sources, clock, concurrency: 2 });
	const run = async (origin: "compendium" | "letterboxd" | "backloggd", input: { text?: string; path?: string }) => {
		const r = await svc.startImport({ origin, ...input });
		if (!r.ok) throw new Error(r.error);
		await svc.idle(r.sessionId);
		return r.sessionId;
	};
	const view = async (sessionId: string) => (await svc.getImportSession({ sessionId }))!;
	const entryOf = (title: string, kind?: Kind) =>
		db
			.query(`SELECT e.*, w.kind, w.source, w.source_id FROM entries e JOIN works w ON w.id = e.work_id WHERE w.title = ? ${kind ? "AND w.kind = ?" : ""}`)
			.get(...(kind ? [title, kind] : [title])) as (entries.EntryRow & { kind: Kind; source: string; source_id: string | null }) | null;
	return { db, clock, svc, calls, run, view, entryOf };
}

// --- parsing -------------------------------------------------------------------------------

describe("CSV", () => {
	test("quotes, commas, newlines, CRLF and a byte-order mark", () => {
		const text = '﻿Date,Name,Year\r\n2026-01-01,"Crouching Tiger, Hidden Dragon",2000\r\n2026-01-02,"Say ""Hi""\nagain",1999\r\n';
		expect(parseCsv(text)).toEqual([
			["Date", "Name", "Year"],
			["2026-01-01", "Crouching Tiger, Hidden Dragon", "2000"],
			["2026-01-02", 'Say "Hi"\nagain', "1999"],
		]);
		expect(parseCsvObjects(text)[0]).toEqual({ Date: "2026-01-01", Name: "Crouching Tiger, Hidden Dragon", Year: "2000" });
		expect(parseCsv(toCsv(["a", "b"], [["x,y", 'q"'], [null, 3]]))).toEqual([["a", "b"], ["x,y", 'q"'], ["", "3"]]);
	});
});

describe("COMPENDIUM drafts", () => {
	test("the sample note: kinds to match, the review flag, skipped lines kept", async () => {
		const text = await Bun.file(join(import.meta.dir, "../fixtures/sample-compendium.txt")).text();
		const { drafts, links } = compendiumDrafts(text + "\nsomething odd\n");
		expect(links.letterboxd).toBe("https://letterboxd.com/example/");
		const mentalist = drafts.find((d) => d.title === "The Mentalist")!;
		expect(mentalist).toMatchObject({ kind: "show", status: "in_progress", progress: { text: "progress on Stremio" } });
		expect(mentalist.kinds).toContain("show");
		const boruto = drafts.filter((d) => d.title === "Boruto");
		expect(boruto.map((d) => [d.kind, d.review])).toEqual([
			["anime", true],
			["manga", true],
		]);
		expect(drafts.find((d) => d.title === "The Beginning After the End" && d.kind === "web_novel")!.kinds).toEqual(["web_novel"]);
		expect(drafts.at(-1)).toMatchObject({ raw: "something odd", skip: true });
	});

	test("the hidden comment supplies what isn't visible; visible fields win", () => {
		const { drafts } = compendiumDrafts(
			[
				"IN PROGRESS",
				"Books",
				'- Dune (book) — p. 50 (own copy) ~★★★★ ♥ <!-- c:{"src":"hardcover","id":"123","started":"2026-01-02","owned":0,"times":1,"note":"ignored"} -->',
				"  > what it changed: everything",
				'- Fate/stay night (Unlimited Blade Works) <!-- c:{"src":"kitsu","id":"9","title":"Fate/stay night (Unlimited Blade Works)"} -->',
				'- Odd <!-- c:{"src":"manual","title":"Odd","ptext":"Ch. 5","unit":"volume","value":2} -->',
			].join("\n"),
		);
		expect(drafts[0]).toMatchObject({
			title: "Dune",
			kind: "book",
			rating: 8,
			provisional: true,
			loved: true,
			progress: { value: 50, unit: "page" },
			note: "own copy",
			owned: false, // the comment says not owned, whatever the note says
			startedOn: "2026-01-02",
			timesCompleted: 1,
			why: "everything",
			ref: { source: "hardcover", sourceId: "123" },
		});
		expect(drafts[1]).toMatchObject({ title: "Fate/stay night (Unlimited Blade Works)", note: null, ref: { source: "kitsu", sourceId: "9" } });
		expect(drafts[2]).toMatchObject({ title: "Odd", ref: { manual: true }, progress: { text: "Ch. 5", unit: "volume", value: 2 } });
	});
});

describe("Letterboxd", () => {
	const csv = (rows: string[]) => `﻿${rows.join("\r\n")}\r\n`;
	const files = {
		"watched.csv": csv([
			"Date,Name,Year,Letterboxd URI",
			"2024-01-01,Blade Runner 2049,2017,https://boxd.it/aaa",
			"2024-01-02,Cats,2019,https://boxd.it/bbb",
			'2024-01-03,"Crouching Tiger, Hidden Dragon",2000,https://boxd.it/ccc',
		]),
		"ratings.csv": csv(["Date,Name,Year,Letterboxd URI,Rating", "2024-01-01,Blade Runner 2049,2017,https://boxd.it/aaa,5", "2024-01-02,Cats,2019,https://boxd.it/bbb,0.5"]),
		"diary.csv": csv([
			"Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date",
			"2024-01-01,Blade Runner 2049,2017,https://boxd.it/d1,5,,,2023-12-30",
			"2025-06-01,Blade Runner 2049,2017,https://boxd.it/d2,5,Yes,,2025-05-31",
			'2024-01-03,"Crouching Tiger, Hidden Dragon",2000,https://boxd.it/d3,3.5,,,2024-01-03',
		]),
		"watchlist.csv": csv(["Date,Name,Year,Letterboxd URI", "2024-02-01,Perfect Days,2023,https://boxd.it/eee"]),
		"likes/films.csv": csv(["Date,Name,Year,Letterboxd URI", "2024-01-01,Blade Runner 2049,2017,https://boxd.it/aaa"]),
		"deleted/diary.csv": csv(["Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date", "2024-01-01,Ghost Film,2001,x,1,,,2024-01-01"]),
		"orphaned/watched.csv": csv(["Date,Name,Year,Letterboxd URI", "2024-01-01,Orphan,2001,x"]),
		"reviews.csv": csv(["Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date"]),
	};

	function writeZip(): string {
		const dir = mkdtempSync(join(tmpdir(), "compendium-lb-"));
		const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
		const path = join(dir, "letterboxd-me-2026-11-06-09-00-utc.zip");
		writeFileSync(path, zip);
		return path;
	}

	test("which files are read", () => {
		expect(classifyPath("letterboxd-me/watched.csv")).toBe("watched");
		expect(classifyPath("likes/films.csv")).toBe("likes");
		expect(classifyPath("likes/reviews.csv")).toBeNull();
		expect(classifyPath("deleted/diary.csv")).toBeNull();
		expect(classifyPath("lists/watched.csv")).toBeNull();
		expect(classifyPath("reviews.csv")).toBeNull();
	});

	test("a ZIP merges into one draft per film, per the spec's mapping", () => {
		const drafts = letterboxdDrafts(readLetterboxdPath(writeZip()));
		expect(drafts.map((d) => d.title)).toEqual(["Blade Runner 2049", "Cats", "Crouching Tiger, Hidden Dragon", "Perfect Days"]);
		const br = drafts[0]!;
		expect(br).toMatchObject({ status: "completed", rating: 10, provisional: false, loved: true, finishedOn: "2025-05-31", timesCompleted: 2, year: 2017 });
		expect(br.kinds).toEqual(["movie", "show"]);
		expect(drafts[1]).toMatchObject({ rating: 2, loved: false });
		expect(drafts[1]!.warnings[0]).toContain("½★");
		expect(drafts[2]).toMatchObject({ rating: 7, timesCompleted: 1, finishedOn: "2024-01-03" });
		expect(drafts[3]).toMatchObject({ status: "backlog", rating: null, timesCompleted: null });
	});

	test("an unzipped folder reads the same", () => {
		const dir = mkdtempSync(join(tmpdir(), "compendium-lbdir-"));
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(join(dir, "export", name, ".."), { recursive: true });
			writeFileSync(join(dir, "export", name), text);
		}
		expect(letterboxdDrafts(readLetterboxdPath(dir)).map((d) => d.title)).toHaveLength(4);
	});

	test("through the service: matched on TMDB, committed with real diary dates", async () => {
		const s = setup([hit("tmdb", "movie:335984", "movie", "Blade Runner 2049", 2017), hit("tmdb", "movie:1", "movie", "Blade Runner", 1982)]);
		const id = await s.run("letterboxd", { path: writeZip() });
		const v = await s.view(id);
		expect(v.items.find((i) => i.title === "Blade Runner 2049")!.state).toBe("auto_matched");
		const r = await s.svc.commitImport({ sessionId: id });
		expect(r).toMatchObject({ ok: true, created: 1, pending: 3 });
		expect(s.entryOf("Blade Runner 2049")).toMatchObject({
			status: "completed",
			rating: 10,
			rating_provisional: 0,
			loved: 1,
			finished_on: "2025-05-31",
			started_on: null,
			times_completed: 2,
			origin: "letterboxd",
		});
	});
});

describe("Backloggd", () => {
	test("status batches and every rating style", () => {
		const drafts = backloggdDrafts(
			["Elden Ring — 5", "Played", "Hades - 4.5", "Celeste ★★★★", "Outer Wilds 9/10", "Persona 5", "Retired", "Tetris: 3", "Playing", "Balatro", "Backlog", "Disco Elysium (2019)", "Shelved", "- Hollow Knight", "Abandoned", "Anthem — 0.5"].join("\n"),
		);
		expect(drafts.map((d) => [d.title, d.status, d.rating])).toEqual([
			["Elden Ring", "completed", 10],
			["Hades", "completed", 9],
			["Celeste", "completed", 8],
			["Outer Wilds", "completed", 9],
			["Persona 5", "completed", null],
			["Tetris", "completed", 6],
			["Balatro", "in_progress", null],
			["Disco Elysium", "backlog", null],
			["Hollow Knight", "on_hold", null],
			["Anthem", "dropped", 2],
		]);
		expect(drafts.find((d) => d.title === "Disco Elysium")!.year).toBe(2019);
		expect(drafts.every((d) => d.kind === "game" && d.kinds.join() === "game")).toBe(true);
		expect(takeRating("Hades — 8")).toMatchObject({ rest: "Hades", rating: 8, warning: "Read 8 as 8/10." });
	});
});

// --- matching ------------------------------------------------------------------------------

describe("the auto-match rule", () => {
	const d = (title: string, kinds: Kind[], year: number | null = null) => ({ title, kinds, year });
	test("exactly one candidate with an equal title, an allowed kind and a close year", () => {
		const one = hit("kitsu", "1", "manga", "Berserk");
		expect(pickAutoMatch(d("Berserk", ["manga"]), [one, hit("kitsu", "2", "manga", "Berserk: The Prototype")])).toBe(one);
		expect(pickAutoMatch(d("berserk!", ["manga"]), [one])).toBe(one); // punctuation and case don't matter
		expect(pickAutoMatch(d("Shingeki no Kyojin", ["anime"]), [hit("kitsu", "3", "anime", "Attack on Titan", null, ["Shingeki no Kyojin"])])).not.toBeNull();
	});
	test("everything else goes to review", () => {
		expect(pickAutoMatch(d("Monster", ["manga", "anime"]), [hit("kitsu", "1", "manga", "Monster"), hit("kitsu", "2", "anime", "Monster")])).toBeNull();
		// …unless the line's own kind breaks the tie: "Monster" under "Manga & Anime" is the manga.
		expect(
			pickAutoMatch({ ...d("Monster", ["manga", "anime"]), kind: "manga" }, [hit("kitsu", "1", "manga", "Monster"), hit("kitsu", "2", "anime", "Monster")])!.sourceId,
		).toBe("1");
		expect(
			pickAutoMatch({ ...d("Monster", ["manga", "anime"]), kind: "manga" }, [hit("kitsu", "1", "manga", "Monster"), hit("kitsu", "3", "manga", "Monster")]),
		).toBeNull();
		expect(pickAutoMatch(d("Berserk", ["anime"]), [hit("kitsu", "1", "manga", "Berserk")])).toBeNull();
		expect(pickAutoMatch(d("Dune", ["movie"], 2021), [hit("tmdb", "1", "movie", "Dune", 1984)])).toBeNull();
		expect(pickAutoMatch(d("Dune", ["movie"], 2021), [hit("tmdb", "1", "movie", "Dune", 1984), hit("tmdb", "2", "movie", "Dune", 2022)])!.sourceId).toBe("2");
		expect(pickAutoMatch(d("Frieren", ["anime"]), [hit("kitsu", "1", "anime", "Frieren: Beyond Journey's End")])).toBeNull();
	});
});

// --- the service -----------------------------------------------------------------------------

const NOTE = [
	"BACKLOG",
	"Manga & web novels / Anime",
	"- Monster",
	"IN PROGRESS",
	"Anime & TV",
	"- The Mentalist — progress on Stremio",
	"Dropped",
	"- Boruto — Ep. 183 / Ch. 61",
	"RATINGS",
	"★★★★★ — changed something in me",
	"Manga & Anime",
	"- Tokyo Ghoul (manga)",
	"★★★★½ — great",
	"Books",
	"- Unfindable Book",
].join("\n");

const CATALOG = [
	hit("kitsu", "m-monster", "manga", "Monster"),
	hit("kitsu", "a-monster", "anime", "Monster"),
	hit("tvmaze", "1", "show", "The Mentalist", 2008),
	hit("kitsu", "a-boruto", "anime", "Boruto: Naruto Next Generations", null, ["Boruto"]),
	hit("kitsu", "m-boruto", "manga", "Boruto", null),
	hit("kitsu", "m-tg", "manga", "Tokyo Ghoul"),
	hit("kitsu", "a-tg", "anime", "Tokyo Ghoul"),
];

describe("import service", () => {
	test("matching runs in the background and sorts lines into auto-matched and review", async () => {
		const s = setup(CATALOG);
		const id = await s.run("compendium", { text: NOTE });
		const { session, items } = await s.view(id);
		expect(session).toMatchObject({ origin: "compendium", total: 6, matching: false, matchedSoFar: 6, committedAt: null });
		const state = (title: string, kind?: Kind) => items.find((i) => i.title === title && (!kind || i.kind === kind))!;
		expect(state("Monster").state).toBe("auto_matched"); // a manga and an anime called Monster: the line's own kind (manga) breaks the tie
		expect(state("Monster").candidates).toHaveLength(2);
		expect(state("The Mentalist")).toMatchObject({ state: "auto_matched", kind: "show", choice: { hit: { source: "tvmaze", sourceId: "1" } } });
		expect(state("Tokyo Ghoul")).toMatchObject({ state: "auto_matched", rating: 10 });
		expect(state("Boruto", "anime").state).toBe("needs_review"); // one line, two entries: always reviewed
		expect(state("Unfindable Book")).toMatchObject({ state: "needs_review", candidates: [] });
		expect(session.autoMatched).toBe(3);
	});

	test("commit writes entries with the right fields, keeps review items pending, then finishes", async () => {
		const s = setup(CATALOG);
		const id = await s.run("compendium", { text: NOTE });
		let r = await s.svc.commitImport({ sessionId: id });
		expect(r).toEqual({ ok: true, created: 3, updated: 0, skipped: 0, pending: 3 });
		expect(s.calls.upsert.sort()).toEqual(["kitsu:m-monster", "kitsu:m-tg", "tvmaze:1"]);
		expect(s.entryOf("Tokyo Ghoul")).toMatchObject({
			status: "completed",
			rating: 10,
			rating_provisional: 0,
			times_completed: 1,
			finished_on: null,
			started_on: null,
			origin: "compendium",
		});
		const mentalist = s.entryOf("The Mentalist")!;
		expect(mentalist).toMatchObject({ status: "in_progress", progress_text: "progress on Stremio", started_on: null, kind: "show" });
		expect(entries.listHistory(s.db, mentalist.id).map((e) => [e.type, e.origin])).toEqual([["created", "import"]]);
		expect((await s.view(id)).session.committedAt).toBeNull();

		// Resolve the rest: pick, add by hand, skip.
		const items = (await s.view(id)).items.filter((i) => i.state === "needs_review");
		const [anime, manga] = items.filter((i) => i.title === "Boruto");
		await s.svc.resolveImportItem({ itemId: anime!.id, choice: { skip: true } });
		await s.svc.resolveImportItem({ itemId: manga!.id, choice: { hit: { source: "kitsu", sourceId: "m-boruto", kind: "manga" } } });
		await s.svc.resolveImportItem({ itemId: items.find((i) => i.title === "Unfindable Book")!.id, choice: { manual: true } });
		r = await s.svc.commitImport({ sessionId: id });
		expect(r).toEqual({ ok: true, created: 2, updated: 0, skipped: 1, pending: 0 });
		expect(s.entryOf("Monster")).toMatchObject({ status: "backlog", progress_value: null, kind: "manga" });
		expect(s.entryOf("Boruto")).toMatchObject({ status: "dropped", progress_value: 61 });
		expect(s.entryOf("Unfindable Book")).toMatchObject({ status: "completed", rating: 9, source: "manual", kind: "book" });
		const done = await s.view(id);
		expect(done.session.committedAt).not.toBeNull();
		expect(await s.svc.resolveImportItem({ itemId: manga!.id, choice: { skip: true } })).toMatchObject({ ok: false });
		expect((await s.svc.listImportSessions({}))[0]!.id).toBe(id);
	});

	test("already in library: Update changes status, progress, rating and ♥, never note or why", async () => {
		const s = setup([hit("kitsu", "m-berserk", "manga", "Berserk")]);
		const workId = insertSourcedWork(s.db, { source: "kitsu", sourceId: "m-berserk", kind: "manga", title: "Berserk" });
		const entryId = transaction(s.db, () =>
			entries.insertEntry({ db: s.db, origin: "app" }, workId, { status: "completed", rating: 6, note: "mine", why: "Guts.", finishedOn: "2020-01-01" }),
		);
		const text = ["Author hiatus", "- Berserk — Ch. 371 (RIP Miura)", "RATINGS", "★★★★★ — x", "Manga & Anime", "- Berserk"].join("\n");
		const id = await s.run("compendium", { text });
		const item = (await s.view(id)).items[0]!;
		expect(item).toMatchObject({ state: "auto_matched", alreadyInLibrary: { workId } });
		expect(s.calls.search).toEqual([]); // a sourced library work matches without a search
		const r = await s.svc.commitImport({ sessionId: id });
		expect(r).toMatchObject({ ok: true, created: 0, updated: 1 });
		expect(entries.getEntryRow(s.db, entryId)).toMatchObject({
			status: "hiatus",
			progress_value: 371,
			rating: 10,
			note: "mine",
			why: "Guts.",
			finished_on: "2020-01-01",
		});
		expect(s.calls.upsert).toEqual([]);
	});

	test("a hand-made library work is searched anyway, and linked to the source on commit", async () => {
		const s = setup([hit("kitsu", "m-vagabond", "manga", "Vagabond")]);
		const workId = transaction(s.db, () => {
			const id = insertManualWork(s.db, { title: "Vagabond", kind: "manga" });
			entries.insertEntry({ db: s.db, origin: "app" }, id, { status: "backlog" });
			return id;
		});
		const id = await s.run("compendium", { text: "Author hiatus\n- Vagabond — Ch. 327" });
		expect((await s.view(id)).items[0]).toMatchObject({ state: "auto_matched", alreadyInLibrary: { workId } });
		expect(await s.svc.commitImport({ sessionId: id })).toMatchObject({ created: 0, updated: 1 });
		expect(s.calls.rematch).toEqual([`${workId}->kitsu:m-vagabond`]);
		expect(s.entryOf("Vagabond")).toMatchObject({ status: "hiatus", progress_value: 327, source: "kitsu" });
	});

	test("Backloggd paste through the service", async () => {
		const s = setup([hit("igdb", "119133", "game", "Elden Ring", 2022), hit("igdb", "1", "game", "Elden Ring Nightreign", 2025)]);
		const id = await s.run("backloggd", { text: "Played\nElden Ring — 5" });
		await s.svc.commitImport({ sessionId: id });
		expect(s.entryOf("Elden Ring")).toMatchObject({ status: "completed", rating: 10, rating_provisional: 0, origin: "backloggd", finished_on: null });
	});

	test("a line naming another work with the same title never updates the wrong one", async () => {
		const s = setup([hit("tmdb", "movie:438631", "movie", "Dune", 2021)]);
		const old = insertSourcedWork(s.db, { source: "tmdb", sourceId: "movie:841", kind: "movie", title: "Dune", year: 1984 });
		transaction(s.db, () => entries.insertEntry({ db: s.db }, old, { status: "completed", rating: 4 }));
		const id = await s.run("compendium", { text: 'RATINGS\n★★★★½ — x\nMovies\n- Dune <!-- c:{"src":"tmdb","id":"movie:438631"} -->' });
		expect((await s.view(id)).items[0]!.alreadyInLibrary).toBeNull();
		expect(await s.svc.commitImport({ sessionId: id })).toMatchObject({ created: 1, updated: 0 });
		expect((s.db.query("SELECT rating FROM entries ORDER BY rating").all() as { rating: number }[]).map((r) => r.rating)).toEqual([4, 9]);
	});

	test("bad input comes back as a readable error", async () => {
		const s = setup();
		expect(await s.svc.startImport({ origin: "compendium", text: "   " })).toMatchObject({ ok: false });
		expect(await s.svc.startImport({ origin: "compendium", text: "just some words" })).toEqual({ ok: false, error: "Nothing to import was found in that." });
		expect(await s.svc.startImport({ origin: "letterboxd", path: "/nope/missing.zip" })).toEqual({ ok: false, error: "That file couldn't be found." });
		expect(await s.svc.resolveImportItem({ itemId: "nope", choice: { skip: true } })).toMatchObject({ ok: false });
		expect(await s.svc.commitImport({ sessionId: "nope" })).toMatchObject({ ok: false });
	});
});

// --- export round trip -----------------------------------------------------------------------

describe("Review", () => {
	test("lists undecided lines from every import; a pick adds just that line, straight away", async () => {
		const s = setup(CATALOG);
		const id = await s.run("compendium", { text: NOTE });
		const second = await s.run("backloggd", { text: "Played\nSome Game Nobody Has — 4" });
		const { items } = await s.svc.listReview({});
		expect(items.map((i) => [i.title, i.origin])).toEqual([
			["Boruto", "compendium"],
			["Boruto", "compendium"],
			["Unfindable Book", "compendium"],
			["Some Game Nobody Has", "backloggd"],
		]);
		expect(items.every((i) => !i.searching)).toBe(true);
		expect(items[3]!.sessionId).toBe(second);

		const boruto = items.find((i) => i.title === "Boruto" && i.kind === "anime")!;
		const r = await s.svc.decideReviewItem({ itemId: boruto.id, choice: { hit: { source: "kitsu", sourceId: "a-boruto", kind: "anime" } } });
		expect(r.ok && r.workId).toBeTruthy();
		expect(s.entryOf("Boruto: Naruto Next Generations")).toMatchObject({ status: "dropped", kind: "anime" });
		// Only that line: the auto-matched ones still wait for the import's own Commit.
		expect(s.entryOf("Monster")).toBeNull();
		expect((await s.view(id)).items.find((i) => i.id === boruto.id)!.committed).toBe(true);

		const book = items.find((i) => i.title === "Unfindable Book")!;
		expect(await s.svc.decideReviewItem({ itemId: book.id, choice: { manual: true } })).toMatchObject({ ok: true });
		expect(s.entryOf("Unfindable Book")).toMatchObject({ source: "manual", rating: 9 });
		const game = items.find((i) => i.origin === "backloggd")!;
		expect(await s.svc.decideReviewItem({ itemId: game.id, choice: { skip: true } })).toEqual({ ok: true, workId: null });
		expect((await s.svc.listReview({})).items.map((i) => i.title)).toEqual(["Boruto"]);
		expect(await s.svc.decideReviewItem({ itemId: boruto.id, choice: { manual: true } })).toMatchObject({ ok: false });
	});

	test("re-match searches again and adds lines that now match clearly; your picks and one-line-two-entries stay", async () => {
		const catalog = [...CATALOG];
		const s = setup(catalog);
		await s.run("compendium", { text: NOTE });
		const before = await s.svc.listReview({});
		expect(before.items.map((i) => i.title)).toContain("Unfindable Book");
		catalog.push(hit("openlibrary", "ol-1", "book", "Unfindable Book")); // say, a key was added in Settings
		const r = await s.svc.rematchReview({});
		expect(r).toEqual({ ok: true, count: 3 });
		await s.svc.idle();
		expect(s.entryOf("Unfindable Book")).toMatchObject({ source: "openlibrary", source_id: "ol-1", rating: 9 });
		expect(s.entryOf("Monster")).toBeNull(); // not part of the re-match
		const after = await s.svc.listReview({});
		expect(after.items.map((i) => i.title)).toEqual(["Boruto", "Boruto"]);
		expect(after.items.every((i) => i.candidates.length > 0)).toBe(true);
		// Just one line, by id.
		expect(await s.svc.rematchReview({ itemIds: [after.items[0]!.id] })).toEqual({ ok: true, count: 1 });
		await s.svc.idle();
		expect((await s.svc.listReview({})).items).toHaveLength(2);
	});
});

describe("COMPENDIUM export round trip", () => {
	type Seed = { title: string; kind: Kind; source?: string; sourceId?: string; entry: entries.EntryInit };
	const SEEDS: Seed[] = [
		{ title: "Berserk", kind: "manga", source: "kitsu", sourceId: "m1", entry: { status: "hiatus", progress: { value: 371 }, rating: 10, provisional: false, note: "RIP Miura ❤️‍🩹", why: "Guts.", tierRank: 1 } },
		{ title: "Vinland Saga", kind: "manga", source: "kitsu", sourceId: "m2", entry: { status: "completed", rating: 10, provisional: false, loved: true, finishedOn: "2026-03-01", timesCompleted: 3, tierRank: 2.75 } },
		{ title: "Tokyo Ghoul", kind: "anime", source: "kitsu", sourceId: "a1", entry: { status: "completed", rating: 6, provisional: true } },
		{ title: "Solo Leveling", kind: "manhwa", source: "kitsu", sourceId: "m3", entry: { status: "caught_up", progress: { value: 200.5, unit: "chapter" }, rating: 7, provisional: true } },
		{ title: "The Beginning After the End", kind: "web_novel", source: "mangaupdates", sourceId: "w1", entry: { status: "in_progress", progress: { value: 8.5, unit: "volume" }, rating: 8, provisional: true, loved: true, why: "everything" } },
		{ title: "That Time I Got Reincarnated as a Slime", kind: "light_novel", source: "mangaupdates", sourceId: "l1", entry: { status: "in_progress", timesCompleted: 1, startedOn: "2026-10-01" } },
		{ title: "Game of Thrones", kind: "show", source: "tvmaze", sourceId: "82", entry: { status: "on_hold", progress: { season: 4, value: 1 }, note: "FUCK TV" } },
		{ title: "The Mentalist", kind: "show", source: "tvmaze", sourceId: "1", entry: { status: "in_progress", progress: { text: "progress on Stremio" } } },
		{ title: "Dune", kind: "movie", source: "tmdb", sourceId: "movie:841", entry: { status: "completed", rating: 4, provisional: false } },
		{ title: "Dune", kind: "movie", source: "tmdb", sourceId: "movie:438631", entry: { status: "completed", rating: 9, provisional: false, finishedOn: "2021-10-22" } },
		{ title: "Mission: Impossible — Dead Reckoning", kind: "movie", source: "tmdb", sourceId: "movie:575264", entry: { status: "backlog" } },
		{ title: "Fate/stay night (Unlimited Blade Works)", kind: "anime", source: "kitsu", sourceId: "a2", entry: { status: "dropped", progress: { value: 3 }, note: "manga" } },
		{ title: "Re:Zero - Starting Life in Another World", kind: "anime", source: "kitsu", sourceId: "a3", entry: { status: "revisit", progress: { text: "Ch. 5" }, owned: true } },
		{ title: "Sun Eater", kind: "book", source: "hardcover", sourceId: "b1", entry: { status: "backlog", note: "own book 1", owned: true } },
		{ title: "Iron Gold", kind: "book", source: "hardcover", sourceId: "b2", entry: { status: "in_progress", note: "my own copy", owned: false, progress: { value: 120, unit: "page" } } },
		// Dates known only by the month or the year travel as they are.
		{ title: "Saga", kind: "comic", source: "hardcover", sourceId: "c1", entry: { status: "completed", rating: null, timesCompleted: 2, why: "line one\nline two", startedOn: "2018-03", finishedOn: "2019" } },
		{ title: "Elden Ring", kind: "game", source: "igdb", sourceId: "119133", entry: { status: "completed", rating: 10, provisional: false, loved: true, finishedOn: "2022-04" } },
		{ title: "In Rainbows", kind: "album", source: "musicbrainz", sourceId: "rg1", entry: { status: "in_progress", progress: { value: 3, unit: "track" } } },
		{ title: "JJK fan zine (2011)", kind: "manga", entry: { status: "backlog", note: "2011" } },
		{ title: "My Notes", kind: "book", entry: { status: "dropped", rating: 3, provisional: false, timesCompleted: 0 } },
	];

	function seed(db: Db) {
		transaction(db, () => {
			for (const s of SEEDS) {
				const workId = s.source ? insertSourcedWork(db, { source: s.source, sourceId: s.sourceId!, kind: s.kind, title: s.title }) : insertManualWork(db, { title: s.title, kind: s.kind });
				entries.insertEntry({ db, origin: "import" }, workId, s.entry);
			}
		});
	}

	const rows = (db: Db) =>
		(
			db
				.query(
					`SELECT w.title, w.kind, w.source, w.source_id, e.status, e.progress_season, e.progress_value, e.progress_unit, e.progress_text,
					        e.rating, e.rating_provisional, e.loved, e.why, e.note, e.owned, e.started_on, e.finished_on, e.times_completed, e.tier_rank
					   FROM entries e JOIN works w ON w.id = e.work_id ORDER BY w.source, w.source_id, w.title`,
				)
				.all() as Record<string, unknown>[]
		).map((r) => ({ ...r, progress_unit: r.progress_value === null && r.progress_text === null ? r.progress_unit : (r.progress_unit ?? builtinRegistry.info(r.kind as Kind).unit) }));

	test("the file has the visible markers in the note's layout", () => {
		const db = openDatabase(":memory:");
		migrate(db);
		seed(db);
		const md = renderCompendium(db);
		for (const s of ["COMPENDIUM\n", "IN PROGRESS", "INCOMPLETE", "CAUGHT UP", "Author hiatus", "BACKLOG", "RATINGS", "★★★★★ — changed something in me", "Unrated"]) {
			expect(md).toContain(s);
		}
		expect(md).toContain("- Vinland Saga ×3 (manga) ♥ <!-- c:");
		expect(md).toContain("- Berserk (manga) — Ch. 371 (RIP Miura ❤️‍🩹) ★★★★★ <!--");
		expect(md).toContain("- The Beginning After the End WN — Vol. 8.5 ~★★★★ ♥");
		expect(md).toContain("  > what it changed: everything");
		expect(md).toContain("- That Time I Got Reincarnated as a Slime LN (rereading)");
		expect(md).toContain("- Tokyo Ghoul (anime) ~★★★ <!--");
		// RATINGS keeps every group under every tier, even empty ones.
		const tier1 = md.slice(md.indexOf("★ — disgrace to media"), md.indexOf("Unrated"));
		expect(tier1).toContain("Music");
	});

	test("export → parse → commit into an empty library gives back every entry field", async () => {
		const a = openDatabase(":memory:");
		migrate(a);
		seed(a);
		const md = renderCompendium(a);

		const { drafts } = compendiumDrafts(md, { aliases: getSetting(a, "aliases"), groupHeaders: getSetting(a, "medium_groups") });
		expect(drafts.filter((d) => d.skip)).toEqual([]);
		expect(drafts).toHaveLength(SEEDS.length);
		expect(drafts.flatMap((d) => d.warnings)).toEqual([]);

		// The fake matcher knows the seeded works, so the round trip never needs the network.
		const catalog = SEEDS.filter((s) => s.source).map((s) => hit(s.source as SourceId, s.sourceId!, s.kind as BuiltinKind, s.title));
		const b = setup(catalog);
		const id = await b.run("compendium", { text: md });
		expect(b.calls.search).toEqual([]); // every line named its work
		const r = await b.svc.commitImport({ sessionId: id });
		expect(r).toEqual({ ok: true, created: SEEDS.length, updated: 0, skipped: 0, pending: 0 });
		expect(rows(b.db)).toEqual(rows(a));
	});

	test("re-importing your own export into the same library changes nothing", async () => {
		const s = setup();
		seed(s.db);
		const before = rows(s.db);
		const id = await s.run("compendium", { text: renderCompendium(s.db) });
		const r = await s.svc.commitImport({ sessionId: id });
		expect(r).toEqual({ ok: true, created: 0, updated: SEEDS.length, skipped: 0, pending: 0 });
		expect(rows(s.db)).toEqual(before);
	});
});
