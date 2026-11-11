import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Kind } from "../../../shared/rpc";
import { kindLabel } from "../../lib/kinds";
import { api } from "../../rpc";
import { useSourceSearch } from "../FindOnSources";
import type { TitleRow } from "./rows";

// Plain text in the ⌘K bar is a search, and a search never changes anything: your library answers
// at once, the sources after 250 ms of quiet, and ↩ opens what's picked (its work page, or the
// catalogue page, whose buttons add it). Adding is a command: "add blood meridian".

export interface ParsedQuery {
	text: string;
	/** null means every kind. */
	kinds: Kind[] | null;
	/** The kind a prefix narrowed it to, for the mode chip ("Search · Manga"); null for every kind. */
	label: string | null;
}

/**
 * Splits a search into its text and the kind a prefix names ("mg: berserk" is manga only). Prefixes
 * are your palette_prefixes setting, from the core. The whole run of letters before the colon is the
 * prefix, so "mg:" is manga, never "m:" (movies) followed by "g": the longest prefix wins.
 */
export function parsePaletteQuery(q: string, prefixes: Record<string, Kind>): ParsedQuery {
	const start = q.trimStart();
	const m = /^([a-z]{1,3}):\s*/i.exec(start);
	const kind = m ? prefixes[m[1]!.toLowerCase()] : undefined;
	if (m && kind) return { text: start.slice(m[0].length).trim(), kinds: [kind], label: kindLabel(kind) };
	return { text: q.trim(), kinds: null, label: null };
}

/** Results for a plain search: your library first, then each source, as rows. Nothing runs while `enabled` is false. */
export function useSearch(q: string, prefixes: Record<string, Kind>, enabled: boolean) {
	const parsed = parsePaletteQuery(q, prefixes);
	const { text, kinds } = parsed;
	const lib = useQuery({
		queryKey: ["palette", "library", text],
		queryFn: () => api.searchLibrary({ q: text }),
		enabled: enabled && Boolean(text),
		placeholderData: keepPreviousData,
	});
	const sources = useSourceSearch(enabled ? text : "", kinds, { delay: 250 });

	const rows: TitleRow[] = [];
	if (enabled && text) {
		for (const card of (lib.data ?? []).filter((c) => !kinds || kinds.includes(c.kind)).slice(0, 5)) rows.push({ type: "card", group: "In Your Library", card });
		for (const g of sources.groups) for (const hit of g.hits.slice(0, 6)) rows.push({ type: "hit", group: g.name, hit });
	}
	return { parsed, rows, sources, failed: sources.groups.filter((g) => g.error) };
}
