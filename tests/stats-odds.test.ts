import { describe, expect, test } from "bun:test";
import { odds, type OddsItem } from "../src/core/statsOdds";

const item = (title: string, o: Partial<OddsItem> = {}): OddsItem => ({
	title,
	rating: null,
	loved: false,
	year: null,
	finishedYear: null,
	minutes: null,
	chapters: 0,
	episodes: 0,
	genres: [],
	creators: [],
	...o,
});
const fact = (items: OddsItem[], key: string) => odds(items).find((f) => f.key === key);
const who = (name: string) => ({ key: name.toLowerCase(), name });

describe("Odds and Ends", () => {
	test("an empty library has none, and a fact without enough behind it is left out", () => {
		expect(odds([])).toEqual([]);
		const few = [item("A", { year: 2000, finishedYear: 2020 }), item("B", { year: 2019, finishedYear: 2020 })];
		expect(fact(few, "wait")).toBeUndefined();
		expect(fact(few, "longest")).toBeUndefined();
	});

	test("the usual wait after release is the middle one, with the longest wait named", () => {
		const items = [
			item("Old One", { year: 1990, finishedYear: 2021 }),
			item("B", { year: 2020, finishedYear: 2020 }),
			item("C", { year: 2018, finishedYear: 2020 }),
			item("D", { year: 2017, finishedYear: 2020 }),
			item("E", { year: 2020, finishedYear: 2021 }),
			item("Before it came out", { year: 2030, finishedYear: 2021 }),
			item("No dates"),
		];
		expect(fact(items, "wait")).toMatchObject({ label: "Usual wait after release", value: "2 years", detail: null });
		expect(fact(items, "longest")).toMatchObject({ value: "Old One", detail: "31 years" });
		expect(fact(items, "sameYear")).toMatchObject({ value: "1", detail: "of 5" });
		const prompt = Array.from({ length: 5 }, (_, i) => item(`P${i}`, { year: 2020, finishedYear: 2020 }));
		expect(fact(prompt, "wait")!.value).toBe("None");
		expect(fact(prompt, "longest")).toBeUndefined();
	});

	test("hours of film, chapters and episodes are added up", () => {
		const items = [item("Film", { minutes: 7201 - 120 }), item("Short", { minutes: 120 }), item("Manga", { chapters: 3736 }), item("Show", { episodes: 62 }), item("Other show", { episodes: 8 })];
		expect(fact(items, "film")).toMatchObject({ value: "120", detail: "about 5 days" });
		expect(fact(items, "chapters")!.value).toBe("3,736");
		expect(fact(items, "episodes")!.value).toBe("70");
		expect(fact([item("Short", { minutes: 45 })], "film")).toBeUndefined();
		expect(fact([item("One film", { minutes: 150 })], "film")).toMatchObject({ value: "3", detail: null });
	});

	test("the genres you rate highest and lowest, once three have six ratings and they're half a star apart", () => {
		const rated = (genre: string, ratings: number[]) => ratings.map((rating, i) => item(`${genre} ${i}`, { rating, genres: [genre] }));
		const items = [...rated("RPG", [9, 9, 9, 9, 8, 8]), ...rated("Drama", [8, 8, 8, 8, 8, 8]), ...rated("Comedy", [7, 7, 7, 7, 7, 6]), ...rated("Opera", [2, 2])];
		expect(fact(items, "kindest")).toMatchObject({ label: "Kindest to", value: "RPG", detail: "4.3 average" });
		expect(fact(items, "hardest")).toMatchObject({ label: "Hardest on", value: "Comedy", detail: "3.4 average" });
		expect(fact(items.slice(0, 12), "kindest")).toBeUndefined();
		const alike = [...rated("A", [8, 8, 8, 8, 8, 8]), ...rated("B", [8, 8, 8, 8, 8, 8]), ...rated("C", [8, 8, 8, 8, 8, 7])];
		expect(fact(alike, "kindest")).toBeUndefined();
	});

	test("never below 4½ stars is whoever has the most ratings with none under it", () => {
		const by = (name: string, ratings: number[]) => ratings.map((rating, i) => item(`${name} ${i}`, { rating, creators: [who(name)] }));
		const items = [...by("FromSoftware", [10, 9, 9, 10, 9]), ...by("Rockstar Games", [9, 9, 9]), ...by("Capcom", [9, 9, 9, 9, 9, 9, 7]), ...by("Two Only", [10, 10])];
		expect(fact(items, "steady")).toMatchObject({ value: "FromSoftware", detail: "5 for 5" });
		expect(fact(by("Capcom", [9, 9, 7]), "steady")).toBeUndefined();
	});

	test("the best year is the highest average among years with five ratings, and loved is counted", () => {
		const inYear = (year: number, ratings: number[]) => ratings.map((rating, i) => item(`${year} ${i}`, { rating, finishedYear: year, loved: rating === 10 }));
		const items = [...inYear(2023, [9, 9, 8, 9, 8]), ...inYear(2024, [8, 8, 8, 8, 8, 10]), ...inYear(2019, [10, 10])];
		expect(fact(items, "bestYear")).toMatchObject({ value: "2023", detail: "4.3 average" });
		expect(fact(inYear(2023, [9, 9, 8, 9, 8]), "bestYear")).toBeUndefined();
		expect(fact(items, "loved")!.value).toBe("3");
	});

	test("the facts come in the order of preference", () => {
		const items = [
			...Array.from({ length: 5 }, (_, i) => item(`W${i}`, { year: 2010, finishedYear: 2020, minutes: 120, loved: true })),
			item("Manga", { chapters: 10 }),
		];
		expect(odds(items).map((f) => f.key)).toEqual(["wait", "longest", "film", "chapters", "loved"]);
	});
});
