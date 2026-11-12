import { describe, expect, test } from "bun:test";
import { rowsBetween, sectionedLayout, wallLayout } from "../src/ui/lib/wall";

// The Library's wall (src/ui/lib/wall.ts): justified rows of covers.

const POSTER = 2 / 3;
const SIZE = { rowHeight: 144, gap: 10, rowGap: 10, caption: 0 };

describe("library wall", () => {
	test("posters make a plain grid: equal columns, every full row edge to edge", () => {
		const { tiles, rows } = wallLayout(Array(25).fill(POSTER), 1100, SIZE);
		const perRow = rows[0]!.to - rows[0]!.from;
		expect(rows.slice(0, -1).every((r) => r.to - r.from === perRow)).toBe(true);
		// Same height and the same x positions in every row, so the columns line up.
		const xs = (r: (typeof rows)[number]) => tiles.slice(r.from, r.to).map((t) => Math.round(t.x));
		expect(new Set(tiles.map((t) => t.h)).size).toBe(1);
		expect(xs(rows[1]!)).toEqual(xs(rows[0]!));
		// Full rows end at the right edge (to the pixel).
		const last = tiles[rows[0]!.to - 1]!;
		expect(Math.round(last.x + last.w)).toBe(1100);
		// The short last row starts at the left on the same columns.
		const tail = rows[rows.length - 1]!;
		expect(xs(tail)).toEqual(xs(rows[0]!).slice(0, tail.to - tail.from));
	});

	test("an album keeps its square shape and only nudges its own row's height", () => {
		const aspects = Array(30).fill(POSTER);
		aspects[12] = 1;
		const { tiles, rows } = wallLayout(aspects, 1100, SIZE);
		const album = tiles[12]!;
		expect(album.w).toBe(album.h);
		const row = rows.find((r) => r.from <= 12 && 12 < r.to)!;
		const other = rows.find((r) => r !== row && r !== rows[rows.length - 1])!;
		expect(Math.abs(row.h - other.h) / other.h).toBeLessThan(0.12);
		const end = tiles[row.to - 1]!;
		expect(Math.round(end.x + end.w)).toBe(1100);
		// Every tile stays inside the wall and in reading order.
		for (const t of tiles) expect(t.x + t.w).toBeLessThanOrEqual(1100.5);
	});

	test("captions add room under every row; edges are marked for wide captions", () => {
		const { tiles, rows, height } = wallLayout(Array(8).fill(POSTER), 600, { ...SIZE, caption: 50 }, 40);
		expect(rows[1]!.y).toBe(rows[0]!.h + SIZE.rowGap);
		expect(rows[0]!.h).toBe(tiles[0]!.h + 50);
		expect(height).toBe(rows[rows.length - 1]!.y + rows[rows.length - 1]!.h);
		expect(tiles[0]!.edge).toBe("start");
		expect(tiles[rows[0]!.to - 1]!.edge).toBe("end");
		expect(tiles[1]!.edge).toBeNull();
	});

	test("finds the rows near the screen", () => {
		const { rows } = wallLayout(Array(100).fill(POSTER), 1100, SIZE);
		const [a, b] = rowsBetween(rows, 300, 600);
		expect(rows[a]!.y + rows[a]!.h).toBeGreaterThanOrEqual(300);
		expect(a === 0 || rows[a - 1]!.y + rows[a - 1]!.h < 300).toBe(true);
		expect(rows[b - 1]!.y).toBeLessThanOrEqual(600);
		expect(b === rows.length || rows[b]!.y > 600).toBe(true);
		expect(wallLayout([], 1100, SIZE)).toEqual({ tiles: [], rows: [], height: 0 });
	});
});

describe("library wall in sections", () => {
	test("sections stack under headings and share the wall's columns", () => {
		const aspects = Array(40).fill(POSTER);
		const head = { height: 32, gap: 28 };
		const whole = wallLayout(aspects, 1100, SIZE);
		const { tiles, rows, heads, height } = sectionedLayout(aspects, [3, 30, 7], 1100, SIZE, 0, head);
		expect(tiles.length).toBe(40);
		expect(heads.length).toBe(3);
		expect(heads[0]).toBe(0);
		// Each section's first cover starts a row at the left, just under its heading.
		for (const [i, from] of [0, 3, 33].entries()) {
			expect(tiles[from]!.x).toBe(0);
			expect(tiles[from]!.y).toBe(heads[i]! + head.height);
		}
		// A three-cover section is as tall and as spaced as a full row.
		expect(tiles[0]!.h).toBe(whole.tiles[0]!.h);
		expect(tiles.slice(0, 3).map((t) => Math.round(t.x))).toEqual(whole.tiles.slice(0, 3).map((t) => Math.round(t.x)));
		// Rows run top to bottom over the whole list, so the wall can find the ones on screen.
		expect(rows.every((r, i) => i === 0 || r.y > rows[i - 1]!.y)).toBe(true);
		expect(rows[0]!.from).toBe(0);
		expect(rows[rows.length - 1]!.to).toBe(40);
		expect(height).toBe(tiles[39]!.y + tiles[39]!.h);
	});

	test("one section without a heading is the plain wall", () => {
		const aspects = Array(25).fill(POSTER);
		const plain = wallLayout(aspects, 1100, SIZE);
		const one = sectionedLayout(aspects, [25], 1100, SIZE);
		expect(one.heads).toEqual([]);
		expect(one.height).toBe(plain.height);
		expect(one.tiles.map((t) => [Math.round(t.x), t.y])).toEqual(plain.tiles.map((t) => [Math.round(t.x), t.y]));
	});
});
