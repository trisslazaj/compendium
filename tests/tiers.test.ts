import { describe, expect, test } from "bun:test";
import { createCore, type Shell } from "../src/core/app";
import { openDatabase, transaction } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { planTierMove, type RankedEntry } from "../src/core/entries";
import { renderCompendium } from "../src/core/export/compendium";
import { compendiumDrafts } from "../src/core/import/compendium";
import { moveInTier, tiers } from "../src/core/library";
import { memoryStore } from "../src/core/secrets";
import { getSetting } from "../src/core/settings";
import { insertManualWork } from "../src/core/works";
import type { Kind, Status } from "../src/shared/rpc";

// Drag to rank inside a tier (SPEC.md, "Order inside a tier"): ranked entries by tier_rank, then
// unranked ones by title; a move usually writes one row.

/** Applies planned writes to a row and returns it in shown order (ranked by rank, then unranked by id). */
function apply(row: RankedEntry[], writes: RankedEntry[]): RankedEntry[] {
	const ranks = new Map(writes.map((w) => [w.id, w.rank]));
	return row
		.map((r) => ({ id: r.id, rank: ranks.has(r.id) ? ranks.get(r.id)! : r.rank }))
		.sort((a, b) => (a.rank !== null && b.rank !== null ? a.rank - b.rank : a.rank !== null ? -1 : b.rank !== null ? 1 : a.id.localeCompare(b.id)));
}
const ids = (row: RankedEntry[]) => row.map((r) => r.id).join("");
const row = (spec: string) => [...spec].map((id, i) => ({ id, rank: id === id.toUpperCase() ? i + 1 : null })); // "ABcd": A, B ranked; c, d not

describe("planTierMove", () => {
	test("between ranked neighbours: one write at the midpoint", () => {
		expect(planTierMove(row("ABC"), "C", "B")).toEqual([{ id: "C", rank: 1.5 }]);
		expect(planTierMove(row("ABC"), "C", "A")).toEqual([{ id: "C", rank: 0 }]); // to the front: one step before the first
		expect(planTierMove(row("ABC"), "A", null)).toEqual([{ id: "A", rank: 4 }]); // to the end: one step after the last
		expect(planTierMove(row("ABC"), "A", "B")).toEqual([]); // already there
		expect(planTierMove(row("ABC"), "C", null)).toEqual([]);
	});

	test("into the unranked tail: the unranked covers in front of the spot get ranks first, in the order shown", () => {
		const r = row("ABcde");
		const writes = planTierMove(r, "e", "d");
		expect(writes).toEqual([
			{ id: "c", rank: 3 },
			{ id: "e", rank: 4 },
		]);
		expect(ids(apply(r, writes))).toBe("ABced");
		expect(planTierMove(r, "A", null).map((w) => w.id)).toEqual(["c", "d", "e", "A"]);
		expect(planTierMove(r, "d", "A")).toEqual([{ id: "d", rank: 0 }]); // an unranked cover to the front: one write
		expect(planTierMove(row("xyz"), "z", "x")).toEqual([{ id: "z", rank: 1 }]); // nothing ranked yet
	});

	test("neighbours too close to split: the row is renumbered", () => {
		const r: RankedEntry[] = [
			{ id: "a", rank: 1 },
			{ id: "b", rank: 1 + 1e-7 },
			{ id: "c", rank: 2 },
			{ id: "d", rank: null },
		];
		expect(planTierMove(r, "c", "b")).toEqual([
			{ id: "a", rank: 1 },
			{ id: "c", rank: 2 },
			{ id: "b", rank: 3 },
		]);
	});

	test("refuses covers from another row", () => {
		expect(() => planTierMove(row("AB"), "Z", "A")).toThrow("isn't in this tier");
		expect(() => planTierMove(row("AB"), "A", "Z")).toThrow("within their own row");
		expect(() => planTierMove(row("AB"), "A", "A")).toThrow("within their own row");
	});

	test("hundreds of moves keep exactly the order you made, including the cramped ones", () => {
		let r: RankedEntry[] = [..."abcdefgh"].map((id) => ({ id, rank: null }));
		let expected = r.map((x) => x.id);
		let seed = 7;
		const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n;
		let renumbered = 0;
		for (let step = 0; step < 400; step++) {
			// Every other move squeezes the last cover into the same gap, so the midpoints get cramped fast.
			const moving = step % 2 ? expected[expected.length - 1]! : expected[rand(expected.length)]!;
			const rest = expected.filter((x) => x !== moving);
			const at = step % 2 ? 1 : rand(rest.length + 1);
			const writes = planTierMove(r, moving, rest[at] ?? null);
			// A renumber is the only time a cover that already had a rank is rewritten besides the moved one.
			if (writes.some((w) => w.id !== moving && r.find((x) => x.id === w.id)!.rank !== null)) renumbered++;
			expected = [...rest.slice(0, at), moving, ...rest.slice(at)];
			r = apply(r, writes);
			expect(r.map((x) => x.id)).toEqual(expected);
		}
		expect(renumbered).toBeGreaterThan(0);
	});
});

