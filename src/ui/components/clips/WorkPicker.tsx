import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { EntryCard, LibraryQuery } from "../../../shared/rpc";
import { api } from "../../rpc";
import { Cover } from "../Cover";
import { kindYear } from "../../lib/format";
import { isSquare, kindLabel } from "../../lib/kinds";

// The small list that opens under a composer when you type @: works in your library by title
// (the library's own search). ↑ ↓ and ↩ (or Tab) pick, Esc dismisses; the composer owns the keys.

/** The Library's default query: the sidebar count already has it cached, newest first. */
const RECENT: LibraryQuery = { status: "all", group: null, kind: null, q: "", sort: "updated" };
const ROWS = 6;

/** What @query finds: recently touched works for a bare @, else a title search. Works already attached are left out. */
export function usePickerResults(query: string | null, exclude: string[]): { cards: EntryCard[]; loading: boolean } {
	const q = query?.trim() ?? "";
	const recent = useQuery({ queryKey: ["library", RECENT], queryFn: () => api.listLibrary(RECENT), enabled: query !== null && !q });
	// Keyed under "library", so a title or cover change refreshes it with everything else.
	const search = useQuery({
		queryKey: ["library", "pick", q],
		queryFn: () => api.searchLibrary({ q }),
		enabled: query !== null && q.length > 0,
		placeholderData: keepPreviousData,
		staleTime: 10_000,
	});
	if (query === null) return { cards: [], loading: false };
	const list = q ? (search.data ?? []) : (recent.data?.cards ?? []);
	return { cards: list.filter((c) => !exclude.includes(c.workId)).slice(0, ROWS), loading: q ? search.isFetching && !search.data : recent.isLoading };
}

export function WorkPicker({
	cards,
	query,
	loading,
	hot,
	onHot,
	onPick,
}: {
	cards: EntryCard[];
	query: string;
	loading: boolean;
	hot: number;
	onHot: (i: number) => void;
	onPick: (card: EntryCard) => void;
}) {
	return (
		<div className="picker" role="listbox" aria-label="Attach a work" onMouseDown={(e) => e.preventDefault()}>
			{cards.length === 0 ? (
				<div className="picker-none">{loading ? "Looking…" : query.trim() ? `Nothing called “${query.trim()}” in your library.` : "Type a title."}</div>
			) : (
				cards.map((c, i) => (
					<button
						key={c.workId}
						type="button"
						role="option"
						aria-selected={i === hot}
						className={`picker-row${i === hot ? " hot" : ""}`}
						onMouseEnter={() => onHot(i)}
						onClick={() => onPick(c)}
					>
						<Cover title={c.title} kind={c.kind} src={c.thumb} width={isSquare(c.kind) ? 22 : 18} className="flat" />
						<span className="picker-title">{c.title}</span>
						<span className="picker-meta">{c.progressLabel ? `${kindLabel(c.kind)} · ${c.progressLabel}` : kindYear(c.kind, c.year)}</span>
					</button>
				))
			)}
		</div>
	);
}
