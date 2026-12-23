import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClip, deleteClip, updateClip } from "../src/core/clips";
import { createCommands } from "../src/core/command";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { memoryStore } from "../src/core/secrets";
import { createSourceService } from "../src/core/sources/service";
import { hit, type SourceAdapter, type SourceDetails } from "../src/core/sources/types";
import { insertManualWork } from "../src/core/works";
import { completeAction, noteMention, parseArgs, pasteIsNote, readCommand, readNote, readPick, titleScore } from "../src/shared/command";
import type { CommandNote, CommandPick, CommandRequest, Kind, Status, WorkInput } from "../src/shared/rpc";

// The ⌘K bar's commands: the grammar (src/shared/command.ts), and resolving, previewing, running
// and undoing them against an in-memory library (src/core/command.ts).

const TODAY = "2026-11-11";

// --- the grammar ---------------------------------------------------------------------------------

describe("reading a command", () => {
	test("Pick requests specify the length and pool without taking over ordinary titles", () => {
		expect(readPick("pick something short from saved")).toEqual({ length: "short", pool: "saved" });
		expect(readPick("Pick from my queue")).toEqual({ length: null, pool: "queue" });
		expect(readPick("Pick Me Up")).toBeNull();
	});
	test("an action word and a space make a command; the words after it keep their places", () => {
		const c = readCommand("read tbate 250")!;
		expect(c.action).toBe("log");
		expect(c.words.map((w) => [w.text, w.at])).toEqual([
			["tbate", 5],
			["250", 11],
		]);
		expect(readCommand("Watched severance +3")!.action).toBe("log");
		expect(readCommand("done dune")!.action).toBe("finish");
		expect(readCommand("pause frieren")!.action).toBe("hold");
		expect(readCommand("backlog x")!.action).toBe("add");
		expect(readCommand("delete dune")!.action).toBe("delete");
		expect(readCommand("Remove dune")).toMatchObject({ action: "delete", word: "Remove" });
	});

	test("a search that merely starts like one stays a search", () => {
		expect(readCommand("read")).toBeNull();
		expect(readCommand("Reader")).toBeNull();
		expect(readCommand("dune")).toBeNull();
	});

	test("a kind prefix works before or after the action word", () => {
		const prefixes = { mg: "manga", m: "movie" } as Record<string, Kind>;
		expect(readCommand("mg: read berserk 10", prefixes)).toMatchObject({ action: "log", kind: "manga" });
		const c = readCommand("add m: dune", prefixes)!;
		expect(c.kind).toBe("movie");
		expect(c.words.map((w) => w.text)).toEqual(["dune"]);
		expect(readCommand("read re:zero 3", prefixes)!.words[0]!.text).toBe("re:zero");
	});

	test("Tab completes a partial action word, common verbs first", () => {
		expect(completeAction("fi")).toEqual({ accept: "finish ", hint: "nish" });
		expect(completeAction("re")?.accept).toBe("read ");
		expect(completeAction("wa")?.accept).toBe("watched ");
		expect(completeAction("read")).toEqual({ accept: "read ", hint: "" });
		expect(completeAction("r")).toBeNull();
		expect(completeAction("dune")).toBeNull();
		expect(completeAction("read tb")).toBeNull();
	});
});

describe("arguments", () => {
	test("positions: a number, +N, s2e4, a unit and a number", () => {
		expect(parseArgs("log", ["250"], TODAY)).toEqual({ position: { type: "at", value: 250, season: null, unit: null } });
		expect(parseArgs("log", ["+3"], TODAY)?.position).toEqual({ type: "more", count: 3 });
		expect(parseArgs("log", ["s2e4"], TODAY)?.position).toEqual({ type: "at", value: 4, season: 2, unit: "episode" });
		expect(parseArgs("log", ["s2", "e4"], TODAY)?.position).toMatchObject({ season: 2, value: 4 });
		expect(parseArgs("log", ["ch", "250"], TODAY)?.position).toMatchObject({ value: 250, unit: "chapter" });
		expect(parseArgs("log", ["v10"], TODAY)?.position).toMatchObject({ value: 10, unit: "volume" });
		expect(parseArgs("log", ["ep", "3"], TODAY)?.position).toMatchObject({ value: 3, unit: "episode" });
		expect(parseArgs("log", ["102.5"], TODAY)?.position).toMatchObject({ value: 102.5 });
		expect(parseArgs("log", [], TODAY)).toEqual({});
		expect(parseArgs("log", ["robot"], TODAY)).toBeNull();
		expect(parseArgs("log", ["2", "50"], TODAY)).toBeNull();
		expect(parseArgs("log", ["0"], TODAY)?.problem).toBe("Positions start at 1.");
	});

	test("finish: a rating and a date, both optional, in either order", () => {
		expect(parseArgs("finish", ["4.5"], TODAY)).toEqual({ rating: 9 });
		expect(parseArgs("finish", ["4,5"], TODAY)).toEqual({ rating: 9 });
		expect(parseArgs("finish", ["2019"], TODAY)).toEqual({ date: "2019" });
		expect(parseArgs("finish", ["4.5", "mar", "2019"], TODAY)).toEqual({ rating: 9, date: "2019-03", problem: undefined });
		expect(parseArgs("finish", ["2019", "4"], TODAY)).toMatchObject({ rating: 8, date: "2019" });
		expect(parseArgs("finish", ["mar", "4", "2019"], TODAY)).toEqual({ date: "2019-03-04" });
		expect(parseArgs("finish", ["12", "mar", "2019"], TODAY)).toEqual({ date: "2019-03-12" });
		expect(parseArgs("finish", ["4", "mar", "2019"], TODAY)).toMatchObject({ rating: 8, date: "2019-03" });
		expect(parseArgs("finish", ["yesterday"], TODAY)).toEqual({ date: "2026-11-10" });
		expect(parseArgs("finish", ["today"], TODAY)).toEqual({ date: TODAY });
		expect(parseArgs("finish", ["2019-03-04"], TODAY)).toEqual({ date: "2019-03-04" });
		expect(parseArgs("finish", [], TODAY)).toEqual({});
		expect(parseArgs("finish", ["messiah"], TODAY)).toBeNull();
	});

	test("ratings and dates that look right but can't be used say why", () => {
		expect(parseArgs("finish", ["6"], TODAY)?.problem).toBe("Ratings go from 1 to 5 stars.");
		expect(parseArgs("finish", ["0.5"], TODAY)?.problem).toBe("Ratings go from 1 to 5 stars.");
		expect(parseArgs("finish", ["4.3"], TODAY)?.problem).toBe("Ratings go in half stars, like 4.5.");
		expect(parseArgs("finish", ["2030"], TODAY)?.problem).toBe("That's in the future.");
		expect(parseArgs("finish", ["dec", "2026"], TODAY)?.problem).toBe("That's in the future.");
		expect(parseArgs("rate", [], TODAY)?.problem).toMatch(/Add a rating/);
		expect(parseArgs("rate", ["2019"], TODAY)?.problem).toBe("Ratings go from 1 to 5 stars.");
	});

	test("start takes a date; the status actions take nothing", () => {
		expect(parseArgs("start", ["yesterday"], TODAY)).toEqual({ date: "2026-11-10" });
		expect(parseArgs("start", ["2"], TODAY)).toBeNull();
		expect(parseArgs("add", [], TODAY)).toEqual({});
		expect(parseArgs("add", ["2"], TODAY)).toBeNull();
		expect(parseArgs("rate", ["4"], TODAY)).toEqual({ rating: 8 });
		expect(parseArgs("rate", ["4", "5"], TODAY)).toBeNull();
	});
});

