// Tiers at a glance (routes/Tiers.tsx): every tier is a band of small covers, and the covers are
// as tall as they can be while the whole list still fits the window. This file is the arithmetic:
// how a band's covers break into rows at a given cover height, and the tallest height that fits.
// It knows nothing about the DOM, so it is tested on its own (tests/tierFit.test.ts).

/** One cover in a band. */
export interface FitItem {
	/** Width ÷ height: 2/3 for a poster, 1 for a square cover. */
	aspect: number;
	/** The first cover of a medium group. */
	groupStart: boolean;
}

/** Sizes in px. The page applies the same numbers, so what is summed here is what is drawn. */
export interface FitSpec {
	/** Between two covers in a row. */
	gap: number;
	/** Between two medium groups that share a row. */
	groupGap: number;
	/** Between the rows of one band. */
	rowGap: number;
	/** A band's height besides its covers: its padding and the line over it. */
	bandChrome: number;
	/** The least room a band's covers are counted as taking: its label needs that much beside them. */
	bandMin: number;
	/** The shortest and tallest cover tried. */
	min: number;
	max: number;
}

/** A cover's place in its row. */
export interface Placed {
	/** Its index in the band's items. */
	index: number;
	width: number;
	/** The space to its left: none at the start of a row. */
	gapBefore: number;
	/** Its left edge in the row. */
	x: number;
}

/**
 * Cover heights go in steps of 3, so a 2:3 cover is a whole number of px wide and the height the
 * cover component works back from that width (width × 1.5) is this height again.
 */
const STEP = 3;

/** The rows a band's covers make, `height` px tall, in a band `width` px wide. */
export function bandRows(items: FitItem[], width: number, height: number, spec: FitSpec): Placed[][] {
	const rows: Placed[][] = [];
	let row: Placed[] = [];
	let x = 0;
	items.forEach((item, index) => {
		const w = Math.round(height * item.aspect);
		let gapBefore = row.length === 0 ? 0 : item.groupStart ? spec.groupGap : spec.gap;
		// A cover that doesn't fit starts the next row. A row always takes at least one.
		if (row.length > 0 && x + gapBefore + w > width) {
			rows.push(row);
			row = [];
			x = 0;
			gapBefore = 0;
		}
		row.push({ index, width: w, gapBefore, x: x + gapBefore });
		x += gapBefore + w;
	});
	if (row.length) rows.push(row);
	return rows;
}

/** How tall the whole list is with covers `height` px tall. */
export function listHeight(bands: FitItem[][], width: number, height: number, spec: FitSpec): number {
	let total = 0;
	for (const band of bands) {
		const rows = Math.max(1, bandRows(band, width, height, spec).length);
		total += Math.max(spec.bandMin, rows * height + (rows - 1) * spec.rowGap) + spec.bandChrome;
	}
	return total;
}

/**
 * The tallest cover height at which every band fits in `room` px, from spec.max down to spec.min.
 * When even the smallest doesn't fit, it's the smallest, and the page scrolls.
 */
export function fitCoverHeight(bands: FitItem[][], width: number, room: number, spec: FitSpec): number {
	const top = spec.max - (spec.max % STEP);
	const bottom = Math.ceil(spec.min / STEP) * STEP;
	// Taller covers are wider, so there are fewer to a row and never fewer rows: the first height
	// that fits on the way down is the tallest that does.
	for (let h = top; h > bottom; h -= STEP) {
		if (listHeight(bands, width, h, spec) <= room) return h;
	}
	return bottom;
}
