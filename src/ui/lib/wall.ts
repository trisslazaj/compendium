// The Library's wall of covers: justified rows. Every cover in a row has the same height and keeps
// its own shape (posters 2:3, albums 1:1), and each full row is stretched or shrunk a little so it
// runs exactly from edge to edge. A wall of posters is therefore a plain grid of equal columns; an
// album only makes its own row a few percent taller or shorter. The last row isn't stretched: it
// keeps the row height above it and starts at the left, so its covers line up with the columns.
//
// Pure (no React, no DOM) so it can be tested; Library.tsx positions covers from it and draws only
// the rows near the screen.

export interface WallSize {
	/** The row height to aim for: a poster this tall is two thirds as wide. */
	rowHeight: number;
	/** Space between covers in a row, and between rows. */
	gap: number;
	rowGap: number;
	/** Room under each row for captions (0 when the covers have none). */
	caption: number;
}

export interface WallTile {
	x: number;
	y: number;
	/** The cover's width; its height is the row's. */
	w: number;
	h: number;
	/** Near the wall's left or right edge: a caption wider than the cover is pinned to that side. */
	edge: "start" | "end" | null;
}

export interface WallRow {
	y: number;
	/** The row's whole height, captions included. */
	h: number;
	from: number;
	to: number;
}

export interface WallLayout {
	tiles: WallTile[];
	rows: WallRow[];
	height: number;
}

/**
 * Lays out covers of the given shapes (width ÷ height) in rows `width` px wide. `edgeRoom` is how far
 * a caption may reach past a cover on each side before it must be pinned (half its extra width).
 */
export function wallLayout(aspects: number[], width: number, size: WallSize, edgeRoom = 0, seed?: { h: number; step: number }): WallLayout {
	const tiles: WallTile[] = [];
	const rows: WallRow[] = [];
	const { rowHeight: H, gap } = size;
	if (width <= 0 || aspects.length === 0) return { tiles, rows, height: 0 };

	let y = 0;
	let i = 0;
	// `seed` stands in for "the row above" when there is none (a section's first row), so a short row
	// still sits on the wall's columns.
	let prevH: number | null = seed?.h ?? null;
	let prevStep = seed?.step ?? gap;
	while (i < aspects.length) {
		const from = i;
		let sum = 0;
		let full = false;
		while (i < aspects.length) {
			const next = sum + aspects[i]!;
			const count = i - from + 1;
			if (i > from && next * H + (count - 1) * gap > width) {
				// One more doesn't fit at the aimed height: end the row here (and stretch it), or take the
				// cover in (and shrink the row), whichever stays nearer the aimed height.
				const stretched = (width - (count - 2) * gap) / sum;
				const shrunk = (width - (count - 1) * gap) / next;
				if (Math.abs(shrunk - H) < Math.abs(stretched - H)) {
					sum = next;
					i++;
				}
				full = true;
				break;
			}
			sum = next;
			i++;
		}
		const count = i - from;
		const fit = (width - (count - 1) * gap) / sum;
		// A full row runs edge to edge; the last one keeps the row height above it, if it fits.
		const h = Math.max(1, Math.round(full ? fit : Math.min(prevH ?? H, fit)));
		const widths = aspects.slice(from, i).map((a) => a * h);
		const used = widths.reduce((n, w) => n + w, 0);
		// The rounded height leaves a pixel or two over: full rows spread it through their gaps, and a
		// last row as tall as the one above takes the same spacing, so it stays on the columns.
		const step = full && count > 1 ? (width - used) / (count - 1) : h === prevH ? prevStep : gap;
		let x = 0;
		widths.forEach((w) => {
			const edge = x < edgeRoom ? "start" : x + w > width - edgeRoom ? "end" : null;
			tiles.push({ x: Math.round(x * 100) / 100, y, w, h, edge });
			x += w + step;
		});
		const rowH = h + size.caption;
		rows.push({ y, h: rowH, from, to: i });
		y += rowH + size.rowGap;
		prevH = h;
		prevStep = step;
	}
	return { tiles, rows, height: Math.max(0, y - size.rowGap) };
}

export interface SectionedLayout extends WallLayout {
	/** The top of each section's heading (empty when the wall has no headings). */
	heads: number[];
}

/**
 * The wall in sections (one per status), each under a heading `head.height` px tall with `head.gap`
 * px above every heading but the first. `counts` says how many of `aspects` each section takes, in
 * order. Tiles and rows come back as one list, so the wall draws and scrolls as a single thing. Every
 * section sits on the same columns: a short row takes the height and spacing of a full row of posters.
 * `size` and `edgeRoom` may be given per section (the Library's lead band is a size larger).
 */
export function sectionedLayout(
	aspects: number[],
	counts: number[],
	width: number,
	size: WallSize | WallSize[],
	edgeRoom: number | number[] = 0,
	head: { height: number; gap: number } | null = null,
): SectionedLayout {
	const out: SectionedLayout = { tiles: [], rows: [], height: 0, heads: [] };
	if (width <= 0 || aspects.length === 0) return out;
	const poster = 2 / 3;
	const seeds = new Map<WallSize, { h: number; step: number } | undefined>();
	const seedFor = (sz: WallSize) => {
		if (!seeds.has(sz)) {
			const full = wallLayout(Array(Math.ceil(width / (sz.rowHeight * poster)) + 2).fill(poster), width, sz);
			seeds.set(sz, full.rows.length > 1 && full.tiles.length > 1 ? { h: full.tiles[0]!.h, step: full.tiles[1]!.x - full.tiles[0]!.w } : undefined);
		}
		return seeds.get(sz);
	};
	const pick = <T,>(v: T | T[], i: number): T => (Array.isArray(v) ? (v[i] ?? v[v.length - 1]!) : v);

	let from = 0;
	let y = 0;
	for (const [i, count] of counts.entries()) {
		if (count <= 0) continue;
		const sz = pick(size, i);
		if (head) {
			if (from > 0) y += head.gap;
			out.heads.push(y);
			y += head.height;
		} else if (from > 0) y += sz.rowGap;
		const part = wallLayout(aspects.slice(from, from + count), width, sz, pick(edgeRoom, i), seedFor(sz));
		for (const t of part.tiles) out.tiles.push({ ...t, y: t.y + y });
		for (const r of part.rows) out.rows.push({ y: r.y + y, h: r.h, from: r.from + from, to: r.to + from });
		y += part.height;
		from += count;
	}
	out.height = y;
	return out;
}

/** The rows that overlap [top, bottom], as a [first, last) index range. */
export function rowsBetween(rows: WallRow[], top: number, bottom: number): [number, number] {
	let lo = 0;
	let hi = rows.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (rows[mid]!.y + rows[mid]!.h < top) lo = mid + 1;
		else hi = mid;
	}
	let end = lo;
	while (end < rows.length && rows[end]!.y <= bottom) end++;
	return [lo, end];
}
