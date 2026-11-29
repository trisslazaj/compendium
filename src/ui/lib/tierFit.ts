// The Tiers wall (routes/Tiers.tsx): every rated work on one wall, and a cover's size is its
// rating. Five stars are the biggest; each half star down is a step smaller. The steps are as big
// as they can be while the whole wall still fits the window. This file is the arithmetic: how big
// a cover is at each rating, how a tier's covers break into rows, and the biggest wall that fits.
// It knows nothing about the DOM, so it is tested on its own (tests/tierFit.test.ts).
//
// Every cover takes one column, as wide as a poster of its tier. A poster (2:3) fills the row's
// height; a square cover (an album) is as wide and sits at the bottom of the row.

/** Ratings are half stars: 10 is five stars, 1 is half a star. */
const TOP = 10;

/** Completed but unrated works sit at the bottom, the size of three stars: not a verdict, just a size. */
const UNRATED_AS = 6;

/** A last row holding no more than this share of a full row is a straggler (see `tighten`). */
const STRAGGLER = 0.2;
/** How many more covers to a row a tier may take to pull its stragglers in: up to 15% more. */
const TIGHTEN = 1.15;

/** Sizes in px. */
export interface WallSpec {
	/** Each half star down, a cover is about this much of the width of the one above. */
	ratio: number;
	/** A five-star cover's width is tried from `maxWidth` down to `minBase`. */
	maxWidth: number;
	minBase: number;
	/** No cover is aimed narrower than this, however low its rating. */
	minWidth: number;
	/** Between one tier's last row and the next tier's first. */
	tierGap: number;
}

/** How one rating's covers are drawn. */
export interface TierSize {
	/** A cover's width. */
	width: number;
	/** The row's height: a poster's, 1.5 times the width. */
	height: number;
	/** Between two covers, and between two rows. */
	gap: number;
	/** How many covers fill a row. */
	cols: number;
}

/** A cover's place in its row. */
export interface Placed {
	/** Its index in the tier's covers. */
	index: number;
	width: number;
	/** The space to its left: none at the start of a row. */
	gapBefore: number;
	/** Its left edge in the row. */
	x: number;
}

/** One tier going onto the wall: its rating (null: unrated) and how many covers it has. */
export interface WallTier {
	rating: number | null;
	count: number;
}

/** The space between covers grows with them: 3 px among the smallest, about 8% of a cover's width. */
const gapFor = (width: number) => Math.max(3, Math.round(width * 0.08));

/**
 * The size of a cover at every rating, indexed by rating (1 to 10), when a five-star cover is
 * about `base` px wide on a wall `width` px wide.
 *
 * Each rating aims at `ratio` times the width the rating above was actually drawn at, so the steps
 * stay even whatever happens above. From that aim the size is nudged so a whole number of covers
 * fills a row exactly, and it is always at least a px narrower than the one above, so two tiers
 * never come out the same size. Given the `tiers` going on the wall, a tier whose last row would
 * hold only a straggler or two is drawn a little smaller when that saves the row.
 */
export function tierSizes(base: number, width: number, spec: WallSpec, tiers: WallTier[] = []): TierSize[] {
	const sizes: TierSize[] = [];
	let above = Infinity;
	for (let rating = TOP; rating >= 1; rating--) {
		const aim = rating === TOP ? base : Math.max(spec.minWidth, above * spec.ratio);
		const gap = gapFor(aim);
		/** The size at which `cols` covers, with their gaps, fill the row. */
		const sizeAt = (cols: number): TierSize => {
			const w = Math.max(1, Math.floor((width - (cols - 1) * gap) / cols));
			return { width: w, height: Math.round(w * 1.5), gap, cols };
		};
		let cols = Math.max(1, Math.floor((width + gap) / (aim + gap)));
		while (sizeAt(cols).width >= above && sizeAt(cols).width > 1) cols++;
		const mine = tiers.find((t) => t.rating === rating);
		if (mine) cols = tighten(mine.count, cols);
		sizes[rating] = sizeAt(cols);
		above = sizes[rating]!.width;
	}
	return sizes;
}

/**
 * A last row with only a cover or two in it costs the wall a whole row of height. When a few more
 * covers to a row bring the tier into one row fewer, that's how many it gets.
 */
function tighten(count: number, cols: number): number {
	const rows = Math.ceil(count / cols);
	if (rows < 2) return cols;
	const inLast = count - (rows - 1) * cols;
	if (inLast > Math.max(1, Math.floor(cols * STRAGGLER))) return cols;
	for (let more = cols + 1; more <= Math.ceil(cols * TIGHTEN); more++) {
		if (Math.ceil(count / more) < rows) return more;
	}
	return cols;
}

/** The size a tier is drawn at. */
export const sizeOf = (sizes: TierSize[], rating: number | null): TierSize => sizes[rating ?? UNRATED_AS] ?? sizes[1]!;

/**
 * The rows `count` covers make at a size. A full row runs edge to edge (the few px left over by
 * whole-px widths go into its gaps, left to right), so the wall has straight sides; a last row
 * that isn't full keeps the plain gap and stops where it stops.
 */
export function tierRows(count: number, width: number, size: TierSize): Placed[][] {
	const rows: Placed[][] = [];
	const spare = Math.max(0, width - (size.cols * size.width + (size.cols - 1) * size.gap));
	for (let from = 0; from < count; from += size.cols) {
		const n = Math.min(size.cols, count - from);
		const full = n === size.cols && n > 1;
		const row: Placed[] = [];
		let x = 0;
		for (let i = 0; i < n; i++) {
			// A full row's gaps share the spare px: each takes its part, the first few one more.
			const extra = full && i > 0 ? Math.floor(spare / (n - 1)) + (i <= spare % (n - 1) ? 1 : 0) : 0;
			const gapBefore = i === 0 ? 0 : size.gap + extra;
			row.push({ index: from + i, width: size.width, gapBefore, x: x + gapBefore });
			x += gapBefore + size.width;
		}
		rows.push(row);
	}
	return rows;
}

/** How tall the whole wall is with those sizes. */
export function wallHeight(tiers: WallTier[], sizes: TierSize[], spec: WallSpec): number {
	let total = 0;
	tiers.forEach((tier, i) => {
		const size = sizeOf(sizes, tier.rating);
		const rows = Math.max(1, Math.ceil(tier.count / size.cols));
		total += rows * size.height + (rows - 1) * size.gap + (i > 0 ? spec.tierGap : 0);
	});
	return total;
}

/**
 * The biggest wall that fits in `room` px of height: the sizes for the widest five-star cover,
 * from spec.maxWidth down, at which every tier is in view. When even spec.minBase doesn't fit,
 * it's that, and the page scrolls.
 */
export function fitWall(tiers: WallTier[], width: number, room: number, spec: WallSpec): TierSize[] {
	for (let base = spec.maxWidth; base > spec.minBase; base--) {
		const sizes = tierSizes(base, width, spec, tiers);
		if (wallHeight(tiers, sizes, spec) <= room) return sizes;
	}
	return tierSizes(spec.minBase, width, spec, tiers);
}
