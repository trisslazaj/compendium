import type { ClipRelated, ClipView } from "../../../shared/rpc";
import { excerptOf } from "../../../shared/excerpt";
import "./related.css";

// Notes related to each other (docs/SPEC.md, "Commonplace", Related notes), as the window names and
// draws them: what a related note is called on a chip or a row, and the small mark that stands for
// a relation wherever one is shown.

/** What an entry's text is called in the list, after its work. The work page labels them the same. */
export const ENTRY_LABEL = { entry_note: "Your take", entry_why: "What it changed" } as const;

/** A note as another note's chip shows it: the same shape the core sends in ClipView.related. */
export const asRelated = (clip: ClipView): ClipRelated => ({
	id: clip.id,
	source: clip.source,
	excerpt: excerptOf(clip.body),
	image: clip.image?.url ?? null,
	workTitle: clip.works[0]?.title ?? null,
});

/** A related note's name: its first words, or what it is when it has none. */
export const relatedTitle = (r: ClipRelated) => r.excerpt || "A picture";

/** What tells it apart from another that starts the same: "Your take · Dune", "Dune", or nothing. */
export const relatedMeta = (r: ClipRelated) => [r.source === "clip" ? null : ENTRY_LABEL[r.source], r.workTitle].filter(Boolean).join(" · ");

/** Two notes and the line between them. */
export const RelatedGlyph = () => (
	<svg className="rel-glyph" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
		<circle cx="3.2" cy="10.8" r="1.9" />
		<circle cx="10.8" cy="3.2" r="1.9" />
		<path d="m4.7 9.3 4.6-4.6" />
	</svg>
);

/** The whole map in three notes: "show this where it sits among the others". */
export const MapGlyph = () => (
	<svg className="rel-glyph" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
		<circle cx="3" cy="3.8" r="1.7" />
		<circle cx="11" cy="3.4" r="1.7" />
		<circle cx="7.4" cy="10.8" r="1.7" />
		<path d="M4.7 3.7 9.3 3.5M3.9 5.3l2.6 4.1M10.2 5 8.3 9.3" />
	</svg>
);

/**
 * Under a note in the list: the notes it's related to, each by its first words. A click goes to that
 * note (in the list if it's there, else on the map); pointing at one shows which note it is. Past
 * three, the rest are a count that opens the note on the map.
 */
export function RelatedLines({
	clip,
	onJump,
	onPeek,
	onMap,
	max = 3,
}: {
	clip: ClipView;
	onJump: (id: string) => void;
	onPeek?: (id: string | null) => void;
	onMap?: (clip: ClipView) => void;
	max?: number;
}) {
	if (clip.related.length === 0) return null;
	const shown = clip.related.slice(0, max);
	const more = clip.related.length - shown.length;
	return (
		<div className="clip-rel" role="group" aria-label="Related notes">
			{shown.map((r) => (
				<button
					key={r.id}
					type="button"
					className="clip-rel-row"
					title={`Related${relatedMeta(r) ? ` · ${relatedMeta(r)}` : ""}\nGo to this note`}
					onPointerEnter={() => onPeek?.(r.id)}
					onPointerLeave={() => onPeek?.(null)}
					onClick={(e) => {
						e.stopPropagation();
						onPeek?.(null);
						onJump(r.id);
					}}
				>
					<RelatedGlyph />
					<span>{r.workTitle && <small>{r.workTitle} · </small>}{relatedTitle(r)}</span>
				</button>
			))}
			{more > 0 && onMap && (
				<button
					type="button"
					className="clip-rel-row more"
					title="Show them on the map"
					onClick={(e) => {
						e.stopPropagation();
						onMap(clip);
					}}
				>
					<MapGlyph />
					<span>and {more} more</span>
				</button>
			)}
		</div>
	);
}
