import type { ClipRelated, ClipView } from "../../../shared/rpc";
import { excerptOf } from "../../../shared/excerpt";
import "./related.css";

// Notes related to each other (docs/SPEC.md, "Commonplace", Related notes), as the window names and
// draws them: what a related note is called on a chip or a row, and the small mark that stands for
// a relation wherever one is shown.

/** What an entry's text is called on the wall, in the footer. The work page labels them the same. */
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