describe("matching titles", () => {
	test("whole, start, words in order, initials, a typo", () => {
		expect(titleScore("dune", "Dune")).toBe(100);
		expect(titleScore("blade runner", "Blade Runner 2049")).toBe(90);
		expect(titleScore("beginning end", "The Beginning After the End")).toBe(80);
		expect(titleScore("tbate", "The Beginning After the End")).toBe(70);
		expect(titleScore("tba", "The Beginning After the End")).toBe(65);
		expect(titleScore("severence", "Severance")).toBe(60);
		expect(titleScore("frieren journeys", "Frieren: Beyond Journey’s End")).toBe(80);
		expect(titleScore("pokemon", "Pokémon")).toBe(100);
	});

	test("numbers match whole, and each typed word needs its own title word", () => {
		expect(titleScore("blade runner 2", "Blade Runner 2049")).toBe(0);
		expect(titleScore("persona 5 5", "Persona 5")).toBe(0);
		expect(titleScore("86 3", "86")).toBe(0);
		expect(titleScore("dune 2030", "Dune")).toBe(0);
	});
});

// --- the library -----------------------------------------------------------------------------------

const dirs: string[] = [];
afterAll(() => {
	for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** Source details for a fake Open Library book. */
function bookDetails(sourceId: string, title: string): SourceDetails {
	return {
		...hit({ source: "openlibrary", sourceId, kind: "book", title, year: 1985, coverUrl: null, thumbUrl: null }),
		synopsis: null,
		genres: [],
		tags: [],
		releaseDate: "1985",
		releaseStatus: "finished",
		totalUnits: null,
		unit: "none",
		seasonEpisodes: null,
		country: null,
		coverColor: null,
		sourceUrl: null,
		details: {},
		externalIds: [],
		related: [],
	};
}

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	// 11 Nov 2026, 9:00 local; each step below moves it on a minute, so updated_at always changes.
	let t = new Date(2026, 10, 11, 9, 0).getTime();
	const clock = Object.assign(() => new Date(t), { advance: (ms = 60_000) => (t += ms) });
	const ctx = { db, clock, origin: "app" as const };
	const dataDir = mkdtempSync(join(tmpdir(), "compendium-cmd-"));
	dirs.push(dataDir);
	const fakeBooks = (): SourceAdapter => ({
		id: "openlibrary",
		name: "Open Library",
		kinds: ["book"],
		keys: [],
		hosts: [],
		limits: { perSecond: 100, burst: 100 },
		async search() {
			return [];
		},
		async details(id) {
			return bookDetails(id, "Blood Meridian");
		},
	});
	const service = createSourceService({ db, dataDir, secrets: memoryStore(), clock, fetch: async () => new Response(null, { status: 404 }), factories: [fakeBooks] });
	const commands = createCommands({ db, clock, dataDir, addFromHit: (p) => service.addFromHit(p) });

	const add = (title: string, kind: Kind, status: Status, extra: Partial<entries.EntryInit> = {}, work: Partial<WorkInput> = {}) =>
		transaction(db, () => {
			const workId = insertManualWork(db, { title, kind, ...work }, clock);
			return entries.insertEntry(ctx, workId, { status, ...extra });
		});
	const row = (id: string) => entries.getEntryRow(db, id)!;
	const eventIds = (id: string) => entries.listHistory(db, id).map((e) => e.id);
	const plan = (text: string, pick: CommandPick | null = null) => commands.plan({ text, kinds: null, pick });
	/** Plans, runs what the preview showed, and moves the clock on. */
	const run = async (text: string, pick: CommandPick | null = null) => {
		clock.advance();
		const p = plan(text, pick);
		const r = await commands.run({ text, kinds: null, pick, expect: p.preview ?? "" });
		clock.advance();
		return r;
	};
	return { db, clock, dataDir, commands, add, row, eventIds, plan, run };
}

/** The library the awkward cases need. */
function library() {
	const s = setup();
	const ids = {
		eightySix: s.add("86", "anime", "in_progress", { progress: { value: 1 } }, { totalUnits: 23 }),
		br2049: s.add("Blade Runner 2049", "movie", "backlog"),
		br: s.add("Blade Runner", "movie", "completed", { rating: 8 }),
		w1917: s.add("1917", "movie", "backlog"),
		onePiece: s.add("One Piece", "manga", "in_progress", { progress: { value: 1099 } }),
		persona: s.add("Persona 5", "game", "completed"),
		persona4: s.add("Persona 4", "game", "backlog"),
		tbate: s.add("The Beginning After the End", "manhwa", "in_progress", { progress: { value: 249 } }),
		severance: s.add("Severance", "show", "in_progress", { progress: { season: 2, value: 3 } }, { seasonEpisodes: [9, 10] }),
		dune: s.add("Dune", "book", "in_progress"),
		robot: s.add("Mr. Robot", "show", "backlog"),
		frieren: s.add("Frieren: Beyond Journey’s End", "anime", "in_progress", { progress: { value: 12 } }, { altTitles: ["Sousou no Frieren"] }),
		berserk: s.add("Berserk", "manga", "in_progress", { progress: { value: 300 } }, { totalUnits: 374 }),
	};
	return { ...s, ids };
}

describe("resolving the awkward cases", () => {
	test("watched 86 3: the title is a number, the 3 is the episode", () => {
		const { plan, ids } = library();
		const p = plan("watched 86 3");
		expect(p.target).toMatchObject({ entryId: ids.eightySix });
		expect(p.preview).toBe("86 · Ep. 1 → Ep. 3");
	});

	test("finish blade runner 2049 4.5: the longest title wins, then the rating", () => {
		const { plan, ids } = library();
		const p = plan("finish blade runner 2049 4.5");
		expect(p.target).toMatchObject({ entryId: ids.br2049 });
		expect(p.preview).toBe("Blade Runner 2049 · Backlog → Completed · ★★★★½ · finished today");
		expect(p.candidates.map((c) => c.title)).toEqual(["Blade Runner 2049"]);
	});

	test("finish 1917 2019: a year in the title, a year as the date", () => {
		const { plan, ids } = library();
		const p = plan("finish 1917 2019");
		expect(p.target).toMatchObject({ entryId: ids.w1917 });
		expect(p.preview).toBe("1917 · Backlog → Completed · finished 2019");
	});

	test("read one piece 1100: a four-digit chapter", () => {
		const { plan } = library();
		expect(plan("read one piece 1100").preview).toBe("One Piece · Ch. 1099 → Ch. 1100");
	});

	test("rate persona 5 5: Persona 5, five stars", () => {
		const { plan, ids } = library();
		const p = plan("rate persona 5 5");
		expect(p.target).toMatchObject({ entryId: ids.persona });
		expect(p.preview).toBe("Persona 5 · ★★★★★");
		// Without the rating, the longest title still wins and the line asks for one.
		expect(plan("rate persona 5").problem).toMatch(/Add a rating/);
		expect(plan("rate persona 5").target).toMatchObject({ entryId: ids.persona });
	});

	test("abbreviations, initials, alt titles and typos find the title", () => {
		const { plan, ids } = library();
		expect(plan("read tbate 250").preview).toBe("The Beginning After the End · Ch. 249 → Ch. 250");
		expect(plan("read TBATE 250").target).toMatchObject({ entryId: ids.tbate });
		expect(plan("watched sousou 13").target).toMatchObject({ entryId: ids.frieren });
		expect(plan("watched severence 5").target).toMatchObject({ entryId: ids.severance });
	});

	test("in-progress and recently touched works rank first among equal matches", () => {
		const s = setup();
		const old = s.add("Persona 3", "game", "completed");
		const playing = s.add("Persona 4", "game", "in_progress");
		s.clock.advance(40 * 86_400_000);
		const recent = s.add("Persona 5", "game", "completed");
		// All three start with "persona": the one you're playing, then the one touched lately.
		expect(s.plan("open persona").candidates.map((c) => c.entryId)).toEqual([playing, recent, old]);
		// A whole title still beats a boosted start of one.
		const { plan, ids } = library();
		expect(plan("open blade runner").candidates[0]!.entryId).toBe(ids.br);
	});

	test("a picked row is used instead of the best match", () => {
		const { plan, ids } = library();
		const p = plan("open persona", { entryId: ids.persona });
		expect(p.target).toMatchObject({ entryId: ids.persona });
		expect(p.preview).toBe("Open Persona 5");
	});
});

describe("one title, two works", () => {
	/** The owner's case: the manga caught up at Ch. 249, and the web novel in progress at Vol. 9 of 12, touched since. */
	function twoTbates() {
		const s = setup();
		const manga = s.add("The Beginning After the End", "manga", "caught_up", { progress: { value: 249 } });
		s.clock.advance(86_400_000);
		const novel = s.add("The Beginning After the End", "web_novel", "in_progress", { progress: { value: 9, unit: "volume" } }, { unit: "volume", totalUnits: 12 });
		return { ...s, manga, novel };
	}

	test("read tbate 250: the one 250 is the next chapter of, named with its kind", () => {
		const { plan, manga, novel } = twoTbates();
		const p = plan("read tbate 250");
		expect(p.target).toMatchObject({ entryId: manga });
		expect(p.preview).toBe("The Beginning After the End (Manga) · Ch. 249 → Ch. 250");
		// The other stays in the rows for ↑ ↓.
		expect(p.candidates.map((c) => c.entryId)).toEqual([manga, novel]);
	});

	test("read tbate vol 10: the one counted in volumes", () => {
		const { plan, novel } = twoTbates();
		const p = plan("read tbate vol 10");
		expect(p.target).toMatchObject({ entryId: novel });
		expect(p.preview).toBe("The Beginning After the End (Web Novel) · Vol. 9 → Vol. 10");
	});

	test("read tbate, finish tbate: both can run, so the usual order (both active; the novel was touched last)", () => {
		const { plan, novel, manga } = twoTbates();
		expect(plan("read tbate").target).toMatchObject({ entryId: novel });
		expect(plan("read tbate").preview).toBe("The Beginning After the End (Web Novel) · Vol. 9 → Vol. 10");
		expect(plan("finish tbate").target).toMatchObject({ entryId: novel });
		expect(plan("finish tbate").preview).toBe("The Beginning After the End (Web Novel) · In Progress → Completed · finished today");
		// Only one of them can be marked Caught Up: that one.
		expect(plan("caught tbate").target).toMatchObject({ entryId: novel });
		expect(plan("hold tbate").candidates.map((c) => c.entryId)).toEqual([novel, manga]);
	});

	test("when neither can run, the usual order stays and the line says why", () => {
		const { plan, novel } = twoTbates();
		const p = plan("unlove tbate");
		expect(p.target).toMatchObject({ entryId: novel });
		expect(p.problem).toBe("The Beginning After the End (Web Novel) has no ♥ to take away.");
		expect(p.preview).toBeNull();
	});

	test("a row picked with ↑ ↓ wins over everything", () => {
		const { plan, novel } = twoTbates();
		const p = plan("read tbate 250", { entryId: novel });
		expect(p.target).toMatchObject({ entryId: novel });
		expect(p.problem).toBe("The Beginning After the End (Web Novel) has 12 volumes.");
	});

	test("it never overtakes a better title match", () => {
		const s = setup();
		const one = s.add("One", "book", "in_progress");
		s.add("One Piece", "manga", "in_progress", { progress: { value: 4 } });
		// "One" is the whole title; One Piece only starts with it, though 5 would be its next chapter.
		const p = s.plan("read one 5");
		expect(p.target).toMatchObject({ entryId: one });
		expect(p.problem).toMatch(/^One doesn't count progress/);
	});

	test("the run's message and undo name the kind too", async () => {
		const { run, row, manga } = twoTbates();
		const r = await run("read tbate 250");
		expect(r.ok && r.message).toBe("The Beginning After the End (Manga) · Ch. 249 → Ch. 250");
		expect(row(manga).progress_value).toBe(250);
	});
});

describe("previews", () => {
	test("progress: +N, the next unit, seasons, units and half steps", () => {
		const { plan } = library();
		expect(plan("watched severance +3").preview).toBe("Severance · S2 E3 → S2 E6");
		expect(plan("watched severance").preview).toBe("Severance · S2 E3 → S2 E4");
		expect(plan("watched severance s2e4").preview).toBe("Severance · S2 E3 → S2 E4");
		expect(plan("watched severance 8").preview).toBe("Severance · S2 E3 → S2 E8");
		expect(plan("read berserk ch 301").preview).toBe("Berserk · Ch. 300 → Ch. 301");
		expect(plan("read berserk 300.5").preview).toBe("Berserk · Ch. 300 → Ch. 300.5");
		expect(plan("read berserk vol 10").preview).toBe("Berserk · Ch. 300 → Vol. 10");
	});

	test("what can't run says why, in plain words", () => {
		const { plan } = library();
		expect(plan("watched severance s2e11").problem).toBe("Season 2 of Severance has 10 episodes.");
		expect(plan("watched severance s3e1").problem).toBe("Severance has 2 seasons.");
		expect(plan("read berserk 400").problem).toBe("Berserk has 374 chapters.");
		expect(plan("watched severance 4.5").problem).toBe("Half steps only work for chapters and volumes.");
		expect(plan("finish dune 2030").problem).toBe("That's in the future.");
		expect(plan("rate dune 6").problem).toBe("Ratings go from 1 to 5 stars.");
		expect(plan("hold mr robot").preview).toBe("Mr. Robot · Backlog → On Hold");
		expect(plan("add mr robot").problem).toBe("Mr. Robot is already Backlog.");
		expect(plan("unlove dune").problem).toBe("Dune has no ♥ to take away.");
		expect(plan("rate zzzz 4").problem).toBe("Nothing in your library matches “zzzz”.");
		for (const t of ["finish dune 2030", "rate dune 6", "unlove dune"]) expect(plan(t).preview).toBeNull();
	});

	test("finishing: status, rating, dates; a work with nothing to count finishes on a plain log", () => {
		const { plan } = library();
		expect(plan("finish dune 4.5 mar 2019").preview).toBe("Dune · In Progress → Completed · ★★★★½ · finished Mar 2019");
		expect(plan("finish dune yesterday").preview).toBe("Dune · In Progress → Completed · finished yesterday");
		expect(plan("read dune").preview).toBe("Dune · In Progress → Completed · finished today");
		expect(plan("finish blade runner").problem).toBe("Blade Runner is already Completed.");
		expect(plan("finish blade runner 4.5").preview).toBe("Blade Runner · ★★★★ → ★★★★½");
	});

	test("rating something unfinished is provisional; starting, loving, opening", () => {
		const { plan } = library();
		expect(plan("rate dune 4").preview).toBe("Dune · ~★★★★");
		expect(plan("start mr robot").preview).toBe("Mr. Robot · Backlog → In Progress · started today");
		expect(plan("start mr robot 2019").preview).toBe("Mr. Robot · Backlog → In Progress · started 2019");
		expect(plan("start blade runner").preview).toBe("Blade Runner · Completed → In Progress · Rewatch · started today");
		expect(plan("love dune").preview).toBe("Dune · ♥ Loved");
		expect(plan("open dune").preview).toBe("Open Dune");
	});

	test("arguments still being typed keep the title instead of searching the sources", () => {
		const { plan, ids } = library();
		const p = plan("finish dune 4.");
		expect(p.target).toMatchObject({ entryId: ids.dune });
		expect(p.search).toBeNull();
		expect(p.problem).toBe("“4.” isn't a rating like 4.5 or a date like 2019 yet.");
		expect(plan("watched severance s2").target).toMatchObject({ entryId: ids.severance });
		expect(plan("read tbate ch").problem).toBe("“ch” isn't a position like 250, +3 or s2e4 yet.");
		// Words that can't become arguments are a title: add searches for Dune Messiah, log for Berserk Deluxe.
		expect(plan("add dune messiah").search).toEqual({ query: "dune messiah", kinds: null });
		// Logging is about what you have: it never looks on the sources, whatever is typed.
		expect(plan("read berserk deluxe").search).toBeNull();
		expect(plan("hold blood meridian").search).toBeNull();
		expect(plan("drop blood meridian").search).toBeNull();
		expect(plan("del dune").target).toMatchObject({ entryId: ids.dune });
		expect(plan("read berserk mar").search).toBeNull();
		expect(plan("add berserk mar").search?.query).toBe("berserk mar");
	});

	test("case doesn't matter, and nothing to change says so", () => {
		const { plan } = library();
		expect(plan("FINISH Dune 4.5").preview).toBe("Dune · In Progress → Completed · ★★★★½ · finished today");
		expect(plan("Watched Severance S2E5").preview).toBe("Severance · S2 E3 → S2 E5");
		expect(plan("watched severance 3").problem).toBe("Severance is already at S2 E3.");
		expect(plan("love dune").problem).toBeNull();
	});

	test("an empty title lists what you're in the middle of and says what to type", () => {
		const { plan } = library();
		const p = plan("read ");
		expect(p.problem).toMatch(/^Type a title/);
		expect(p.candidates.length).toBeGreaterThan(0);
		expect(p.candidates.every((c) => c.status === "in_progress")).toBe(true);
		expect(p.ghost?.accept).toBe(`read ${p.candidates[0]!.title} `);
		expect(plan("start ").candidates.every((c) => c.status === "backlog")).toBe(true);
	});
});

describe("Tab's completion", () => {
	test("the title while it's typed, then the next unit", () => {
		const { plan } = library();
		expect(plan("read the beg").ghost).toEqual({ accept: "read The Beginning After the End ", hint: "inning After the End" });
		expect(plan("read tbate").ghost).toEqual({ accept: "read The Beginning After the End ", hint: " — The Beginning After the End" });
		expect(plan("read tbate ").ghost).toEqual({ accept: "read tbate 250", hint: "250" });
		expect(plan("read The Beginning After the End").ghost).toEqual({ accept: "read The Beginning After the End 250", hint: " 250" });
		expect(plan("watched severance ").ghost?.hint).toBe("4");
		expect(plan("finish dune ye").ghost).toEqual({ accept: "finish dune yesterday ", hint: "sterday" });
	});

	test("the next season is typed as s3e1", () => {
		const s = setup();
		s.add("Severance", "show", "in_progress", { progress: { season: 1, value: 9 } }, { seasonEpisodes: [9, 10] });
		expect(s.plan("watched severance ").ghost?.hint).toBe("s2e1");
	});
});

describe("adding from the sources", () => {
	const bloodMeridian: CommandPick = { hit: { source: "openlibrary", sourceId: "OL1", kind: "book", title: "Blood Meridian" } };

	test("nothing in the library: search the sources, then preview the picked hit", () => {
		const { plan } = library();
		const p = plan("add blood meridian");
		expect(p.search).toEqual({ query: "blood meridian", kinds: null });
		expect(p.target).toBeNull();
		expect(plan("add blood meridian", bloodMeridian).preview).toBe("Add Blood Meridian to Backlog");
		expect(plan("finish blood meridian 4.5 2019", bloodMeridian).preview).toBe("Add Blood Meridian to Completed · ★★★★½ · finished 2019");
		expect(plan("start blood meridian", bloodMeridian).preview).toBe("Add Blood Meridian to In Progress · started today");
		// The search keeps the words that make sense as arguments out of the query.
		expect(plan("finish blood meridian 4.5 2019").search?.query).toBe("blood meridian");
		// Only adding actions search; rate can't add.
		expect(plan("rate blood meridian 4").search).toBeNull();
	});

	test("a prefix narrows the search", () => {
		const { plan } = library();
		expect(plan("add b: blood meridian").search).toEqual({ query: "blood meridian", kinds: ["book"] });
	});

	test("only the adding actions take a hit you don't have", () => {
		const { plan } = library();
		// The library has a Dune, but the row picked is a hit you don't have.
		const p = plan("rate dune 4", bloodMeridian);
		expect(p.problem).toBe("Blood Meridian isn't in your library.");
		expect(p.preview).toBeNull();
		expect(plan("delete dune", bloodMeridian).problem).toBe("Blood Meridian isn't in your library.");
		expect(plan("delete blood meridian", bloodMeridian).problem).toBe("Nothing in your library matches “blood meridian”.");
	});
});

// --- the bar's chips: the effect in parts, a settled title, the next unit ---------------------------

describe("the effect line's parts", () => {
	test("the parts say the same as the preview, with the new value apart", () => {
		const { plan } = library();
		const p = plan("finish dune 4.5 mar 2019");
		expect(p.effect).toEqual({
			title: "Dune",
			kind: null,
			danger: false,
			changes: [{ from: "In Progress", to: "Completed" }, { to: "★★★★½" }, { text: "finished", to: "Mar 2019" }],
		});
		expect(plan("read tbate 250").effect?.changes).toEqual([{ from: "Ch. 249", to: "Ch. 250" }]);
		expect(plan("open dune").effect?.changes).toEqual([{ text: "Open its page" }]);
		expect(plan("add blood meridian", { hit: { source: "openlibrary", sourceId: "OL1", kind: "book", title: "Blood Meridian" } }).effect).toEqual({
			title: "Blood Meridian",
			kind: null,
			danger: false,
			changes: [{ text: "Add to", to: "Backlog" }],
		});
		// No preview, no parts.
		expect(plan("unlove dune").effect).toBeNull();
	});

	test("a shared title carries its kind apart from the title", () => {
		const s = setup();
		s.add("The Beginning After the End", "manga", "caught_up", { progress: { value: 249 } });
		s.add("The Beginning After the End", "web_novel", "in_progress", { progress: { value: 9, unit: "volume" } }, { unit: "volume", totalUnits: 12 });
		expect(s.plan("read tbate 250").effect).toMatchObject({ title: "The Beginning After the End", kind: "Manga" });
	});

	test("where the title ends, and the next unit", () => {
		const { plan } = library();
		const p = plan("read one piece 1100");
		expect(p.text.slice(0, p.titleEnd!)).toBe("read one piece");
		expect(plan("finish blade runner 2049 4.5").titleEnd).toBe("finish blade runner 2049".length);
		expect(plan("read tbate").next).toEqual({ text: "250", label: "Ch. 250" });
		expect(plan("watched severance").next).toEqual({ text: "4", label: "S2 E4" });
		expect(plan("finish dune").next).toBeNull();
		expect(plan("read ").titleEnd).toBeNull();
	});
});

describe("a settled title (the title chip)", () => {
	const settled = (text: string, title: string) => ({ text, titleEnd: text.indexOf(title) + title.length });

	test("the words after it are arguments, whatever they look like", () => {
		const { commands, ids } = library();
		// Unsettled, "blade runner 2049" is the longer title; settled on Blade Runner, 2049 is a date.
		const r = settled("finish Blade Runner 2049", "Blade Runner");
		const p = commands.plan({ ...r, kinds: null, pick: { entryId: ids.br } });
		expect(p.target).toMatchObject({ entryId: ids.br });
		expect(p.problem).toBe("That's in the future.");
		const q = settled("rate Persona 5 5", "Persona 5");
		expect(commands.plan({ ...q, kinds: null, pick: { entryId: ids.persona } }).preview).toBe("Persona 5 · ★★★★★");
	});

	test("words that aren't arguments say why, and the target stays", () => {
		const { commands, ids } = library();
		const p = commands.plan({ ...settled("read Dune robot", "Dune"), kinds: null, pick: { entryId: ids.dune } });
		expect(p.target).toMatchObject({ entryId: ids.dune });
		expect(p.problem).toBe("“robot” isn't a position like 250, +3 or s2e4.");
		expect(commands.plan({ ...settled("read Dune ch", "Dune"), kinds: null, pick: { entryId: ids.dune } }).problem).toBe(
			"“ch” isn't a position like 250, +3 or s2e4 yet.",
		);
		expect(commands.plan({ ...settled("add Dune 4", "Dune"), kinds: null, pick: { entryId: ids.dune } }).problem).toBe(
			"“4” doesn't go with add: it takes just a title.",
		);
		// Nothing after it: the action's default.
		expect(commands.plan({ ...settled("finish Dune", "Dune"), kinds: null, pick: { entryId: ids.dune } }).preview).toBe(
			"Dune · In Progress → Completed · finished today",
		);
	});

	test("a picked title that starts like a kind prefix is still found", () => {
		const s = setup();
		const id = s.add("B: The Beginning", "anime", "in_progress", { progress: { value: 2 } });
		const text = "watched B: The Beginning 3";
		const p = s.commands.plan({ text, kinds: null, pick: { entryId: id }, titleEnd: "watched B: The Beginning".length });
		expect(p.target).toMatchObject({ entryId: id });
		expect(p.preview).toBe("B: The Beginning · Ep. 2 → Ep. 3");
	});

	test("a settled hit keeps its reading too", () => {
		const { commands } = library();
		const hit: CommandPick = { hit: { source: "openlibrary", sourceId: "OL1", kind: "book", title: "Blood Meridian" } };
		const text = "finish Blood Meridian 4.5 2019";
		const p = commands.plan({ text, kinds: null, pick: hit, titleEnd: "finish Blood Meridian".length });
		expect(p.preview).toBe("Add Blood Meridian to Completed · ★★★★½ · finished 2019");
	});
});

// --- running and undoing ------------------------------------------------------------------------------

describe("running and undoing", () => {
	test("a catalogue save creates a reason and can be undone", async () => {
		const { db, run, commands } = setup();
		const hit: CommandPick = { hit: { source: "openlibrary", sourceId: "OL1", kind: "book", title: "Blood Meridian" } };
		const result = await run("save Blood Meridian because the language", hit);
		if (!result.ok) throw Error(result.error);
		expect(db.query("SELECT status FROM entries").get()).toEqual({ status: "backlog" });
		expect(db.query("SELECT * FROM board_nodes").get()).toBeNull();
		expect(db.query("SELECT body FROM clips").get()).toEqual({ body: "the language" });
		expect(commands.undo({ token: result.undo! }).ok).toBe(true);
		expect(db.query("SELECT * FROM entries").get()).toBeNull();
		expect(db.query("SELECT * FROM clips").get()).toBeNull();
	});

	test("queue accepts a private reason and undoes both changes together", async () => {
		const { db, plan, run, ids, commands } = library();
		expect(plan("save blood meridian because a private memory").search?.query).toBe("blood meridian");
		const result = await run("queue mr. robot because the soundtrack");
		if (!result.ok) throw Error(result.error);
		expect(db.query("SELECT entry_id FROM board_nodes").get()).toEqual({ entry_id: ids.robot });
		expect(plan("queue mr. robot").problem).toBe("Already on your plan.");
		expect(db.query("SELECT body FROM clips").get()).toEqual({ body: "the soundtrack" });
		expect(plan("save mr. robot because a second reason").problem).toContain("Already has");
		expect(commands.undo({ token: result.undo! }).ok).toBe(true);
		expect(db.query("SELECT * FROM board_nodes").get()).toBeNull();
		expect(db.query("SELECT body FROM clips").get()).toBeNull();
	});

	/** Runs a command, checks it changed the entry and wrote history, then undoes it and checks it's all back. */
	async function roundTrip(text: string, entryId: (ids: ReturnType<typeof library>["ids"]) => string, check: (after: entries.EntryRow) => void) {
		const lib = library();
		const id = entryId(lib.ids);
		const before = lib.row(id);
		const history = lib.eventIds(id);
		const r = await lib.run(text);
		if (!r.ok) throw new Error(r.error);
		expect(r.undo).toBeString();
		const after = lib.row(id);
		check(after);
		expect(after.updated_at).not.toBe(before.updated_at);
		// History is written as for any edit in the app.
		const written = entries.listHistory(lib.db, id).filter((e) => !history.includes(e.id));
		expect(written.length).toBeGreaterThan(0);
		expect(written.every((e) => e.origin === "app")).toBe(true);
		expect(lib.commands.undo({ token: r.undo! })).toEqual({ ok: true });
		expect(lib.row(id)).toEqual(before);
		expect(lib.eventIds(id)).toEqual(history);
		return { lib, r };
	}

	test("log: the next unit, a position, +N", async () => {
		await roundTrip("watched severance", (i) => i.severance, (a) => expect([a.progress_season, a.progress_value]).toEqual([2, 4]));
		await roundTrip("read tbate 250", (i) => i.tbate, (a) => expect(a.progress_value).toBe(250));
		await roundTrip("watched severance +3", (i) => i.severance, (a) => expect(a.progress_value).toBe(6));
	});

	test("log on something in the backlog starts it", async () => {
		const s = setup();
		const id = s.add("Vagabond", "manga", "backlog");
		const before = s.row(id);
		const r = await s.run("read vagabond 10");
		expect(r.ok && r.message).toBe("Vagabond · Backlog → In Progress · Ch. 10 · started today");
		expect(s.row(id)).toMatchObject({ status: "in_progress", progress_value: 10, started_on: TODAY });
		expect(s.commands.undo({ token: (r as { undo: string }).undo })).toEqual({ ok: true });
		expect(s.row(id)).toEqual(before);
	});

	test("finish: status, rating, date, times completed", async () => {
		await roundTrip("finish dune 4.5 mar 2019", (i) => i.dune, (a) =>
			expect(a).toMatchObject({ status: "completed", rating: 9, finished_on: "2019-03", times_completed: 1, rating_provisional: 0 }),
		);
	});

	test("finish a provisional rating makes it final, and undo makes it provisional again", async () => {
		const s = setup();
		const id = s.add("Vinland Saga", "manga", "in_progress", { rating: 8 });
		expect(s.row(id).rating_provisional).toBe(1);
		const { undo } = (await s.run("finish vinland saga")) as { undo: string };
		expect(s.row(id)).toMatchObject({ status: "completed", rating_provisional: 0 });
		s.commands.undo({ token: undo });
		expect(s.row(id)).toMatchObject({ status: "in_progress", rating_provisional: 1, times_completed: 0, finished_on: null });
	});

	test("start, and start on something finished (a reread)", async () => {
		await roundTrip("start mr robot yesterday", (i) => i.robot, (a) => expect(a).toMatchObject({ status: "in_progress", started_on: "2026-11-10" }));
		await roundTrip("start blade runner", (i) => i.br, (a) => expect(a).toMatchObject({ status: "in_progress", started_on: TODAY }));
	});

	test("rate, love, unlove", async () => {
		const { lib } = await roundTrip("rate persona 5 4.5", (i) => i.persona, (a) => expect(a.rating).toBe(9));
		await roundTrip("love dune", (i) => i.dune, (a) => expect(a.loved).toBe(1));
		// unlove needs a ♥ first
		await lib.run("love frieren");
		const id = lib.ids.frieren;
		const before = lib.row(id);
		const history = lib.eventIds(id);
		const r = (await lib.run("unlove frieren")) as { ok: true; undo: string };
		expect(lib.row(id).loved).toBe(0);
		lib.commands.undo({ token: r.undo });
		expect(lib.row(id)).toEqual(before);
		expect(lib.eventIds(id)).toEqual(history);
	});

	test("a new rating clears the tier rank; undo puts the rank back", async () => {
		const s = setup();
		const id = s.add("Monster", "manga", "completed", { rating: 10, tierRank: 2.5 });
		expect(s.row(id).tier_rank).toBe(2.5);
		const r = (await s.run("rate monster 4.5")) as { undo: string };
		expect(s.row(id).tier_rank).toBeNull();
		s.commands.undo({ token: r.undo });
		expect(s.row(id)).toMatchObject({ rating: 10, tier_rank: 2.5 });
	});

	test("add, hold, drop, caught: statuses", async () => {
		await roundTrip("add frieren", (i) => i.frieren, (a) => expect(a.status).toBe("backlog"));
		await roundTrip("hold frieren", (i) => i.frieren, (a) => expect(a.status).toBe("on_hold"));
		await roundTrip("drop berserk", (i) => i.berserk, (a) => expect(a.status).toBe("dropped"));
		await roundTrip("caught one piece", (i) => i.onePiece, (a) => expect(a.status).toBe("caught_up"));
	});

	test("a command that added a new entry: undo removes it, the stored work stays", async () => {
		const s = setup();
		const pick: CommandPick = { hit: { source: "openlibrary", sourceId: "OL1", kind: "book", title: "Blood Meridian" } };
		const r = await s.run("finish blood meridian 4.5 2019", pick);
		if (!r.ok) throw new Error(r.error);
		expect(r.message).toBe("Added Blood Meridian to Completed · ★★★★½ · finished 2019");
		const entry = s.db.query("SELECT e.* FROM entries e JOIN works w ON w.id = e.work_id WHERE w.title = 'Blood Meridian'").get() as entries.EntryRow;
		expect(entry).toMatchObject({ status: "completed", rating: 9, finished_on: "2019" });
		expect(s.commands.undo({ token: r.undo! })).toEqual({ ok: true });
		expect(entries.getEntryRow(s.db, entry.id)).toBeNull();
		expect(s.db.query("SELECT COUNT(*) AS n FROM events WHERE entry_id = ?").get(entry.id)).toEqual({ n: 0 });
		expect(s.db.query("SELECT COUNT(*) AS n FROM works WHERE title = 'Blood Meridian'").get()).toEqual({ n: 1 });
		// It's in the library no more, so the same command searches again.
		expect(s.plan("add blood meridian").search?.query).toBe("blood meridian");
	});

	test("a hit already in your library changes that entry instead", async () => {
		const s = setup();
		const pick: CommandPick = { hit: { source: "openlibrary", sourceId: "OL1", kind: "book", title: "Blood Meridian" } };
		await s.run("add blood meridian", pick);
		const p = s.plan("start blood", pick);
		expect(p.preview).toBe("Blood Meridian · Backlog → In Progress · started today");
	});

	test("delete: the line says what goes with it", () => {
		const s = setup();
		s.add("Dune", "book", "completed", { rating: 9, note: "the spice", progress: { value: 3 } });
		s.add("Mr. Robot", "show", "backlog");
		const p = s.plan("delete dune");
		expect(p.preview).toBe("Remove Dune from your library: its progress, rating, entry notes and history go too");
		expect(p.effect).toEqual({
			title: "Dune",
			kind: null,
			danger: true,
			changes: [{ text: "Remove from your library: its progress, rating, entry notes and history go too" }],
		});
		expect(s.plan("remove mr robot").preview).toBe("Remove Mr. Robot from your library: its history goes too");
		expect(s.plan("delete zzzz").problem).toBe("Nothing in your library matches “zzzz”.");
		// It never searches the sources.
		expect(s.plan("delete zzzz").search).toBeNull();
	});

	test("delete, then undo: the entry and every event come back byte for byte", async () => {
		const s = setup();
		const ctx = { db: s.db, clock: s.clock, origin: "app" as const };
		const other = s.add("Hyperion", "book", "in_progress");
		const id = s.add("Monster", "manga", "in_progress", { progress: { value: 10 }, startedOn: "2019-03" });
		// A history worth keeping: progress, a finish with a rating, a note, a ♥, a rank in its tier, a rough date.
		for (const patch of [
			{ progress: { season: null, value: 80, text: null } },
			{ status: "completed" as const, rating: 10, finishedOn: "2019-04-02" },
			{ note: "RIP", why: "It changed how I read" },
			{ loved: true },
		]) {
			s.clock.advance();
			entries.updateEntry(ctx, id, patch);
		}
		s.db.query("UPDATE entries SET tier_rank = 2.5 WHERE id = ?").run(id);
		// An import item that pointed at it.
		s.db.query("INSERT INTO import_sessions (id, origin, created_at) VALUES ('S1', 'compendium', '2026-01-01T00:00:00.000Z')").run();
		s.db
			.query("INSERT INTO import_items (id, session_id, line_no, raw_line, parsed, state, entry_id) VALUES ('I1', 'S1', 1, 'Monster ★★★★★', '{}', 'resolved', ?)")
			.run(id);
		// Something written after it, so its rows aren't simply the last ones.
		s.clock.advance();
		entries.updateEntry(ctx, other, { progress: { season: null, value: 5, text: null } });

		const entryRow = () => s.db.query("SELECT rowid AS _rowid, * FROM entries WHERE id = ?").get(id);
		const eventRows = () => s.db.query("SELECT rowid AS _rowid, * FROM events WHERE entry_id = ? ORDER BY rowid").all(id);
		const before = { entry: entryRow(), events: eventRows() };
		expect(before.events.length).toBeGreaterThan(5);
		expect(before.entry).toMatchObject({ tier_rank: 2.5, started_on: "2019-03", finished_on: "2019-04-02", rating: 10, loved: 1 });

		const r = await s.run("delete monster");
		if (!r.ok) throw new Error(r.error);
		expect(r.message).toBe("Removed Monster from your library");
		expect(entryRow()).toBeNull();
		expect(eventRows()).toEqual([]);
		expect(s.db.query("SELECT entry_id FROM import_items WHERE id = 'I1'").get()).toEqual({ entry_id: null });
		// The stored work stays, as it does for the work page's Remove from Library.
		expect(s.db.query("SELECT COUNT(*) AS n FROM works WHERE title = 'Monster'").get()).toEqual({ n: 1 });
		expect(s.plan("open monster").problem).toBe("Nothing in your library matches “monster”.");

		expect(s.commands.undo({ token: r.undo! })).toEqual({ ok: true });
		// Every column of every row, row ids included, as JSON: exactly what was there.
		expect(JSON.stringify(entryRow())).toBe(JSON.stringify(before.entry));
		expect(JSON.stringify(eventRows())).toBe(JSON.stringify(before.events));
		expect(s.db.query("SELECT entry_id FROM import_items WHERE id = 'I1'").get()).toEqual({ entry_id: id });
		// Undone once; the token is spent.
		expect(s.commands.undo({ token: r.undo! }).ok).toBe(false);
	});

	test("a deleted entry added again since isn't replaced by the undo", async () => {
		const s = setup();
		const id = s.add("Monster", "manga", "in_progress");
		const workId = s.row(id).work_id;
		const r = (await s.run("delete monster")) as { ok: true; undo: string };
		const again = transaction(s.db, () => entries.insertEntry({ db: s.db, clock: s.clock, origin: "app" }, workId, { status: "backlog" }));
		expect(s.commands.undo({ token: r.undo })).toEqual({ ok: false, error: "Monster is in your library again, so it stays as it is." });
		expect(s.row(again).status).toBe("backlog");
	});

	test("open runs nothing and has no undo", async () => {
		const { run, ids } = library();
		const r = await run("open dune");
		expect(r).toEqual({ ok: true, message: "Open Dune", undo: null, open: expect.any(String) });
		expect(r.ok && r.open).not.toBe(ids.dune); // a work id, not the entry id
	});

	test("only the last command can be undone, and not after something else changed it", async () => {
		const lib = library();
		const first = (await lib.run("read tbate 250")) as { undo: string };
		const second = (await lib.run("read tbate 251")) as { undo: string };
		expect(lib.commands.undo({ token: first.undo })).toEqual({ ok: false, error: "Only the last command can be undone." });
		// A +1 on the card after the command: undoing would throw that away too, so it's refused.
		lib.clock.advance();
		entries.bumpProgress({ db: lib.db, clock: lib.clock, origin: "app" }, lib.ids.tbate, 1);
		expect(lib.commands.undo({ token: second.undo }).ok).toBe(false);
		expect(lib.row(lib.ids.tbate).progress_value).toBe(252);
	});

	test("a preview that's out of date doesn't run", async () => {
		const lib = library();
		const r = await lib.commands.run({ text: "read tbate 250", kinds: null, expect: "The Beginning After the End · Ch. 1 → Ch. 250" });
		expect(r.ok).toBe(false);
		expect(lib.row(lib.ids.tbate).progress_value).toBe(249);
	});

	test("the preview is a dry run: planning writes nothing", () => {
		const lib = library();
		const count = () => lib.db.query("SELECT (SELECT COUNT(*) FROM events) + (SELECT COUNT(*) FROM works) + (SELECT COUNT(*) FROM entries) AS n").get();
		const before = count();
		const snapshot = lib.row(lib.ids.dune);
		lib.plan("finish dune 4.5 2019");
		lib.plan("add blood meridian", { hit: { source: "openlibrary", sourceId: "OL1", kind: "book", title: "Blood Meridian" } });
		expect(count()).toEqual(before);
		expect(lib.row(lib.ids.dune)).toEqual(snapshot);
	});
});

// --- notes for the Commonplace --------------------------------------------------------------------------

/** The smallest bytes readImageHeader takes as a PNG (its signature and IHDR chunk), as a data: URL. */
function tinyPng(width: number, height: number): string {
	const b = new Uint8Array(33);
	b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
	const view = new DataView(b.buffer);
	view.setUint32(16, width);
	view.setUint32(20, height);
	b.set([8, 6, 0, 0, 0], 24);
	return `data:image/png;base64,${Buffer.from(b).toString("base64")}`;
}

describe("notes", () => {
	/** The bar's request once its note chip is settled: the word, and the note apart from it. */
	const note = (body: string, workIds: string[] = [], extra: Partial<CommandNote> = {}): CommandRequest => ({
		text: "note",
		kinds: null,
		note: { body, workIds, picture: false, ...extra },
	});
	const clips = (s: { db: ReturnType<typeof setup>["db"] }) => s.db.query("SELECT * FROM clips ORDER BY rowid").all() as { id: string; body: string; image_file: string | null; image_w: number | null; image_h: number | null; updated_at: string }[];
	const links = (s: { db: ReturnType<typeof setup>["db"] }) => s.db.query("SELECT work_id, at_progress FROM clip_works ORDER BY rowid").all();
	const workOf = (s: { row: (id: string) => entries.EntryRow }, entryId: string) => s.row(entryId).work_id;
	/** Plans, runs what the preview showed (with a picture when given), and moves the clock on. */
	const keep = async (s: ReturnType<typeof setup>, req: CommandRequest, image?: string) => {
		s.clock.advance();
		const p = s.commands.plan(req);
		const r = await s.commands.run({ ...req, expect: p.preview ?? "", image: image ? { data: image } : null });
		s.clock.advance();
		return r;
	};

	test("one word, and everything after it is the note as typed: no title, no amount", () => {
		expect(readCommand("note the panel 250")?.action).toBe("note");
		expect(readNote("Note  “Guts,”\n  he said 4.5 ")).toEqual({ word: "Note", body: " “Guts,”\n  he said 4.5 " });
		expect(readNote("note\nsecond line")).toEqual({ word: "note", body: "second line" });
		// Searches that start like it stay searches.
		expect(readNote("notes from underground")).toBeNull();
		expect(readNote("note")).toBeNull();
		expect(readNote("death note")).toBeNull();
		expect(completeAction("no")).toEqual({ accept: "note ", hint: "te" });
		expect(completeAction("notes")).toBeNull();
	});

	test("what a paste into the empty bar means: a note, or search and command text as before", () => {
		for (const t of ["Berserk", "Berserk\n", "read tbate 250", "Tsuihou Sareta Tensei Juukishi wa Game Sashiki de Musou Suru", "Re:Zero", "   "]) expect(pasteIsNote(t)).toBe(false);
		for (const t of ["line one\nline two", "https://x.com/a/status/1", "see www.example.com", "x".repeat(81), "“The night is darkest just before the dawn.”", '"Struggle."'])
			expect(pasteIsNote(t)).toBe(true);
	});

	test("an @ being typed runs from the @ to the caret", () => {
		expect(noteMention("great panel @bers")).toEqual({ at: 12, query: "bers" });
		expect(noteMention("@blood mer")).toEqual({ at: 0, query: "blood mer" });
		expect(noteMention("line\n@86")).toEqual({ at: 5, query: "86" });
		expect(noteMention("kill him.@vinl")).toEqual({ at: 9, query: "vinl" });
		expect(noteMention("(@berserk")).toEqual({ at: 1, query: "berserk" });
		for (const t of ["mail me@example", "a lone @", "@ berserk", "@berserk\nnext line", "no at all"]) expect(noteMention(t)).toBeNull();
	});

	test("nothing to keep yet: the line says what to type", () => {
		const s = setup();
		expect(s.commands.plan(note("  \n "))).toMatchObject({ action: "note", preview: null, effect: null, problem: "Type or paste anything worth keeping. @ attaches a work." });
	});

	test("the line: its first words, a picture, and each work with where you are in it", () => {
		const s = library();
		expect(s.commands.plan(note("Guts never gives up")).preview).toBe("“Guts never gives up”");
		const body = "The night is darkest just before the dawn, and then it gets darker";
		const p = s.commands.plan(note(body, [workOf(s, s.ids.berserk), workOf(s, s.ids.severance), workOf(s, s.ids.robot)], { picture: true }));
		expect(p.preview).toBe("“The night is darkest just before the dawn, and…” · with a picture · on Berserk at Ch. 300 · on Severance at S2 E3 · on Mr. Robot");
		expect(p.effect).toEqual({
			title: "“The night is darkest just before the dawn, and…”",
			kind: null,
			danger: false,
			changes: [{ text: "with a picture" }, { text: "on Berserk at", to: "Ch. 300" }, { text: "on Severance at", to: "S2 E3" }, { text: "on Mr. Robot" }],
		});
		expect(p.problem).toBeNull();
		// A picture alone; a pasted quotation isn't quoted twice; one long word (a link) is cut.
		expect(s.commands.plan(note("", [], { picture: true })).preview).toBe("A picture");
		expect(s.commands.plan(note("“Struggle.”")).preview).toBe("“Struggle.”");
		expect(s.commands.plan(note("“I have no enemies.”\nThorfinn, to the man who\nhad come to kill him.")).preview).toBe("“I have no enemies.” Thorfinn, to the man who…");
		expect(s.commands.plan(note(`https://example.com/${"a".repeat(60)}`)).preview).toBe(`“https://example.com/${"a".repeat(28)}…”`);
		// Typed in one go, it's a note with no works; a number in it is just a word.
		expect(s.plan("note read tbate 250").preview).toBe("“read tbate 250”");
	});

	test("two attached works with one title are each named with their kind", () => {
		const s = setup();
		const manga = s.add("The Beginning After the End", "manga", "caught_up", { progress: { value: 249 } });
		const novel = s.add("The Beginning After the End", "web_novel", "in_progress", { progress: { value: 9, unit: "volume" } }, { unit: "volume" });
		expect(s.commands.plan(note("Arthur!", [workOf(s, manga), workOf(s, novel)])).preview).toBe(
			"“Arthur!” · on The Beginning After the End (Manga) at Ch. 249 · on The Beginning After the End (Web Novel) at Vol. 9",
		);
	});

	test("an @ lists the library titles it could mean, the attached ones left out", () => {
		const s = library();
		const titles = (req: CommandRequest) => s.commands.plan(req).candidates.map((c) => c.title);
		expect(titles(note("so good @bla", [], { mention: "bla" })).sort()).toEqual(["Blade Runner", "Blade Runner 2049"]);
		expect(titles(note("so good @bla", [workOf(s, s.ids.br)], { mention: "bla" }))).toEqual(["Blade Runner 2049"]);
		// Initials and abbreviations work as they do for a title.
		expect(titles(note("@tbate", [], { mention: "tbate" }))).toEqual(["The Beginning After the End"]);
		// Typed a letter at a time: a one-typo match shows only when nothing names it better.
		expect(titles(note("@sever", [], { mention: "sever" }))).toEqual(["Severance"]);
		expect(titles(note("@severence", [], { mention: "severence" }))).toEqual(["Severance"]);
		expect(titles(note("@bers", [], { mention: "bers" }))).toEqual(["Berserk"]);
		// Words that stop naming anything: no rows, and the @ stays plain text.
		expect(titles(note("@berserk is great", [], { mention: "berserk is great" }))).toEqual([]);
		// Without an @ being typed, the library isn't looked at.
		expect(titles(note("so good"))).toEqual([]);
	});

	test("what can't be kept says why, in plain words", () => {
		const s = setup();
		expect(s.commands.plan(note("x".repeat(50_001))).problem).toBe("That note is too long.");
		expect(s.commands.plan(note("hi", ["no-such-work"])).problem).toBe("One of those works isn't in Compendium any more.");
	});

	test("planning writes nothing, not even a picture", () => {
		const s = library();
		const count = () => s.db.query("SELECT (SELECT COUNT(*) FROM clips) + (SELECT COUNT(*) FROM clip_works) + (SELECT COUNT(*) FROM events) AS n").get();
		const before = count();
		s.commands.plan(note("a thought", [workOf(s, s.ids.berserk)], { picture: true }));
		s.commands.plan(note("", [workOf(s, s.ids.dune)], { picture: true }));
		s.plan("note typed in one go");
		expect(count()).toEqual(before);
		expect(existsSync(join(s.dataDir, "clips"))).toBe(false);
	});

	test("↩ keeps it as typed, stamped where you are; Undo deletes it again", async () => {
		const s = library();
		const berserk = workOf(s, s.ids.berserk);
		const history = s.eventIds(s.ids.berserk);
		const r = await keep(s, note("  “Struggle.”\r\n\n  — Guts  ", [berserk, workOf(s, s.ids.frieren)]));
		expect(r).toEqual({ ok: true, message: "Saved to Commonplace", undo: expect.any(String), open: null });
		// Line endings made plain and the ends trimmed (createClip's rule); everything else verbatim.
		expect(clips(s).map((c) => c.body)).toEqual(["“Struggle.”\n\n  — Guts"]);
		expect(links(s)).toEqual([
			{ work_id: berserk, at_progress: JSON.stringify({ season: null, value: 300, unit: "chapter", text: null }) },
			{ work_id: workOf(s, s.ids.frieren), at_progress: JSON.stringify({ season: null, value: 12, unit: "episode", text: null }) },
		]);
		// A note isn't an entry change: no history.
		expect(s.eventIds(s.ids.berserk)).toEqual(history);
		expect(s.commands.undo({ token: (r as { undo: string }).undo })).toEqual({ ok: true });
		expect(clips(s)).toEqual([]);
		expect(links(s)).toEqual([]);
		// Undone once; the token is spent.
		expect(s.commands.undo({ token: (r as { undo: string }).undo }).ok).toBe(false);
	});

	test("a picture's bytes come only with ↩; Undo takes the file away too", async () => {
		const s = setup();
		const req = note("", [], { picture: true });
		expect(await keep(s, req)).toEqual({ ok: false, error: "The picture didn't come with the note. Paste it again." });
		expect(await keep(s, req, `data:image/png;base64,${Buffer.from("not a picture").toString("base64")}`)).toEqual({
			ok: false,
			error: "A note can keep a PNG, JPEG, WebP or GIF picture, and that isn't one.",
		});
		expect(clips(s)).toEqual([]);
		const r = (await keep(s, req, tinyPng(40, 30))) as { ok: true; undo: string };
		expect(r.ok).toBe(true);
		const [clip] = clips(s);
		expect(clip).toMatchObject({ body: "", image_w: 40, image_h: 30 });
		const file = join(s.dataDir, "clips", clip!.image_file!);
		expect(existsSync(file)).toBe(true);
		expect(s.commands.undo({ token: r.undo })).toEqual({ ok: true });
		expect(existsSync(file)).toBe(false);
		expect(readdirSync(join(s.dataDir, "clips"))).toEqual([]);
		// Words and a picture.
		expect(await keep(s, note("this panel", [], { picture: true }), tinyPng(10, 10))).toMatchObject({ ok: true });
		expect(clips(s)).toMatchObject([{ body: "this panel", image_w: 10 }]);
	});

	test("Undo leaves a note alone once it's changed or gone, as it does an entry", async () => {
		const s = setup();
		const clipsCtx = { db: s.db, dataDir: s.dataDir, clock: s.clock };
		const first = (await keep(s, note("first"))) as { undo: string };
		updateClip(clipsCtx, { id: clips(s)[0]!.id, body: "first, edited" });
		expect(s.commands.undo({ token: first.undo })).toEqual({ ok: false, error: "That note changed since, so it stays as it is." });
		expect(clips(s).map((c) => c.body)).toEqual(["first, edited"]);
		const second = (await keep(s, note("second"))) as { undo: string };
		deleteClip(clipsCtx, clips(s)[1]!.id);
		expect(s.commands.undo({ token: second.undo })).toEqual({ ok: false, error: "That note is already gone." });
	});

	test("it's the bar's one undo: the next command takes its place", async () => {
		const s = library();
		const kept = (await keep(s, note("a thought"))) as { undo: string };
		await s.run("read tbate 250");
		expect(s.commands.undo({ token: kept.undo })).toEqual({ ok: false, error: "Only the last command can be undone." });
		expect(clips(s)).toHaveLength(1);
	});

	test("the line is what runs: a stamp that moved since the preview doesn't run", async () => {
		const s = library();
		const req = note("ouch", [workOf(s, s.ids.berserk)]);
		const p = s.commands.plan(req);
		expect(p.preview).toBe("“ouch” · on Berserk at Ch. 300");
		s.clock.advance();
		entries.bumpProgress({ db: s.db, clock: s.clock, origin: "app" }, s.ids.berserk, 1);
		expect((await s.commands.run({ ...req, expect: p.preview! })).ok).toBe(false);
		expect(clips(s)).toEqual([]);
		expect(s.commands.plan(req).preview).toBe("“ouch” · on Berserk at Ch. 301");
	});

	test("delete: the entry's own notes go, notes in the Commonplace stay, and the line says so", async () => {
		const s = setup();
		const id = s.add("Dune", "book", "completed", { note: "the spice" });
		const workId = workOf(s, id);
		createClip({ db: s.db, dataDir: s.dataDir, clock: s.clock }, { body: "Fear is the mind-killer.", workIds: [workId] });
		expect(s.plan("delete dune").preview).toBe("Remove Dune from your library: its entry notes and history go too; its note in the Commonplace stays");
		createClip({ db: s.db, dataDir: s.dataDir, clock: s.clock }, { body: "Walk without rhythm.", workIds: [workId] });
		expect(s.plan("delete dune").effect?.changes).toEqual([{ text: "Remove from your library: its entry notes and history go too; its 2 notes in the Commonplace stay" }]);
		const r = (await s.run("delete dune")) as { ok: true; undo: string };
		expect(r.ok).toBe(true);
		// The work stays, so its notes keep their links; undoing the delete has nothing of theirs to put back.
		expect(links(s)).toHaveLength(2);
		expect(s.commands.undo({ token: r.undo })).toEqual({ ok: true });
		expect(links(s)).toHaveLength(2);
	});
});
