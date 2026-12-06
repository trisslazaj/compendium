import { describe, expect, test } from "bun:test";
import { crestsOf, heightAt, LINES, linesOf, sharesOf, startOf } from "../src/ui/lib/wave";

describe("the wave across Stats and Tiers", () => {
	test("each kind has its own length of wave, movies the longest, and a made-up kind lands after the built-in ones", () => {
		expect(crestsOf("movie")).toBeLessThan(crestsOf("show"));
		expect(crestsOf("show")).toBeLessThan(crestsOf("game"));
		expect(crestsOf("game")).toBeLessThan(crestsOf("manga"));
		expect(crestsOf("my-zines")).toBeGreaterThan(crestsOf("web_novel"));
		expect(crestsOf("my-zines")).toBe(crestsOf("my-zines"));
		expect(startOf("movie")).not.toBe(startOf("game"));
	});

	test("a set becomes a line per kind, the largest tallest and darkest, never more than five", () => {
		const lines = linesOf([
			{ kind: "game", n: 4 },
			{ kind: "movie", n: 16 },
			{ kind: "manga", n: 1 },
		]);
		expect(lines.map((l) => l.kind)).toEqual(["movie", "game", "manga"]);
		expect(lines[0]!.height).toBeCloseTo(1);
		expect(lines[1]!.height).toBeCloseTo(0.28 + 0.72 * 0.5);
		expect(lines[0]!.ink).toBeGreaterThan(lines[1]!.ink);
		expect(lines[1]!.ink).toBeGreaterThan(lines[2]!.ink);

		const many = linesOf(["a", "b", "c", "d", "e", "f", "g"].map((kind, i) => ({ kind, n: i + 1 })));
		expect(many).toHaveLength(LINES);
		expect(many[0]!.kind).toBe("g");
		expect(linesOf([{ kind: "movie", n: 0 }])).toEqual([]);
	});

	test("a small set is calmer than a big one, but never flat", () => {
		const big = linesOf([{ kind: "movie", n: 9 }], 1)[0]!.height;
		const small = linesOf([{ kind: "movie", n: 9 }], 0.04)[0]!.height;
		expect(small).toBeLessThan(big / 2);
		expect(small).toBeGreaterThan(0.3);
		expect(linesOf([{ kind: "movie", n: 9 }], 7)[0]!.height).toBe(big);
	});

	test("a line starts and ends flat, stays inside the band and moves with time", () => {
		for (const t of [0, 3.7, 120]) {
			expect(heightAt(2, 0.3, 0, t)).toBeCloseTo(0);
			expect(heightAt(2, 0.3, 1, t)).toBeCloseTo(0);
			for (let x = 0; x <= 1; x += 0.01) expect(Math.abs(heightAt(5.5, 0.1, x, t))).toBeLessThanOrEqual(1);
		}
		expect(heightAt(2, 0.3, 0.4, 0)).not.toBeCloseTo(heightAt(2, 0.3, 0.4, 5));
	});

	test("works are counted by kind, in the order they first appear", () => {
		expect(sharesOf([{ kind: "movie" }, { kind: "game" }, { kind: "movie" }])).toEqual([
			{ kind: "movie", n: 2 },
			{ kind: "game", n: 1 },
		]);
	});
});
