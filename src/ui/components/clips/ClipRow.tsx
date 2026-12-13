import { memo, type PointerEvent as ReactPointerEvent } from "react";
import type { ClipView, ClipWork } from "../../../shared/rpc";
import { clipImageSrc } from "../../lib/clips";
import { isSquare } from "../../lib/kinds";
import { openThread } from "../Thread";
import { Cover } from "../Cover";
import { ClipText } from "./ClipText";
import { XIcon } from "./Composer";
import { MAX_PICTURE_RATIO } from "./layout";
import { ENTRY_LABEL, MapGlyph, RelatedGlyph, RelatedLines } from "./related";

// One note in the Commonplace's list: its picture at its own shape, its words in the serif, then one
// quiet line with the works it's attached to (tiny cover, title, where you were) and, for an entry's
// note or "what it changed", which of the two it is. Under that, the notes it's related to, each by
// its first words; a click goes to that note. There's no box around it and no date on it: the list
// is a page, and the date is in the margin (NoteList.tsx).
//
// Pointing at a note shows what can be done with it, at its right: show it on the map, relate it to
// another note (a click, then a click on the other note; or drag from the button to it), delete it.
// A click on a note of yours edits it in place; an entry's text opens its work.

export { ENTRY_LABEL };

export const ClipRow = memo(function ClipRow({
	clip,
	onEdit,
	onOpenWork,
	onPicture,
	onDelete,
	onLink,
	onRelated,
	onRelate,
	onJump,
	onPeek,
}: {
	clip: ClipView;
	/** Click on a note of yours: edit it in place. */
	onEdit: (clip: ClipView) => void;
	onOpenWork: (workId: string) => void;
	onPicture: (image: NonNullable<ClipView["image"]>) => void;
	onDelete: (clip: ClipView) => void;
	onLink: (clipId: string, url: string) => void;
	/** Show this note on the map, among the ones it's related to. */
	onRelated: (clip: ClipView) => void;
	/** Start relating this note to another: pressed on its button (with the pointer event), or chosen from the keyboard (null). */
	onRelate: (clip: ClipView, e: ReactPointerEvent | null) => void;
	/** Click on one of the notes it's related to: go to that note. */
	onJump: (id: string) => void;
	/** Pointing at one of them: show which note it is (null when the pointer leaves). */
	onPeek: (id: string | null) => void;
}) {
	const own = clip.source === "clip";
	const activate = () => {
		// A drag that selected some words is a selection, not a click.
		if (window.getSelection()?.toString()) return;
		if (own) onEdit(clip);
		else if (clip.works[0]) onOpenWork(clip.works[0].workId);
	};
	const image = clip.image;
	const cropped = image ? image.height / image.width > MAX_PICTURE_RATIO : false;
	const works = clip.works.slice(0, 3);
	// "What it changed" is said; an entry's take is just your words, like a note.
	const label = clip.source === "entry_why" ? ENTRY_LABEL.entry_why : null;

	return (
		<article
			className={`clip${own ? "" : " from-entry"}${clip.source === "entry_why" ? " why" : ""}`}
			tabIndex={0}
			// Not role="button": it holds buttons of its own (the picture, the works, what it offers). ↩ edits it.
			aria-description={own ? "Return edits the note" : `Return opens ${clip.works[0]?.title ?? "the work"}`}
			title={own ? undefined : "Edit it on the work page"}
			onClick={activate}
			onKeyDown={(e) => {
				if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
				e.preventDefault();
				activate();
			}}
		>
			{image && (
				<button
					type="button"
					className={`clip-pic${cropped ? " cropped" : ""}`}
					style={{ aspectRatio: `${image.width} / ${Math.min(image.height, image.width * MAX_PICTURE_RATIO)}` }}
					aria-label="Show the picture large"
					onClick={(e) => {
						e.stopPropagation();
						onPicture(image);
					}}
				>
					<img src={clipImageSrc(image)} alt="" loading="lazy" decoding="async" draggable={false} />
				</button>
			)}
			{clip.body && <ClipText text={clip.body} lines={14} className="clip-body serif" onLink={(url) => onLink(clip.id, url)} />}
			<footer className="clip-foot">
				{works.map((w) => (
					<WorkLine key={w.workId} work={w} onOpen={onOpenWork} />
				))}
				{clip.works.length > works.length && <span className="clip-more-works">+{clip.works.length - works.length} more</span>}
				{label && <span className="clip-label">{label}</span>}
				<button
					type="button"
					className={"thread-link clip-follow" + (clip.related.length ? " connected" : "")}
					onClick={(e) => {
						e.stopPropagation();
						openThread(clip.id);
					}}
				>
					{clip.related.length ? "Follow thread ↗" : "Thread ↗"}
				</button>
			</footer>
			<RelatedLines clip={clip} onJump={onJump} onPeek={onPeek} onMap={onRelated} />

			<div className="clip-acts">
				{own && <button type="button" className="clip-act" aria-label="Edit this note" title="Edit this note" onClick={(e) => {e.stopPropagation(); onEdit(clip);}}>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
						<path d="M2 14l.7-3.5L11 2.2a1.8 1.8 0 0 1 2.8 2.8l-8.3 8.3zM9.5 3.8l2.7 2.7"/>
					</svg>
				</button>}
				{clip.related.length > 0 && (
					<button
						type="button"
						className="clip-act"
						title="Show on the map"
						aria-label="Show on the map"
						onClick={(e) => {
							e.stopPropagation();
							onRelated(clip);
						}}
					>
						<MapGlyph />
					</button>
				)}
				<button
					type="button"
					className="clip-act relate"
					title="Relate to another note"
					aria-label="Relate to another note"
					onPointerDown={(e) => {
						if (e.button === 0) onRelate(clip, e);
					}}
					onClick={(e) => {
						e.stopPropagation();
						// From the keyboard there was no press.
						if (e.detail === 0) onRelate(clip, null);
					}}
				>
					<RelatedGlyph />
				</button>
				{own && (
					<button
						type="button"
						className="clip-act delete"
						title="Delete"
						aria-label="Delete note"
						onClick={(e) => {
							e.stopPropagation();
							onDelete(clip);
						}}
					>
						<XIcon />
					</button>
				)}
			</div>
		</article>
	);
});

/** A work a note is attached to: its tiny cover, its title, and where you were in it. Opens the work. */
export function WorkLine({ work, onOpen }: { work: ClipWork; onOpen: (workId: string) => void }) {
	return (
		<button
			type="button"
			className="clip-work"
			title={`Open ${work.title}`}
			onClick={(e) => {
				e.stopPropagation();
				onOpen(work.workId);
			}}
		>
			<Cover title={work.title} kind={work.kind} src={work.thumb} width={isSquare(work.kind) ? 18 : 14} className="flat" />
			<span className="clip-work-title">{work.title}</span>
			{work.positionText && <span className="clip-work-pos">{work.positionText}</span>}
		</button>
	);
}
