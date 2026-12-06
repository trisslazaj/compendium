import { describe, expect, test } from "bun:test";
import { byMedium, pickWords } from "../src/ui/routes/tiers/tally";

const cards = (kind: string, ratings: (number | null)[]) => ratings.map((rating) => ({ kind, rating }));

describe("the columns under the Tiers scale", () => {
	test("each kind's average beside the average of everything, highest first, without kinds that have under three ratings", () => {
		const { overall, rows } = byMedium([...cards("movie", [6, 8, 7, null]), ...cards("game", [10, 9, 8]), ...cards("album", [10])]);
		expect(overall).toBeCloseTo(58 / 7);
		expect(rows.map((r) => r.kind)).toEqual(["game", "movie"]);
		expect(rows[0]).toMatchObject({ n: 3, avg: 9 });
		expect(rows[0]!.lean).toBeCloseTo(9 - 58 / 7);
		expect(rows[1]!.lean).toBeLessThan(0);
	});

	test("with too few kinds that have three ratings, every kind is listed; with no ratings, nothing is", () => {
		expect(byMedium([...cards("movie", [6, 8, 7]), ...cards("album", [10])]).rows.map((r) => r.kind)).toEqual(["album", "movie"]);
		expect(byMedium(cards("movie", [null]))).toEqual({ overall: null, rows: [] });
	});

	test("a few of the things you wrote: the same handful for one day, another for the next, different ratings first", () => {
		const said = [
			{ entryId: "a", said: "the best", rating: 10 },
			{ entryId: "b", said: "also the best", rating: 10 },
			{ entryId: "c", said: "also also the best", rating: 10 },
			{ entryId: "d", said: "fine", rating: 6 },
			{ entryId: "e", said: "slop", rating: 3 },
			{ entryId: "f", said: null, rating: 8 },
		];
		const today = pickWords(said, 20_000);
		expect(today).toHaveLength(3);
		expect(today).toEqual(pickWords([...said].reverse(), 20_000));
		expect(new Set(today.map((c) => c.rating)).size).toBe(3);
		expect(today.some((c) => c.said === null)).toBe(false);
		const days = new Set(Array.from({ length: 12 }, (_, day) => pickWords(said, day).map((c) => c.entryId).join()));
		expect(days.size).toBeGreaterThan(1);
		expect(pickWords(said.slice(0, 2), 1)).toHaveLength(2);
		expect(pickWords(said.slice(0, 3), 1, 3).map((c) => c.entryId).sort()).toEqual(["a", "b", "c"]);
	});
});
