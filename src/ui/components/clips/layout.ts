// Pure helpers for the Commonplace (no React, no DOM), so they're unit-tested in
// tests/clips-ui.test.ts: the @ that attaches a work, the wall's columns, and how a note reads.

// --- @ attaches a work -----------------------------------------------------------------------

/** An @ being typed: where the @ is, and what follows it up to the caret. */
export interface AtQuery {
	start: number;
	query: string;
}

/** Longest @query the picker follows; past it, the @ is just text. */
const MAX_AT = 40;

/**
 * The @ the caret is in, if any: "the duel in @berserk vol" with the caret at the end gives
 * { start: 12, query: "berserk vol" }. Titles have spaces, so the query may too; a new line, a
 * leading space, two spaces in a row or an @ inside a word (an email address) end it.
 */
export function findAtQuery(text: string, caret: number): AtQuery | null {
	const before = text.slice(0, caret);
	const start = before.lastIndexOf("@");
	if (start < 0) return null;
	if (start > 0 && !/[\s(["'“‘]/.test(before.charAt(start - 1))) return null;
	const query = before.slice(start + 1);
	if (query.length > MAX_AT || query.includes("\n") || /^\s/.test(query) || /\s\s/.test(query)) return null;
	return { start, query };
}

/** The text with the @query (from the @ to the caret) taken out, and where the caret goes. */
export function removeAtQuery(text: string, at: AtQuery, caret: number): { text: string; caret: number } {
	let head = text.slice(0, at.start);
	let tail = text.slice(caret);
	// "a quote @berserk" → "a quote", not "a quote " with a dangling space; "x @y z" → "x z".
	if (/\s$/.test(head) && (tail === "" || /^\s/.test(tail))) head = head.replace(/[ \t]+$/, tail === "" ? "" : " ");
	if (/\s$/.test(head)) tail = tail.replace(/^[ \t]+/, "");
	return { text: head + tail, caret: head.length };
}

// --- the wall's columns ----------------------------------------------------------------------

export interface WallLayout {
	columns: number;
	columnWidth: number;
	/** Each card's top-left corner, in the order given. */
	places: { x: number; y: number }[];
	/** The tallest column, for the container's height. */
	height: number;
}

/**
 * A column masonry in reading order: each card goes in the shortest column so far (the leftmost on
 * a tie), so the newest are along the top. A card's place depends only on the cards before it, so a
 * page loaded at the bottom never moves what's above it.
 */
export function layoutWall(heights: number[], width: number, { minColumn = 250, gap = 18, maxColumns = 6 } = {}): WallLayout {
	const columns = Math.max(1, Math.min(maxColumns, Math.floor((width + gap) / (minColumn + gap))));
	const columnWidth = Math.max(0, Math.floor((width - gap * (columns - 1)) / columns));
	const tops = new Array<number>(columns).fill(0);
	const places = heights.map((h) => {
		let c = 0;
		for (let i = 1; i < columns; i++) if (tops[i]! < tops[c]! - 0.5) c = i;
		const place = { x: c * (columnWidth + gap), y: tops[c]! };
		tops[c]! += h + gap;
		return place;
	});
	const height = Math.max(0, ...tops.map((t) => t - gap));
	return { columns, columnWidth, places, height: places.length ? height : 0 };
}

// --- how a note reads --------------------------------------------------------------------------

/** A short note, alone or under a picture, reads larger: a line you'd underline. */
export const isShortNote = (body: string) => body.length > 0 && body.length <= 140 && body.split("\n").length <= 3;

/** Tallest a picture is drawn on the wall, as a multiple of its width; a taller one (a webtoon strip) is cropped from the top. */
export const MAX_PICTURE_RATIO = 1.6;

/** A picture's drawn height at this width: its own shape, up to MAX_PICTURE_RATIO. */
export const pictureHeight = (image: { width: number; height: number }, width: number) =>
	Math.round(width * Math.min(MAX_PICTURE_RATIO, image.height / Math.max(1, image.width)));

/**
 * A first guess at a card's height before it's measured (the wall measures every card before it
 * paints, so this only has to be near): picture, text lines at the card's width, footer.
 */
export function estimateCardHeight(card: { body: string; image: { width: number; height: number } | null; works: unknown[] }, width: number): number {
	const short = isShortNote(card.body);
	const size = short ? 18 : 15;
	const lineHeight = size * (short ? 1.4 : 1.5);
	const perLine = Math.max(10, Math.floor((width - 32) / (size * 0.5)));
	const lines = card.body ? card.body.split("\n").reduce((n, p) => n + Math.max(1, Math.ceil(p.length / perLine)), 0) : 0;
	const text = lines ? Math.min(lines, 14) * lineHeight + 14 : 0;
	const picture = card.image ? pictureHeight(card.image, width) : 0;
	const footer = 12 + Math.max(1, Math.min(3, card.works.length)) * 24;
	return Math.round(picture + text + footer);
}

/** "https://www.example.com/a/long/path?x=1" → "example.com/a/long/pa…": how a link reads in a note. */
export function shortUrl(url: string, max = 42): string {
	const bare = url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
	return bare.length > max ? `${bare.slice(0, max - 1)}…` : bare;
}
