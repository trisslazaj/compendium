import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ClipRelated } from "../../../shared/rpc";
import { api } from "../../rpc";
import { clipImageSrc } from "../../lib/clips";
import { asRelated, relatedMeta, relatedTitle } from "./related";

// "Relate to…": a small list for choosing another note, by its words. It has its own field, since a
// note has no title to type after a sign the way @ takes a work's: with nothing typed it offers your
// newest notes, and typing searches them (the list's own search). ↑ ↓ and ↩ pick, Esc closes.

const ROWS = 6;

export function NotePicker({
	exclude,
	onPick,
	onClose,
}: {
	/** Notes that can't be picked: the note itself and the ones it's already related to. */
	exclude: string[];
	onPick: (note: ClipRelated) => void;
	onClose: () => void;
}) {
	const [q, setQ] = useState("");
	const [query, setQuery] = useState("");
	const [hot, setHot] = useState(0);
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => {
		const t = setTimeout(() => setQuery(q.trim()), 120);
		return () => clearTimeout(t);
	}, [q]);
	useEffect(() => field.current?.focus({ preventScroll: true }), []);

	// Keyed under "clips", so a note made or changed meanwhile shows here too. A few more than are
	// shown, so leaving out the excluded ones still fills the list.
	const found = useQuery({
		queryKey: ["clips", "pick", query],
		queryFn: () => api.listClips({ query: query || null, limit: ROWS + Math.min(exclude.length, 40) }),
		placeholderData: keepPreviousData,
		staleTime: 10_000,
	});
	const notes = (found.data?.items ?? []).filter((n) => !exclude.includes(n.id)).slice(0, ROWS);
	useEffect(() => setHot(0), [query]);

	return (
		<div className="picker note-picker" role="dialog" aria-label="Relate to a note" onMouseDown={(e) => e.target !== field.current && e.preventDefault()} onClick={(e) => e.stopPropagation()}>
			<input
				ref={field}
				value={q}
				onChange={(e) => setQ(e.target.value)}
				onBlur={onClose}
				onKeyDown={(e) => {
					if (e.nativeEvent.isComposing) return;
					if (e.key === "ArrowDown" || e.key === "ArrowUp") {
						if (notes.length) setHot((h) => (e.key === "ArrowDown" ? (h + 1) % notes.length : (h - 1 + notes.length) % notes.length));
					} else if (e.key === "Enter") {
						if (notes[hot]) onPick(asRelated(notes[hot]!));
					} else if (e.key === "Escape") {
						onClose();
					} else return;
					e.preventDefault();
					e.stopPropagation();
				}}
				placeholder="Find a note to relate…"
				aria-label="Find a note to relate"
				autoComplete="off"
				spellCheck={false}
			/>
			{notes.length === 0 ? (
				<div className="picker-none">{found.isLoading ? "Looking…" : query ? `No other note says “${query}”.` : "No other notes yet."}</div>
			) : (
				notes.map((n, i) => {
					const r = asRelated(n);
					return (
						<button key={n.id} type="button" role="option" aria-selected={i === hot} className={`picker-row${i === hot ? " hot" : ""}`} onMouseEnter={() => setHot(i)} onClick={() => onPick(r)}>
							{r.image && <img className="picker-pic" src={clipImageSrc({ url: r.image })} alt="" draggable={false} />}
							<span className="picker-text">
								<span className="picker-title">{relatedTitle(r)}</span>
								{relatedMeta(r) && <span className="picker-meta">{relatedMeta(r)}</span>}
							</span>
						</button>
					);
				})
			)}
		</div>
	);
}
