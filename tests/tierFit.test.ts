import { describe, expect, test } from "bun:test";
import { bandRows, fitCoverHeight, listHeight, type FitItem, type FitSpec } from "../src/ui/lib/tierFit";

// Tiers at a glance (src/ui/lib/tierFit.ts): bands of small covers sized so the whole list fits.

const SPEC: FitSpec = { gap: 5, groupGap: 14, rowGap: 5, bandChrome: 15, bandMin: 0, min: 36, max: 150 };
const POSTER = 2 / 3;

/** A band made of medium groups, each a run of posters (or squares). */
const band = (groups: number[], aspect = POSTER): FitItem[] =>
	groups.flatMap((n) => Array.from({ length: n }, (_, i) => ({ aspect, groupStart: i === 0 })));

describe("tiers at a glance", () => {
	test("a band wraps into rows that never run past its width", () => {
		const rows = bandRows(band([30]), 400, 60, SPEC);
		// 60 tall is 40 wide; with 5 between, nine fit in 400 (9 × 40 + 8 × 5 = 400) and a tenth doesn't.
		expect(rows.map((r) => r.length)).toEqual([9, 9, 9, 3]);
		for (const row of rows) {
			const last = row[row.length - 1]!;
			expect(last.x + last.width).toBeLessThanOrEqual(400);
			expect(row[0]!.x).toBe(0);
		}
		// Every cover is placed once, in order.
		expect(rows.flat().map((p) => p.index)).toEqual([...Array(30).keys()]);
	});

	test("a new medium group gets the wider gap, except at the start of a row", () => {
		const rows = bandRows(band([3, 2, 4]), 500, 60, SPEC);
		expect(rows).toHaveLength(1);
		expect(rows[0]!.map((p) => p.gapBefore)).toEqual([0, 5, 5, 14, 5, 14, 5, 5, 5]);

		// Nine fill a row exactly, so the second group starts the next row and needs no gap.
		const wrapped = bandRows(band([9, 2]), 400, 60, SPEC);
		expect(wrapped.map((r) => r.length)).toEqual([9, 2]);
		expect(wrapped[1]![0]).toMatchObject({ gapBefore: 0, x: 0 });
	});

	test("a square cover is as wide as it is tall", () => {
		const [row] = bandRows([...band([1]), ...band([1], 1)], 400, 60, SPEC);
		expect(row!.map((p) => p.width)).toEqual([40, 60]);
	});

	test("a cover wider than the band still gets a row", () => {
		expect(bandRows(band([2]), 20, 60, SPEC).map((r) => r.length)).toEqual([1, 1]);
	});

	test("the list's height is its rows, the gaps between them, and each band's own padding", () => {
		// 30 posters in 400 make four rows of 60; five in the second band make one.
		expect(listHeight([band([30]), band([5])], 400, 60, SPEC)).toBe(4 * 60 + 3 * 5 + 15 + 60 + 15);
	});

	test("a band is never counted shorter than its label", () => {
		// One row of 36 would be 36 + 15; the label needs 44 beside the covers, so it's 44 + 15.
		expect(listHeight([band([4])], 400, 36, { ...SPEC, bandMin: 44 })).toBe(44 + 15);
		expect(listHeight([band([4])], 400, 60, { ...SPEC, bandMin: 44 })).toBe(60 + 15);
	});

	test("the chosen height fits, and one step taller would not", () => {
		const bands = [band([10, 7]), band([20, 12]), band([25, 17]), band([15, 10]), band([11]), band([5]), band([1])];
		const h = fitCoverHeight(bands, 770, 640, SPEC);
		expect(h % 3).toBe(0);
		expect(h).toBeGreaterThan(SPEC.min);
		expect(listHeight(bands, 770, h, SPEC)).toBeLessThanOrEqual(640);
		expect(listHeight(bands, 770, h + 3, SPEC)).toBeGreaterThan(640);
	});

	test("a small library gets the largest covers, a huge one the smallest", () => {
		expect(fitCoverHeight([band([3]), band([2])], 900, 700, SPEC)).toBe(150);
		const huge = Array.from({ length: 9 }, () => band([400]));
		expect(fitCoverHeight(huge, 900, 700, SPEC)).toBe(36);
	});
});
