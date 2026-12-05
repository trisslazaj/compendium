// Pure helpers for the Commonplace (no React, no DOM), so they're unit-tested in
// tests/clips-ui.test.ts: the @ that attaches a work, the list's sections, and how a note reads.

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

// --- the list's sections -----------------------------------------------------------------------

/**
 * Splits a list into runs of neighbours that share a label (the list is newest first, and the label
 * is each note's date as the margin words it: "Today", "Last week"). Each run gets a key that stays
 * the same when notes are added to it, so React keeps its section.
 */
export function groupRuns<T>(items: readonly T[], labelOf: (item: T) => string): { key: string; label: string; items: T[] }[] {
	const runs: { key: string; label: string; items: T[] }[] = [];
	const seen = new Map<string, number>();
	for (const item of items) {
		const label = labelOf(item);
		const last = runs[runs.length - 1];
		if (last && last.label === label) {
			last.items.push(item);
			continue;
		}
		const n = seen.get(label) ?? 0;
		seen.set(label, n + 1);
		runs.push({ key: n ? `${label}#${n}` : label, label, items: [item] });
	}
	return runs;
}

// --- how a note reads --------------------------------------------------------------------------

/** Tallest a picture is drawn in the list, as a multiple of its width; a taller one (a webtoon strip) is cropped from the top. */
export const MAX_PICTURE_RATIO = 1.6;

/** "https://www.example.com/a/long/path?x=1" → "example.com/a/long/pa…": how a link reads in a note. */
export function shortUrl(url: string, max = 42): string {
	const bare = url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
	return bare.length > max ? `${bare.slice(0, max - 1)}…` : bare;
}
