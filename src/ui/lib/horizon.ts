// The horizon behind Now, as numbers: a sun, and five lines of hills drawn from what you've finished.
// Each title is one rise, higher the better you rated it; the far line has the first things you
// finished and the near one the latest. Nothing says so on the page: it's only a background.

/** How many rises fit along one line before they blur. With more to show, neighbours share a rise. */
const RISES = 34;
/** Ratings are half stars, 2 to 10. Something unrated is a middling rise. */
const height = (rating: number | null) => Math.max(0, ((rating ?? 6) - 2) / 8) ** 1.7;

/** One line's hills: where along it (0 to 1), and how high (0 to 1). */
export function rises(finished: readonly (number | null)[], lines = 5): { at: number; up: number }[][] {
	return Array.from({ length: lines }, (_, line) => {
		const mine = finished.slice(Math.floor((line * finished.length) / lines), Math.floor(((line + 1) * finished.length) / lines)).map(height);
		const n = Math.min(mine.length, RISES);
		return Array.from({ length: n }, (_, i) => {
			const share = mine.slice(Math.floor((i * mine.length) / n), Math.floor(((i + 1) * mine.length) / n));
			return { at: (i + 0.5) / n, up: share.reduce((a, b) => a + b, 0) / share.length };
		});
	});
}

/** Where the sun stands. The banner's words stop short of it. */
export function sunAt(width: number, height: number): { x: number; y: number; r: number } {
	return { x: width * (width < 760 ? 0.83 : 0.765), y: height * 0.245, r: Math.max(0, Math.min(width * 0.17, height * 0.235, (width - 470) / 2.6)) };
}

const RINGS = [1.24, 1.52, 1.84, 2.2, 2.6, 3.04, 3.52, 4.04];
/** How far down the window each line sits, and how strongly it's drawn, far to near. */
const LINES = [
	{ down: 0.43, ink: 0.66 },
	{ down: 0.55, ink: 0.46 },
	{ down: 0.69, ink: 0.33 },
	{ down: 0.84, ink: 0.26 },
	{ down: 1, ink: 0.24 },
];

export interface HorizonView {
	sun: { x: number; y: number; r: number };
	rings: number[];
	/** Far to near, each a line of "x,y" points. */
	hills: { points: string; ink: number }[];
	/** The fine lines under each ridge repeat it, each a little further left and down. */
	echo: { count: number; x: number; y: number };
}

/** The whole picture for a window this size. The same library and size always give the same one. */
export function horizon(finished: readonly (number | null)[], width: number, height: number): HorizonView {
	let state = 101;
	for (const ch of "Compendium") state = Math.imul(state ^ ch.charCodeAt(0), 16777619);
	const random = () => ((state = Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
	const scale = Math.max(1.5, width / 620);
	const sun = sunAt(width, height);
	const land = rises(finished).map((line) => line.map((r) => ({ up: r.up, at: r.at + ((random() - 0.5) * 0.5) / line.length })));
	return {
		sun,
		rings: RINGS.map((k) => sun.r * k),
		echo: { count: 18, x: -1.6 * scale, y: 3.7 * scale },
		hills: LINES.map(({ down, ink }, n) => {
			const line = land[n]!;
			const phase = random() * 6;
			const points: string[] = [];
			for (let x = -60; x <= width + 90; x += 6) {
				const i = x / scale / 4;
				const k = x / width;
				let up = 0;
				for (const r of line) {
					const d = ((k - r.at) * line.length) / 0.74;
					if (Math.abs(d) < 3) up = Math.max(up, r.up * Math.exp((-d * d) / 1.15));
				}
				const roll = 13 * Math.cos(i / 16 + phase) + 2.2 * Math.sin(i / 3) + random() * 3;
				const y = height * down + scale * (roll - (n ? 27 : 34) * up) - height * 0.1 * Math.max(0, k - 0.5);
				points.push(`${x},${y.toFixed(1)}`);
			}
			return { points: points.join(" "), ink };
		}),
	};
}
