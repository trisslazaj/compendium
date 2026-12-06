// What the three columns under the Tiers scale are made from (routes/tiers/Digest.tsx): how you
// rate each kind of thing beside how you rate everything, and a few of the things you wrote about
// what you rated. Plain functions over the cards the page already has, so they can be tested.

/** One kind of thing: how many you've rated, their average, and how far that is from your average of everything. Ratings are half-stars × 2. */
export interface MediumRow {
	kind: string;
	n: number;
	avg: number;
	lean: number;
}

/** A kind's average is shown from this many ratings: fewer is just those works' ratings. */
const MEDIUM_MIN = 3;

/**
 * Your average rating for each kind, highest first, and for everything. Kinds with fewer than
 * three ratings are left out, unless that would leave fewer than two rows.
 */
export function byMedium(cards: { kind: string; rating: number | null }[]): { overall: number | null; rows: MediumRow[] } {
	const rated = cards.filter((c) => c.rating !== null);
	if (!rated.length) return { overall: null, rows: [] };
	const overall = rated.reduce((sum, c) => sum + c.rating!, 0) / rated.length;
	const kinds = new Map<string, number[]>();
	for (const c of rated) kinds.set(c.kind, [...(kinds.get(c.kind) ?? []), c.rating!]);
	const all = [...kinds].map(([kind, rs]) => {
		const avg = rs.reduce((a, b) => a + b, 0) / rs.length;
		return { kind, n: rs.length, avg, lean: avg - overall };
	});
	const enough = all.filter((r) => r.n >= MEDIUM_MIN);
	const rows = (enough.length >= 2 ? enough : all).sort((a, b) => b.avg - a.avg || b.n - a.n || a.kind.localeCompare(b.kind));
	return { overall, rows };
}

function mix(text: string, seed: number): number {
	let h = seed >>> 0;
	for (const ch of text) h = (Math.imul(h ^ ch.charCodeAt(0), 2654435761) + 0x9e3779b9) >>> 0;
	return h;
}

/**
 * A few of the things you wrote, a different handful for each `seed` (the page passes the day, so
 * they change overnight and not while you look). Works with different ratings are taken first, so
 * the handful isn't all five-star praise.
 */
export function pickWords<T extends { entryId: string; said: string | null; rating: number | null }>(cards: T[], seed: number, n = 3): T[] {
	const shuffled = cards.filter((c) => c.said).sort((a, b) => mix(a.entryId, seed) - mix(b.entryId, seed) || a.entryId.localeCompare(b.entryId));
	const picked: T[] = [];
	const ratings = new Set<number | null>();
	for (const c of shuffled) {
		if (picked.length >= n) break;
		if (ratings.has(c.rating)) continue;
		ratings.add(c.rating);
		picked.push(c);
	}
	for (const c of shuffled) {
		if (picked.length >= n) break;
		if (!picked.includes(c)) picked.push(c);
	}
	return picked;
}
