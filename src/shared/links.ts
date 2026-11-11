// Links in a note's words (docs/SPEC.md, "Commonplace"). A URL stays plain text in the data; the
// window draws it as a link, and the core opens it only when it's really in that note's words
// (openClipLink in src/core/clips.ts). Both read links with this one function, so they agree.

/** A run of a note's text: plain words, or a link to open. */
export type TextPart = { text: string } | { url: string };

// http:// or https:// and everything up to a space or a character that can't be in a pasted URL.
const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;

/**
 * Trims what a sentence left on the end of a URL: "(see https://x.com/a)." → "https://x.com/a".
 * A closing bracket stays when the URL opened one itself (Wikipedia's "Dune_(novel)").
 */
function trimEnd(url: string): string {
	let u = url;
	for (;;) {
		const last = u.charAt(u.length - 1);
		if (/[.,;:!?*]/.test(last)) u = u.slice(0, -1);
		else if (last === ")" && count(u, "(") < count(u, ")")) u = u.slice(0, -1);
		else if (last === "]" && count(u, "[") < count(u, "]")) u = u.slice(0, -1);
		else return u;
	}
}

const count = (s: string, ch: string) => s.split(ch).length - 1;

/** Splits text into plain runs and links, in order. Joining every part's text or url gives the text back. */
export function splitLinks(text: string): TextPart[] {
	const parts: TextPart[] = [];
	let at = 0;
	for (const m of text.matchAll(URL_RE)) {
		const url = trimEnd(m[0]);
		// "https://" alone isn't a link.
		if (url.length <= url.indexOf("//") + 2) continue;
		const start = m.index;
		if (start > at) parts.push({ text: text.slice(at, start) });
		parts.push({ url });
		at = start + url.length;
	}
	if (at < text.length) parts.push({ text: text.slice(at) });
	return parts;
}

/** Every link in the text, in order. */
export const findLinks = (text: string): string[] => splitLinks(text).flatMap((p) => ("url" in p ? [p.url] : []));
