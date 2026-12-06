// The wave drawn across the top of Stats and Tiers (components/Wave.tsx). It's loose on purpose,
// but it follows what's on the page: there's one line for each kind of thing in the set (the
// largest few), the kind decides how long the line's waves are (a movie's are long and slow, a
// game's shorter, a manga's shorter again), a kind with more works stands taller and darker, and
// the whole band is livelier for a big set than for a small one. So a year or a tier has its own
// water, and it settles into the next one's as you move.
//
// Everything here is plain numbers, so it can be tested without a canvas.

/** How many works of one kind there are in the set being drawn. */
export interface Share {
	kind: string;
	n: number;
}

/** One line of the wave: how many crests it has across the band, how tall it stands and how dark it's drawn (both 0 to 1). */
export interface Line {
	kind: string;
	crests: number;
	height: number;
	ink: number;
}

/** The most lines drawn at once: the largest kinds. More would be a tangle. */
export const LINES = 5;

/** The built-in kinds, from the longest waves to the shortest. A kind you made takes a place after them by its name. */
const ORDER = ["movie", "show", "game", "book", "manga", "anime", "album", "comic", "manhwa", "manhua", "light_novel", "web_novel"];

/** How many crests a kind's line has across the whole band. */
export function crestsOf(kind: string): number {
	let at = ORDER.indexOf(kind);
	if (at < 0) {
		let h = 0;
		for (const ch of kind) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
		at = ORDER.length + (h % 4);
	}
	return 1.15 + at * 0.62;
}

/** Where a kind's line starts in its cycle (0 to 1), so two lines never move in step. */
export function startOf(kind: string): number {
	let h = 7;
	for (const ch of kind) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
	return (h % 1000) / 1000;
}

/** How dark each line is drawn, from the largest kind down. */
const INK = [0.95, 0.6, 0.44, 0.32, 0.24];

/**
 * The lines for a set. `energy` is how big the set is beside the biggest one the page can show
 * (0 to 1): it scales every line, so a thin year is calm water.
 */
export function linesOf(shares: Share[], energy = 1): Line[] {
	const top = [...shares].filter((s) => s.n > 0).sort((a, b) => b.n - a.n || a.kind.localeCompare(b.kind)).slice(0, LINES);
	const most = top[0]?.n ?? 1;
	const lively = 0.3 + 0.7 * Math.sqrt(Math.max(0, Math.min(1, energy)));
	return top.map((s, i) => ({
		kind: s.kind,
		crests: crestsOf(s.kind),
		height: lively * (0.28 + 0.72 * Math.sqrt(s.n / most)),
		ink: INK[i]!,
	}));
}

/** How far the waves travel in a second, as a share of the band's width. Slow: this is background. */
const DRIFT = 0.016;

/**
 * A line's height at `x` (0 at the left edge, 1 at the right) after `t` seconds, from -1 to 1.
 * Two waves added, the second shorter and going the other way, so the line never repeats exactly;
 * both are held to nothing at the two ends, so the band starts and ends as a flat line.
 */
export function heightAt(crests: number, start: number, x: number, t: number): number {
	const ends = Math.sin(Math.PI * Math.max(0, Math.min(1, x))) ** 0.7;
	const turn = Math.PI * 2;
	const long = Math.sin(turn * (crests * (x - DRIFT * t) + start));
	const short = Math.sin(turn * (crests * 2.3 * (x + DRIFT * 0.45 * t) + start * 3));
	return (ends * (long + 0.3 * short)) / 1.3;
}

/** The kinds of a list of works and how many of each, in the order they first appear. */
export function sharesOf(works: { kind: string }[]): Share[] {
	const out = new Map<string, number>();
	for (const w of works) out.set(w.kind, (out.get(w.kind) ?? 0) + 1);
	return [...out].map(([kind, n]) => ({ kind, n }));
}