// --- in the database -------------------------------------------------------------------------

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const clock = () => new Date(2026, 10, 6, 9, 0);
	const ctx = { db, clock, origin: "app" as const };
	const add = (title: string, kind: Kind, rating: number | null, status: Status = "completed", extra: Partial<entries.EntryInit> = {}) =>
		transaction(db, () => entries.insertEntry(ctx, insertManualWork(db, { title, kind }, clock), { status, rating, ...extra }));
	const row = (rating: number, groupId: string, lovedOnly = false) =>
		tiers(db, lovedOnly)
			.tiers.find((t) => t.rating === rating)!
			.groups.find((g) => g.id === groupId)!
			.cards.map((c) => c.title);
	return { db, ctx, add, row };
}

describe("ranks in the library", () => {
	test("recent ratings use rating history, including a rating at creation, and keep the five-star reflection", () => {
		const { db, ctx, add } = setup();
		const id = add("Dune", "book", 8);
		const card = () => tiers(db, false).tiers.flatMap((t) => t.groups).flatMap((g) => g.cards).find((c) => c.entryId === id)!;
		expect(card().ratedAt).toBe(ctx.clock().toISOString());
		const ratingClock = () => new Date("2026-11-10T09:00:00Z");
		entries.updateEntry({ ...ctx, clock: ratingClock }, id, { rating: 10, why: "It changed how I read." });
		entries.updateEntry({ ...ctx, clock: () => new Date("2026-11-11T10:00:00Z") }, id, { loved: true });
		expect(card().ratedAt).toBe(ratingClock().toISOString());
		expect(card().why).toBe("It changed how I read.");
	});

	test("what you wrote is the why of a five-star rating, else the note", () => {
		const { db, add } = setup();
		add("Akira", "manga", 10, "completed", { why: "It changed things.", note: "RIP" });
		add("Berserk", "manga", 9, "completed", { why: "A leftover why.", note: "yes it's slop" });
		add("Claymore", "manga", 10, "completed", { note: "  " });
		add("Dune", "book", 10, "completed", { note: "sand" });
		const said = Object.fromEntries(tiers(db, false).tiers.flatMap((t) => t.groups).flatMap((g) => g.cards).map((c) => [c.title, c.said]));
		expect(said).toEqual({ Akira: "It changed things.", Berserk: "yes it's slop", Claymore: null, Dune: "sand" });
	});

	test("changed ratings: the latest change of each work that still has that rating, newest first", () => {
		const { db, ctx, add } = setup();
		const at = (day: number) => ({ ...ctx, clock: () => new Date(Date.UTC(2026, 10, day, 9)) });
		const akira = add("Akira", "manga", 10); // rated once, at creation: no change
		const berserk = add("Berserk", "manga", 8);
		const dune = add("Dune", "book", 6, "completed", { loved: true });
		const eden = add("Eden", "manga", null);
		const fargo = add("Fargo", "movie", 7);
		entries.updateEntry(at(10), berserk, { rating: 9 });
		entries.updateEntry(at(11), dune, { rating: 7 });
		entries.updateEntry(at(12), dune, { rating: 5 }); // only the latest counts
		entries.updateEntry(at(13), eden, { rating: 8 }); // a first rating isn't a change
		entries.updateEntry(at(14), fargo, { rating: 8 });
		entries.updateEntry(at(15), fargo, { rating: null }); // no longer rated
		entries.updateEntry(at(16), akira, { loved: true });
		const changes = (lovedOnly = false) => tiers(db, lovedOnly).changes.map((c) => [c.card.title, c.from, c.to]);
		expect(changes()).toEqual([
			["Dune", 7, 5],
			["Berserk", 8, 9],
		]);
		expect(changes(true)).toEqual([["Dune", 7, 5]]);
		expect(tiers(db, false).changes[0]!.card).not.toHaveProperty("said");
	});

	test("a move reorders one row only, writing one entry, no history and no updated_at", () => {
		const { db, add, row } = setup();
		const akira = add("Akira", "manga", 10);
		add("Berserk", "manga", 10, "hiatus"); // any status: rated is enough
		const claymore = add("Claymore", "anime", 10); // same group (Manga & Anime), another kind
		add("Dune", "book", 10);
		add("Eden", "manga", 8);
		expect(row(10, "manga_anime")).toEqual(["Akira", "Berserk", "Claymore"]);

		const before = db.query("SELECT id, updated_at FROM entries ORDER BY id").all();
		const events = (db.query("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n;
		moveInTier(db, claymore, akira);
		expect(row(10, "manga_anime")).toEqual(["Claymore", "Akira", "Berserk"]);
		expect(row(10, "books")).toEqual(["Dune"]);
		expect(row(8, "manga_anime")).toEqual(["Eden"]);
		expect(db.query("SELECT COUNT(*) AS n FROM entries WHERE tier_rank IS NOT NULL").get()).toEqual({ n: 1 });
		expect(db.query("SELECT id, updated_at FROM entries ORDER BY id").all()).toEqual(before);
		expect((db.query("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n).toBe(events);

		// Into the middle of the unranked ones: Akira gets a rank so Berserk can follow.
		moveInTier(db, claymore, null);
		expect(row(10, "manga_anime")).toEqual(["Akira", "Berserk", "Claymore"]);
		moveInTier(db, akira, null);
		expect(row(10, "manga_anime")).toEqual(["Berserk", "Claymore", "Akira"]);
	});

	test("covers can't leave their row, and unrated ones have no place", () => {
		const { db, add } = setup();
		const a = add("Akira", "manga", 10);
		const dune = add("Dune", "book", 10);
		const eden = add("Eden", "manga", 8);
		const unrated = add("Monster", "manga", null);
		expect(() => moveInTier(db, a, dune)).toThrow("within their own row");
		expect(() => moveInTier(db, a, eden)).toThrow("within their own row");
		expect(() => moveInTier(db, unrated, null)).toThrow("Rate it first");
		expect(() => moveInTier(db, "nope", null)).toThrow("no longer exists");
	});

	test("changing the rating clears the rank: the entry joins its new tier unranked", () => {
		const { db, ctx, add, row } = setup();
		const akira = add("Akira", "manga", 8);
		const berserk = add("Berserk", "manga", 8);
		const zetman = add("Zetman", "manga", 8);
		moveInTier(db, zetman, akira);
		moveInTier(db, akira, null); // ranks Berserk on the way
		expect(row(8, "manga_anime")).toEqual(["Zetman", "Berserk", "Akira"]);
		entries.updateEntry(ctx, zetman, { rating: 10 });
		expect(entries.getEntryRow(db, zetman)!.tier_rank).toBeNull();
		entries.updateEntry(ctx, zetman, { rating: 8 });
		expect(row(8, "manga_anime")).toEqual(["Berserk", "Akira", "Zetman"]);
		// Anything else (♥, a note, the status) keeps it.
		const rank = entries.getEntryRow(db, berserk)!.tier_rank;
		expect(rank).not.toBeNull();
		entries.updateEntry(ctx, berserk, { loved: true, note: "RIP", status: "on_hold" });
		expect(entries.getEntryRow(db, berserk)!.tier_rank).toBe(rank);
	});

	test("the ♥ filter shows the same order, and a move there keeps hidden covers where they were", () => {
		const { db, add, row } = setup();
		const a = add("Akira", "manga", 10, "completed", { loved: true });
		add("Berserk", "manga", 10);
		const c = add("Claymore", "manga", 10, "completed", { loved: true });
		moveInTier(db, c, a); // dragged in the ♥ view: before Akira
		expect(row(10, "manga_anime", true)).toEqual(["Claymore", "Akira"]);
		expect(row(10, "manga_anime")).toEqual(["Claymore", "Akira", "Berserk"]);
	});

	test("through the API: ok, or a sentence to show", async () => {
		const { db, add } = setup();
		const a = add("Akira", "manga", 10);
		const b = add("Berserk", "manga", 10);
		const m = add("Monster", "manga", null);
		const shell: Shell = { pickFolder: async () => null, pickImageFile: async () => null, pickImportFile: async () => null, reveal() {}, openExternal() {} };
		const core = createCore({ db, secrets: memoryStore(), shell, app: { name: "C", version: "0", channel: "test", dataDir: "/data", dbPath: ":memory:", snapshot: null } });
		expect(await core.moveInTier({ entryId: b, beforeId: a })).toEqual({ ok: true });
		expect((await core.tiers({ lovedOnly: false })).tiers[0]!.groups[0]!.cards.map((c) => c.title)).toEqual(["Berserk", "Akira"]);
		expect(await core.moveInTier({ entryId: m, beforeId: null })).toEqual({ ok: false, error: "Rate it first: only rated covers have a place in a tier." });
	});
});

describe("ranks in the COMPENDIUM export", () => {
	test("RATINGS lists each tier in your order, and the exact rank travels in the hidden comment", () => {
		const { db, add } = setup();
		const akira = add("Akira", "manga", 10);
		add("Berserk", "manga", 10);
		const claymore = add("Claymore", "manga", 10);
		add("Dune", "book", 10);
		moveInTier(db, claymore, akira);
		const md = renderCompendium(db);
		const five = md.slice(md.indexOf("★★★★★ — "), md.indexOf("★★★★½ — "));
		const titles = five.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2).split(" ")[0]);
		expect(titles).toEqual(["Claymore", "Akira", "Berserk", "Dune"]);
		expect(five).toContain('"rank":1');

		const { drafts } = compendiumDrafts(md, { aliases: getSetting(db, "aliases"), groupHeaders: getSetting(db, "medium_groups") });
		expect(drafts.map((d) => [d.title, d.tierRank])).toEqual([
			["Claymore", 1],
			["Akira", null],
			["Berserk", null],
			["Dune", null],
		]);
	});
});
