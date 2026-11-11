import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, transaction, type Db } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import {
	addToSeries,
	dismissSuggestion,
	getWorkRelations,
	linksOf,
	listSeries,
	moreFrom,
	removeFromSeries,
	seriesOf,
	suggestionKind,
	suggestionsFor,
	unlinkWorks,
} from "../src/core/relations";
import { memoryStore } from "../src/core/secrets";
import { createSourceService } from "../src/core/sources/service";
import { upsertWorkFromDetails } from "../src/core/sources/store";
import { hit, type SourceAdapter, type SourceDetails } from "../src/core/sources/types";
import { insertManualWork } from "../src/core/works";
import type { BuiltinKind, Kind, Status } from "../src/shared/rpc";

// The work page's related sections: series, "more from", links both ways, and suggestions with
// confirm and dismiss. Everything runs against a fresh in-memory database.

const tmpDirs: string[] = [];
afterAll(() => {
	for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function freshDb(): Db {
	const db = openDatabase(":memory:");
	migrate(db);
	return db;
}

/** A hand-made work, in the library with `status`, or just stored when status is null. */
function addWork(db: Db, title: string, kind: Kind, status: Status | null, extra: { creators?: string[]; year?: number; rating?: number } = {}) {
	return transaction(db, () => {
		const id = insertManualWork(db, {
			title,
			kind,
			creators: (extra.creators ?? []).map((name) => ({ name, role: "author" })),
			releaseDate: extra.year ? String(extra.year) : null,
		});
		if (status) entries.insertEntry({ db, origin: "app" }, id, { status, rating: extra.rating ?? null });
		return id;
	});
}

const series = (db: Db, id: string, name: string, source: string | null = null) =>
	db.query("INSERT INTO series (id, name, source, source_id) VALUES (?, ?, ?, ?)").run(id, name, source, source ? `${source}-${id}` : null);
const member = (db: Db, seriesId: string, workId: string, position: number | null) =>
	db.query("INSERT INTO series_members (series_id, work_id, position) VALUES (?, ?, ?)").run(seriesId, workId, position);
const link = (db: Db, from: string, to: string, relation: "adaptation_of" | "sequel_of") =>
	db.query("INSERT INTO work_links (from_work, to_work, relation) VALUES (?, ?, ?)").run(from, to, relation);
const suggest = (db: Db, workId: string, relation: string, source: string, sourceId: string, title: string | null = null) =>
	db.query("INSERT INTO link_suggestions (work_id, relation, target_source, target_source_id, target_title) VALUES (?, ?, ?, ?, ?)").run(
		workId,
		relation,
		source,
		sourceId,
		title,
	);

/** Source details for a fake Kitsu title, suggesting `related`. */
function details(sourceId: string, kind: BuiltinKind, title: string, related: SourceDetails["related"] = []): SourceDetails {
	return {
		...hit({ source: "kitsu", sourceId, kind, title, year: 2016, coverUrl: null, thumbUrl: null }),
		creators: [{ name: "Kentaro Miura", role: "author" }],
		synopsis: null,
		genres: [],
		tags: [],
		releaseDate: "2016",
		releaseStatus: "finished",
		totalUnits: null,
		unit: kind === "anime" ? "episode" : "chapter",
		seasonEpisodes: null,
		country: "JP",
		coverColor: null,
		sourceUrl: null,
		details: {},
		externalIds: [],
		related,
	};
}

/** The source service with one fake keyless Kitsu that answers details from `titles` and logs every call. */
function makeService(db: Db, titles: Record<string, SourceDetails>) {
	const log: string[] = [];
	const dataDir = mkdtempSync(join(tmpdir(), "compendium-rel-"));
	tmpDirs.push(dataDir);
	const fakeKitsu = (): SourceAdapter => ({
		id: "kitsu",
		name: "Kitsu",
		kinds: ["anime", "manga", "manhwa", "manhua", "light_novel"],
		keys: [],
		hosts: [],
		limits: { perSecond: 100, burst: 100 },
		async search() {
			return [];
		},
		async details(id, kind) {
			log.push(`details:${id}:${kind}`);
			const d = titles[id];
			if (!d) throw new Error("not found");
			return d;
		},
	});
	const service = createSourceService({ db, dataDir, secrets: memoryStore(), fetch: async () => new Response(null, { status: 404 }), factories: [fakeKitsu] });
	return { service, log };
}

// --- series ------------------------------------------------------------------------------

describe("series", () => {
	test("members come in reading order, unnumbered last, with your status where there's an entry", () => {
		const db = freshDb();
		const golden = addWork(db, "Golden Son", "book", "completed", { rating: 10 });
		const red = addWork(db, "Red Rising", "book", "completed", { rating: 9 });
		const morning = addWork(db, "Morning Star", "book", "in_progress");
		const novella = addWork(db, "A Novella", "book", null);
		const iron = addWork(db, "Iron Gold", "book", "backlog");
		series(db, "s1", "Red Rising");
		member(db, "s1", golden, 2);
		member(db, "s1", red, 1);
		member(db, "s1", iron, null);
		member(db, "s1", morning, 3);
		member(db, "s1", novella, 2.5);

		const [s] = seriesOf(db, red);
		expect(s!.name).toBe("Red Rising");
		expect(s!.mine).toBe(true);
		expect(s!.members.map((m) => [m.title, m.position])).toEqual([
			["Red Rising", 1],
			["Golden Son", 2],
			["A Novella", 2.5],
			["Morning Star", 3],
			["Iron Gold", null],
		]);
		expect(s!.members[0]).toMatchObject({ workId: red, status: "completed", rating: 9, provisional: false });
		// Stored but not in the library: no status.
		expect(s!.members[2]).toMatchObject({ workId: novella, status: null, rating: null });
	});

	test("a work in no series has none; a source's series isn't yours", () => {
		const db = freshDb();
		const a = addWork(db, "Alone", "book", "backlog");
		const b = addWork(db, "Cosmere 1", "book", "backlog");
		series(db, "s2", "Cosmere", "hardcover");
		member(db, "s2", b, 1);
		expect(seriesOf(db, a)).toEqual([]);
		expect(seriesOf(db, b)[0]!.mine).toBe(false);
	});

	test("adding by name makes your series once, reuses it after, and moving changes the position", () => {
		const db = freshDb();
		const one = addWork(db, "JJBA Part 1", "manga", "completed");
		const two = addWork(db, "JJBA Part 2", "manga", "in_progress");
		const first = addToSeries(db, { workId: one, series: { name: "JoJo" }, position: 1 });
		expect(first.ok).toBe(true);
		const again = addToSeries(db, { workId: two, series: { name: "  jojo " }, position: 2 });
		expect(again).toEqual(first);
		expect(listSeries(db)).toEqual([{ id: (first as { seriesId: string }).seriesId, name: "JoJo", mine: true, size: 2 }]);

		addToSeries(db, { workId: two, series: { name: "JoJo" }, position: 0.5 });
		expect(seriesOf(db, one)[0]!.members.map((m) => m.title)).toEqual(["JJBA Part 2", "JJBA Part 1"]);
	});

	test("adding by id, and the checks", () => {
		const db = freshDb();
		const w = addWork(db, "Mistborn", "book", "backlog");
		series(db, "s3", "Mistborn", "hardcover");
		expect(addToSeries(db, { workId: w, series: { id: "s3" }, position: null })).toEqual({ ok: true, seriesId: "s3" });
		expect(seriesOf(db, w)[0]!.members[0]!.position).toBeNull();
		expect(addToSeries(db, { workId: w, series: { id: "nope" }, position: 1 })).toEqual({ ok: false, error: "That series no longer exists." });
		expect(addToSeries(db, { workId: "gone", series: { name: "X" }, position: 1 })).toEqual({ ok: false, error: "That work no longer exists." });
		expect(addToSeries(db, { workId: w, series: { name: "   " }, position: 1 }).ok).toBe(false);
		expect(addToSeries(db, { workId: w, series: { name: "X" }, position: -1 }).ok).toBe(false);
	});

	test("removing the last work deletes a series you made, never a source's", () => {
		const db = freshDb();
		const a = addWork(db, "A", "book", "backlog");
		const b = addWork(db, "B", "book", "backlog");
		const made = addToSeries(db, { workId: a, series: { name: "Mine" }, position: 1 }) as { seriesId: string };
		addToSeries(db, { workId: b, series: { name: "Mine" }, position: 2 });
		series(db, "src", "Theirs", "hardcover");
		member(db, "src", a, 1);

		removeFromSeries(db, { workId: a, seriesId: made.seriesId });
		expect(listSeries(db).find((s) => s.id === made.seriesId)?.size).toBe(1);
		removeFromSeries(db, { workId: b, seriesId: made.seriesId });
		expect(listSeries(db).some((s) => s.id === made.seriesId)).toBe(false);
		removeFromSeries(db, { workId: a, seriesId: "src" });
		expect(listSeries(db)).toEqual([{ id: "src", name: "Theirs", mine: false, size: 0 }]);
	});
});

// --- more from ------------------------------------------------------------------------------

describe("more from", () => {
	test("library works sharing a creator, ignoring case, oldest first, never the work itself", () => {
		const db = freshDb();
		const berserk = addWork(db, "Berserk", "manga", "in_progress", { creators: ["Kentaro Miura"], year: 1989 });
		addWork(db, "Duranki", "manga", "backlog", { creators: ["kentaro miura"], year: 2023 });
		addWork(db, "Japan", "manga", "completed", { creators: ["Kentaro Miura", "Buronson"], year: 1992 });
		addWork(db, "Not in library", "manga", null, { creators: ["Kentaro Miura"] });
		addWork(db, "Someone else", "manga", "completed", { creators: ["Kouta Hirano"] });

		const groups = moreFrom(db, ["Kentaro Miura"], [berserk]);
		expect(groups.map((g) => g.creator)).toEqual(["Kentaro Miura"]);
		expect(groups[0]!.works.map((w) => w.title)).toEqual(["Japan", "Duranki"]);
		expect(groups[0]!.works[0]!.status).toBe("completed");
	});

	test("one group per creator with matches, at most two, and a work only once", () => {
		const db = freshDb();
		addWork(db, "Shared", "manga", "completed", { creators: ["A", "B"] });
		addWork(db, "Only B", "manga", "completed", { creators: ["B"] });
		addWork(db, "Only C", "manga", "completed", { creators: ["C"] });
		const groups = moreFrom(db, ["Nobody", "A", "a", "B", "C"]);
		expect(groups.map((g) => [g.creator, g.works.map((w) => w.title)])).toEqual([
			["A", ["Shared"]],
			["B", ["Only B"]],
		]);
	});

	test("on the work page it leaves out the series and the linked works already shown", () => {
		const db = freshDb();
		const one = addWork(db, "Book One", "book", "completed", { creators: ["Pierce Brown"] });
		const two = addWork(db, "Book Two", "book", "completed", { creators: ["Pierce Brown"] });
		const other = addWork(db, "Light Bringer", "book", "backlog", { creators: ["Pierce Brown"] });
		series(db, "s", "Red Rising");
		member(db, "s", one, 1);
		member(db, "s", two, 2);
		const r = getWorkRelations(db, one);
		expect(r.moreFrom).toEqual([{ creator: "Pierce Brown", works: [expect.objectContaining({ workId: other })] }]);
	});
});

// --- links ---------------------------------------------------------------------------------

describe("links", () => {
	test("both directions, each other work once per relation", () => {
		const db = freshDb();
		const manga = addWork(db, "Tokyo Ghoul", "manga", "completed", { year: 2011 });
		const anime = addWork(db, "Tokyo Ghoul", "anime", "completed", { year: 2014, rating: 6 });
		const re = addWork(db, "Tokyo Ghoul:re", "manga", null, { year: 2014 });
		link(db, anime, manga, "adaptation_of");
		link(db, manga, anime, "adaptation_of"); // the same pair the other way round
		link(db, re, manga, "sequel_of");

		const fromManga = linksOf(db, manga);
		expect(fromManga.map((l) => [l.relation, l.direction, l.work.workId])).toEqual([
			["adaptation_of", "in", anime],
			["sequel_of", "in", re],
		]);
		expect(fromManga[0]!.work).toMatchObject({ kind: "anime", status: "completed", rating: 6 });
		expect(fromManga[1]!.work.status).toBeNull();
		expect(linksOf(db, re).map((l) => [l.relation, l.direction, l.work.workId])).toEqual([["sequel_of", "out", manga]]);

		unlinkWorks(db, { workId: manga, otherWorkId: anime, relation: "adaptation_of" });
		expect(linksOf(db, manga).map((l) => l.work.workId)).toEqual([re]);
		expect(linksOf(db, anime)).toEqual([]);
	});
});

// --- suggestions ----------------------------------------------------------------------------

describe("suggestions", () => {
	test("open suggestions only: not dismissed, not the work itself, not already linked", () => {
		const db = freshDb();
		const w = transaction(db, () => upsertWorkFromDetails(db, details("manga:1", "manga", "Berserk")));
		const anime = transaction(db, () => upsertWorkFromDetails(db, details("anime:2", "anime", "Berserk (1997)")));
		const stored = transaction(db, () => upsertWorkFromDetails(db, details("anime:3", "anime", "Berserk (2016)")));
		suggest(db, w, "adaptation_of", "kitsu", "anime:2", "Berserk (1997)"); // linked below
		suggest(db, w, "adaptation_of", "kitsu", "anime:3", "Berserk (2016)"); // stored, not linked
		suggest(db, w, "sequel_of", "mangaupdates", "88", "Berserk Prequel"); // never fetched
		suggest(db, w, "adaptation_of", "kitsu", "manga:1", "Itself");
		suggest(db, w, "adaptation_of", "kitsu", "anime:9", "Dismissed");
		db.query("UPDATE link_suggestions SET state = 'dismissed' WHERE target_source_id = 'anime:9'").run();
		link(db, anime, w, "adaptation_of");

		const s = suggestionsFor(db, w);
		expect(s.map((x) => [x.relation, x.target.source, x.target.sourceId, x.title])).toEqual([
			["adaptation_of", "kitsu", "anime:3", "Berserk (2016)"],
			["sequel_of", "mangaupdates", "88", "Berserk Prequel"],
		]);
		expect(s[0]!.known).toMatchObject({ workId: stored, title: "Berserk (2016)", kind: "anime", status: null });
		expect(s[0]!.target.kind).toBe("anime");
		expect(s[1]!.known).toBeNull();
		expect(s[1]!.target.kind).toBe("manga");
	});

	test("a target stored under another id (work_ids) is recognised", () => {
		const db = freshDb();
		const w = addWork(db, "Solo Leveling", "manhwa", "completed");
		const novel = addWork(db, "Solo Leveling (novel)", "web_novel", "backlog");
		db.query("INSERT INTO work_ids (work_id, source, source_id) VALUES (?, 'mangaupdates', '151')").run(novel);
		suggest(db, w, "adaptation_of", "mangaupdates", "151", "Solo Leveling");
		expect(suggestionsFor(db, w)[0]!.known).toMatchObject({ workId: novel, status: "backlog" });
	});

	test("the kind guess: Kitsu ids carry their type, other sources use their first kind", () => {
		expect(suggestionKind("kitsu", "anime:12")).toBe("anime");
		expect(suggestionKind("kitsu", "manga:7")).toBe("manga");
		expect(suggestionKind("mangaupdates", "42")).toBe("manga");
		expect(suggestionKind("hardcover", "9")).toBe("web_novel");
		expect(suggestionKind("igdb", "9")).toBe("game");
	});

	test("a dismissed suggestion never comes back, even when the source suggests it again", () => {
		const db = freshDb();
		const related: SourceDetails["related"] = [{ relation: "sequel_of", source: "kitsu", sourceId: "manga:5", kind: "manga", title: "Part 1" }];
		const w = transaction(db, () => upsertWorkFromDetails(db, details("manga:6", "manga", "Part 2", related)));
		expect(suggestionsFor(db, w)).toHaveLength(1);
		const key = { workId: w, relation: "sequel_of" as const, source: "kitsu", sourceId: "manga:5" };
		expect(dismissSuggestion(db, key)).toEqual({ ok: true });
		expect(suggestionsFor(db, w)).toEqual([]);
		// A metadata refresh re-reads the source's relations.
		transaction(db, () => upsertWorkFromDetails(db, details("manga:6", "manga", "Part 2", related)));
		expect(suggestionsFor(db, w)).toEqual([]);
		expect(db.query("SELECT state FROM link_suggestions WHERE work_id = ?").all(w)).toEqual([{ state: "dismissed" }]);
		expect(dismissSuggestion(db, { ...key, sourceId: "manga:404" })).toEqual({ ok: false, error: "That suggestion is gone." });
	});

	test("confirm fetches and stores the target (not in the library), links it, and the suggestion stays gone", async () => {
		const db = freshDb();
		const related: SourceDetails["related"] = [{ relation: "adaptation_of", source: "kitsu", sourceId: "manga:1", kind: "manga", title: "Berserk" }];
		const anime = transaction(db, () => upsertWorkFromDetails(db, details("anime:2", "anime", "Berserk (1997)", related)));
		entries.insertEntry({ db, origin: "app" }, anime, { status: "completed" });
		const back: SourceDetails["related"] = [{ relation: "adaptation_of", source: "kitsu", sourceId: "anime:2", kind: "anime", title: "Berserk (1997)" }];
		const { service, log } = makeService(db, { "manga:1": details("manga:1", "manga", "Berserk", back) });

		const r = await service.confirmLinkSuggestion({ workId: anime, relation: "adaptation_of", source: "kitsu", sourceId: "manga:1" });
		expect(r.ok).toBe(true);
		const manga = (r as { workId: string }).workId;
		expect(log).toEqual(["details:manga:1:manga"]);
		expect(db.query("SELECT title, kind, source, source_id FROM works WHERE id = ?").get(manga)).toEqual({
			title: "Berserk",
			kind: "manga",
			source: "kitsu",
			source_id: "manga:1",
		});
		expect(entries.getEntryForWork(db, manga)).toBeNull();
		expect(linksOf(db, anime).map((l) => [l.relation, l.direction, l.work.workId])).toEqual([["adaptation_of", "out", manga]]);

		// Gone from both pages: the anime's suggestion, and the manga's own suggestion back to the anime.
		expect(suggestionsFor(db, anime)).toEqual([]);
		expect(suggestionsFor(db, manga)).toEqual([]);
		expect(linksOf(db, manga).map((l) => [l.direction, l.work.workId])).toEqual([["in", anime]]);
		// A refresh of the anime suggests it again; it's still linked, so still not shown.
		transaction(db, () => upsertWorkFromDetails(db, details("anime:2", "anime", "Berserk (1997)", related)));
		expect(suggestionsFor(db, anime)).toEqual([]);
	});

	test("confirming a target that's already stored doesn't fetch; a source answering with another id still resolves", async () => {
		const db = freshDb();
		const w = addWork(db, "Vagabond", "manga", "hiatus");
		const stored = transaction(db, () => upsertWorkFromDetails(db, details("anime:10", "anime", "Vagabond (anime)")));
		suggest(db, w, "adaptation_of", "kitsu", "anime:10", "Vagabond (anime)");
		suggest(db, w, "sequel_of", "kitsu", "manga:old", "Renamed");
		// The source now files "manga:old" under a new id.
		const { service, log } = makeService(db, { "manga:old": { ...details("manga:old", "manga", "Renamed"), sourceId: "manga:new" } });

		const a = await service.confirmLinkSuggestion({ workId: w, relation: "adaptation_of", source: "kitsu", sourceId: "anime:10" });
		expect(a).toEqual({ ok: true, workId: stored });
		expect(log).toEqual([]);

		const b = await service.confirmLinkSuggestion({ workId: w, relation: "sequel_of", source: "kitsu", sourceId: "manga:old" });
		expect(b.ok).toBe(true);
		expect(db.query("SELECT source_id FROM works WHERE id = ?").get((b as { workId: string }).workId)).toEqual({ source_id: "manga:new" });
		expect(suggestionsFor(db, w)).toEqual([]);
		expect(linksOf(db, w)).toHaveLength(2);
	});

	test("confirm refuses what it can't do, and source errors come back as sentences", async () => {
		const db = freshDb();
		const w = addWork(db, "W", "manga", "backlog");
		suggest(db, w, "sequel_of", "kitsu", "manga:404", "Missing");
		suggest(db, w, "sequel_of", "nowhere", "1", "Unknown source");
		const { service } = makeService(db, {});
		const key = { workId: w, relation: "sequel_of" as const, source: "kitsu", sourceId: "manga:404" };
		expect(await service.confirmLinkSuggestion({ ...key, sourceId: "manga:none" })).toEqual({ ok: false, error: "That suggestion is gone." });
		expect(await service.confirmLinkSuggestion({ ...key, workId: "gone" })).toEqual({ ok: false, error: "That work no longer exists." });
		expect(await service.confirmLinkSuggestion({ ...key, source: "nowhere", sourceId: "1" })).toEqual({ ok: false, error: "Unknown source." });
		const failed = await service.confirmLinkSuggestion(key);
		expect(failed.ok).toBe(false);
		expect(linksOf(db, w)).toEqual([]);
		expect(suggestionsFor(db, w)).toHaveLength(2);
	});
});

// --- adding a stored work ------------------------------------------------------------------------

describe("addWorkToLibrary", () => {
	test("adds an entry for a stored work, or changes the status of the one there", async () => {
		const db = freshDb();
		const w = addWork(db, "Linked Work", "anime", null);
		const { service } = makeService(db, {});
		const r = await service.addWorkToLibrary({ workId: w, status: "backlog" });
		expect(r.ok).toBe(true);
		expect(entries.getEntryForWork(db, w)!.status).toBe("backlog");
		const again = await service.addWorkToLibrary({ workId: w, status: "in_progress" });
		expect(again).toEqual(r);
		expect(entries.getEntryForWork(db, w)!.status).toBe("in_progress");
		expect(await service.addWorkToLibrary({ workId: "gone", status: "backlog" })).toEqual({ ok: false, error: "That work no longer exists." });
	});
});

// --- the whole bundle ---------------------------------------------------------------------------

describe("getWorkRelations", () => {
	test("an unknown work, or one with nothing around it, gets empty lists", () => {
		const db = freshDb();
		const w = addWork(db, "Alone", "game", "backlog", { creators: ["Nobody Else"] });
		const empty = { series: [], moreFrom: [], links: [], suggestions: [] };
		expect(getWorkRelations(db, "nope")).toEqual(empty);
		expect(getWorkRelations(db, w)).toEqual(empty);
	});
});
