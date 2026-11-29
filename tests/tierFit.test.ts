import { describe, expect, test } from "bun:test";
import { fitWall, sizeOf, tierRows, tierSizes, wallHeight, type WallSpec, type WallTier } from "../src/ui/lib/tierFit";

// The Tiers wall (src/ui/lib/tierFit.ts): one wall of covers where a cover's size is its rating.

const SPEC: WallSpec = { ratio: 0.82, maxWidth: 120, minBase: 30, minWidth: 16, tierGap: 14 };
const tier = (rating: number | null, count: number): WallTier => ({ rating, count });

/** Roughly this library: seven tiers, most of it at four stars. */
const LIBRARY = [tier(10, 17), tier(9, 32), tier(8, 42), tier(7, 25), tier(6, 11), tier(5, 5), tier(4, 1)];

describe("tiers wall", () => {
	test("every half star down is a smaller cover with more to a row", () => {
		const sizes = tierSizes(70, 920, SPEC);
		for (let rating = 9; rating >= 1; rating--) {
			expect(sizes[rating]!.width).toBeLessThan(sizes[rating + 1]!.width);
			expect(sizes[rating]!.cols).toBeGreaterThan(sizes[rating + 1]!.cols);
		}
		// A five-star cover is about the width asked for, and its row is a poster's height.
		expect(sizes[10]!.width).toBeGreaterThanOrEqual(70);
		expect(sizes[10]!.width).toBeLessThan(80);
		expect(sizes[10]!.height).toBe(Math.round(sizes[10]!.width * 1.5));
	});

	test("the steps are even: each tier is about the ratio of the one above", () => {
		const sizes = tierSizes(70, 920, SPEC);
		for (let rating = 9; rating >= 6; rating--) {
			const step = sizes[rating]!.width / sizes[rating + 1]!.width;
			expect(step).toBeGreaterThan(0.78);
			expect(step).toBeLessThan(0.9);
		}
	});

	test("the lowest ratings still step down once the smallest size is reached", () => {
		const sizes = tierSizes(30, 920, SPEC);
		const widths = sizes.slice(1).map((s) => s.width);
		expect(new Set(widths).size).toBe(widths.length);
		expect(Math.min(...widths)).toBeGreaterThan(8);
	});

	test("full rows reach both edges; the last row keeps the plain gap", () => {
		const size = tierSizes(70, 920, SPEC)[9]!;
		const rows = tierRows(size.cols * 2 + 3, 920, size);
		expect(rows.map((r) => r.length)).toEqual([size.cols, size.cols, 3]);
		for (const row of rows.slice(0, -1)) {
			const last = row[row.length - 1]!;
			expect(row[0]!.x).toBe(0);
			expect(last.x + last.width).toBe(920);
			// The spare px mean one more in some gaps, never less than the plain gap.
			for (const p of row.slice(1)) expect([0, 1]).toContain(p.gapBefore - size.gap);
		}
		expect(rows[2]!.map((p) => p.gapBefore)).toEqual([0, size.gap, size.gap]);
		// Every cover is placed once, in order.
		expect(rows.flat().map((p) => p.index)).toEqual([...Array(size.cols * 2 + 3).keys()]);
	});

	test("a tier is drawn a little smaller when that pulls a straggler off a row of its own", () => {
		const plain = tierSizes(70, 920, SPEC);
		// One more cover than fills a row: at the plain size it gets a row to itself.
		const count = plain[10]!.cols + 1;
		expect(tierRows(count, 920, plain[10]!)).toHaveLength(2);
		const tuned = tierSizes(70, 920, SPEC, [tier(10, count)]);
		expect(tierRows(count, 920, tuned[10]!)).toHaveLength(1);
		expect(tuned[10]!.width).toBeLessThan(plain[10]!.width);
		expect(tuned[10]!.width).toBeGreaterThan(plain[10]!.width * 0.85);
		// The tier below steps down from the smaller one, so the step between them stays.
		expect(tuned[9]!.width).toBeLessThan(plain[9]!.width);
		expect(tuned[9]!.width / tuned[10]!.width).toBeLessThan(0.9);
		// A last row that's half full is no straggler: the size stays.
		expect(tierSizes(70, 920, SPEC, [tier(10, Math.round(plain[10]!.cols * 1.5))])[10]).toEqual(plain[10]!);
	});

	test("the wall's height is each tier's rows and gaps, plus the space between tiers", () => {
		const sizes = tierSizes(70, 920, SPEC);
		const a = sizes[10]!;
		const b = sizes[8]!;
		// One full row and half of another at five stars; a single row at four.
		const tiers = [tier(10, Math.round(a.cols * 1.5)), tier(8, 3)];
		expect(wallHeight(tiers, sizes, SPEC)).toBe(2 * a.height + a.gap + SPEC.tierGap + b.height);
	});

	test("unrated works are drawn at the three-star size", () => {
		const sizes = tierSizes(70, 920, SPEC);
		expect(sizeOf(sizes, null)).toBe(sizes[6]!);
	});

	test("the wall chosen fits, with five stars well over twice the width of two", () => {
		const sizes = fitWall(LIBRARY, 920, 640, SPEC);
		expect(wallHeight(LIBRARY, sizes, SPEC)).toBeLessThanOrEqual(640);
		expect(sizes[10]!.width).toBeGreaterThan(sizes[4]!.width * 2);
		expect(sizes[10]!.width).toBeGreaterThan(40);
	});

	test("a small library gets the biggest covers, a huge one the smallest and a scroll", () => {
		expect(fitWall([tier(10, 3), tier(8, 2)], 920, 700, SPEC)[10]!.width).toBeGreaterThanOrEqual(120);
		const huge = Array.from({ length: 9 }, (_, i) => tier(10 - i, 400));
		const sizes = fitWall(huge, 920, 700, SPEC);
		expect(sizes[10]!.width).toBeLessThan(36);
		expect(wallHeight(huge, sizes, SPEC)).toBeGreaterThan(700);
	});
});
