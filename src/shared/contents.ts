export type Part = { n: number; title: string };

/** Only trust explicit numbering. Front matter, part headings and missing chapters must never shift a bookmark. */
export function numberedChapters(lines: string[]): Part[] {
	const found = new Map<number, string>();
	for (const raw of lines) {
		const match = /^(?:(?:chapter|ch\.?)\s+)?(\d{1,5})[.:)\s–—-]+(.+)$/i.exec(raw.trim());
		if (!match) continue;
		const n = Number(match[1]);
		const title = match[2]!.trim().replace(/\s*\.{3,}\s*\d+$/, "");
		if (!n || !title || title.length > 300) continue;
		if (found.has(n) && found.get(n) !== title) return [];
		found.set(n, title);
	}
	return Array.from(found, ([n, title]) => ({ n, title })).sort((a, b) => a.n - b.n);
}

export function episodes(rows: { n: number | null; title: string | null }[]): Part[] {
	return rows.flatMap(({ n, title }) =>
		n && Number.isInteger(n) && n > 0 && typeof title === "string" && title.trim() && !/^(?:TBA|TBD)$/i.test(title.trim()) ? [{ n, title: title.trim() }] : [],
	);
}
