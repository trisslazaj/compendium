import { expect, test } from "bun:test";
import { COVER_GAP, COVER_MIN, coverWidth } from "../src/ui/routes/tiers/fit";

test("covers fill a row exactly, never narrower than the smallest size", () => {
	for (const room of [300, 474, 475.5, 556, 560, 880, 1200]) {
		const w = coverWidth(room);
		const perRow = Math.floor((room + COVER_GAP) / (w + COVER_GAP));
		const used = perRow * w + (perRow - 1) * COVER_GAP;
		expect(w).toBeGreaterThanOrEqual(COVER_MIN);
		expect(used).toBeLessThanOrEqual(room);
		// What's left over is less than a pixel a cover: the row reaches the edge.
		expect(room - used).toBeLessThan(perRow);
	}
});

test("a column at the usual width takes seven covers", () => {
	expect(coverWidth(560)).toBe(69);
	expect(Math.floor((560 + COVER_GAP) / (69 + COVER_GAP))).toBe(7);
});

test("before the column has been measured, or in no room at all, covers are the smallest size", () => {
	expect(coverWidth(0)).toBe(COVER_MIN);
	expect(coverWidth(40)).toBe(COVER_MIN);
});
