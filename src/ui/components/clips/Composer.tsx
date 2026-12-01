import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import type { ClipRelated, ClipView, EntryCard, Kind } from "../../../shared/rpc";
import { useUiActions } from "../../state";
import { clipImageInput, clipImageSrc } from "../../lib/clips";
import { isSquare } from "../../lib/kinds";
import { Cover } from "../Cover";
import { findAtQuery, isShortNote, removeAtQuery } from "./layout";
import { NotePicker } from "./NotePicker";
import { RelatedGlyph, relatedMeta, relatedTitle } from "./related";
import type { ClipDraft } from "./useClipActions";
import { usePickerResults, WorkPicker } from "./WorkPicker";

// The one way a note is written, everywhere: plain borderless text that takes typing, pasted text,
// a pasted or dropped picture, and @ to attach works (each becomes a chip under the text). "Relate
// to…" points it at other notes, which become chips too; it's optional. No title, no type, no tags.
// Three shapes:
//   wall  the Commonplace's always-ready field: ⌘↩ or Save saves, and it clears for the next one
//   edit  a note being changed in place: ⌘↩ saves, Esc cancels; Delete, and remove the picture
//   line  the work page's one-line field: ↩ saves (⇧↩ for a new line), this work always attached,
//         and no "Relate to…" (a note made there can be related from the Commonplace)

/** A work attached in the composer: a note's own (ClipWork), or one just picked (with where its entry is now). */
export interface PickedWork {
	workId: string;
	title: string;
	kind: Kind;
	thumb: string | null;
	positionText: string | null;
}

/**
 * The note's picture: the one it has, or a new one as a data: URL. That's what the core takes, and
 * the window's Content-Security-Policy lets an <img> show data: (but not blob:) URLs.
 */
type Picture = { kind: "keep"; image: NonNullable<ClipView["image"]> } | { kind: "new"; data: string; width: number; height: number } | null;

export interface ComposerHandle {
	/** A picture dropped somewhere else on the page lands here. */
	addPicture: (file: File) => void;
	focus: () => void;
}

const MAX_BYTES = 15 * 1024 * 1024;

export function Composer({
	variant,
	initial,
	selfId,
	fixedWorkId,
	placeholder,
	autoFocus,
	onSave,
	onCancel,
	onDelete,
	ref,
}: {
	variant: "wall" | "edit" | "line";
	initial?: { body: string; works: PickedWork[]; image: ClipView["image"]; related?: ClipRelated[] };
	/** The note being changed, so it isn't offered to itself in "Relate to…". */
	selfId?: string;
	/** Always attached and not shown as a chip (the work page's own work). */
	fixedWorkId?: string;
	placeholder: string;
	autoFocus?: boolean;
	/** Resolves true once saved; wall and line then clear for the next note. */
	onSave: (draft: ClipDraft) => Promise<boolean>;
	onCancel?: () => void;
	onDelete?: () => void;
	ref?: Ref<ComposerHandle>;
}) {
	const { toast } = useUiActions();
	const field = useRef<HTMLTextAreaElement>(null);
	const [body, setBody] = useState(initial?.body ?? "");
	const [works, setWorks] = useState<PickedWork[]>(initial?.works ?? []);
	const [picture, setPicture] = useState<Picture>(initial?.image ? { kind: "keep", image: initial.image } : null);
const [related, setRelated] = useState<ClipRelated[]>(initial?.related ?? []);
/** Whether the "Relate to…" list is open. */
const [relating, setRelating] = useState(false);
	const [caret, setCaret] = useState(0);
	const [focused, setFocused] = useState(false);
	const [dismissedAt, setDismissedAt] = useState<number | null>(null);
	const [hot, setHot] = useState(0);
	const [busy, setBusy] = useState(false);
	const [dragging, setDragging] = useState(false);
	/** Where the caret goes after a pick, applied once the new text is in the field. */
	const pendingCaret = useRef<number | null>(null);

	// --- the @ picker ---
	const at = focused ? findAtQuery(body, caret) : null;
	const pickerOpen = at !== null && dismissedAt !== at.start;
	const attachedIds = [...(fixedWorkId ? [fixedWorkId] : []), ...works.map((w) => w.workId)];
	const results = usePickerResults(pickerOpen ? at.query : null, attachedIds);
	const query = pickerOpen ? at.query : "";
	useEffect(() => setHot(0), [query, pickerOpen]);
	useEffect(() => {
		if (at === null && dismissedAt !== null) setDismissedAt(null);
	}, [at, dismissedAt]);

	const pick = (card: EntryCard) => {
		if (!at) return;
		const next = removeAtQuery(body, at, caret);
		setBody(next.text);
		pendingCaret.current = next.caret;
		setCaret(next.caret);
		setWorks((ws) => (ws.some((w) => w.workId === card.workId) ? ws : [...ws, { workId: card.workId, title: card.title, kind: card.kind, thumb: card.thumb, positionText: card.progressLabel }]));
	};

	// --- the field grows with its text ---
	useLayoutEffect(() => {
		const el = field.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = `${el.scrollHeight}px`;
		if (pendingCaret.current !== null) {
			el.setSelectionRange(pendingCaret.current, pendingCaret.current);
			pendingCaret.current = null;
		}
	}, [body]);

	useEffect(() => {
		if (!autoFocus) return;
		const el = field.current;
		if (!el) return;
		el.focus({ preventScroll: true });
		// Editing a note starts at the end of its words.
		el.setSelectionRange(el.value.length, el.value.length);
	}, [autoFocus]);

	// --- pictures ---
	const addPicture = useCallback(
		(file: File) => {
			if (file.type && !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return toast("A note can keep a PNG, JPEG, WebP or GIF picture, and that isn't one.", "error");
			if (file.size > MAX_BYTES) return toast("That picture is over 15 MB.", "error");
			const unreadable = () => toast("That picture couldn't be read.", "error");
			clipImageInput(file).then(({ data }) => {
				const img = new Image();
				img.onload = () => setPicture({ kind: "new", data, width: img.naturalWidth, height: img.naturalHeight });
				img.onerror = unreadable;
				img.src = data;
			}, unreadable);
		},
		[toast],
	);
	useImperativeHandle(ref, () => ({ addPicture, focus: () => field.current?.focus({ preventScroll: true }) }), [addPicture]);

	const imageFile = (list: DataTransferItemList | null, files: FileList | null): File | null => {
		for (const f of Array.from(files ?? [])) if (!f.type || f.type.startsWith("image/")) return f;
		for (const item of Array.from(list ?? [])) if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
		return null;
	};

	// --- saving ---
	const hasContent = body.trim().length > 0 || picture !== null;
	const reset = () => {
		setBody("");
		setWorks(initial?.works ?? []);
		setPicture(null);
		setRelated([]);
		setDismissedAt(null);
	};
	const save = async () => {
		if (busy || !hasContent) return;
		setBusy(true);
		try {
			const draft: ClipDraft = {
				body,
				workIds: attachedIds,
				image: picture?.kind === "new" ? { data: picture.data } : undefined,
				removeImage: Boolean(initial?.image) && picture === null,
				// Relations are said only where they're known: the one-line field has no "Relate to…", and a
				// note opened without its list (nothing picked since) keeps the ones it has.
				...(variant !== "line" && (!initial || initial.related !== undefined || related.length > 0) ? { relatedIds: related.map((r) => r.id) } : {}),
			};
			const saved = await onSave(draft);
			if (saved && variant !== "edit") reset();
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), "error");
		} finally {
			setBusy(false);
		}
	};

	const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
		if (e.nativeEvent.isComposing) return;
		// While the @ list is open it has ↑ ↓, ↩, Tab and Esc; ⌘↩ still saves.
		if (pickerOpen && !e.metaKey && !e.ctrlKey) {
			const n = results.cards.length;
			let handled = true;
			if (e.key === "ArrowDown" || e.key === "ArrowUp") {
				if (n) setHot((h) => (e.key === "ArrowDown" ? (h + 1) % n : (h - 1 + n) % n));
			} else if ((e.key === "Enter" || e.key === "Tab") && results.cards[hot]) {
				pick(results.cards[hot]!);
			} else if (e.key === "Escape") {
				setDismissedAt(at.start);
			} else handled = false;
			if (handled) {
				e.preventDefault();
				e.stopPropagation();
				return;
			}
		}
		if (e.key === "Enter" && (e.metaKey || e.ctrlKey || (variant === "line" && !e.shiftKey))) {
			e.preventDefault();
			void save();
		} else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			if (variant === "edit") onCancel?.();
			else e.currentTarget.blur();
		}
	};

	const chips = works.filter((w) => w.workId !== fixedWorkId);

// --- related notes: "Relate to…" opens a list of your other notes; each pick is a chip ---
const closeRelating = (backToField: boolean) => {
	setRelating(false);
	if (backToField) field.current?.focus({ preventScroll: true });
};
const relateButton = (
	<button type="button" className="composer-relate" aria-expanded={relating} title="Relate this note to another" onMouseDown={(e) => e.preventDefault()} onClick={() => setRelating((on) => !on)}>
		<RelatedGlyph />
		Relate to…
	</button>
);
	const pic = picture?.kind === "keep" ? { src: clipImageSrc(picture.image), w: picture.image.width, h: picture.image.height } : picture ? { src: picture.data, w: picture.width, h: picture.height } : null;
	const picBlock = pic && (
		<div className="composer-pic" style={previewBox(variant, pic.w, pic.h)}>
			<img src={pic.src} alt="" draggable={false} />
			<button type="button" className="pic-x" title="Remove the picture" aria-label="Remove the picture" onClick={() => setPicture(null)}>
				<XIcon />
			</button>
		</div>
	);

	return (
		<div
			className={`composer ${variant}${focused || relating ? " focused" : ""}${hasContent ? " filled" : ""}${dragging ? " dragging" : ""}`}
			onDragOver={(e) => {
				if (!e.dataTransfer.types.includes("Files")) return;
				e.preventDefault();
				e.stopPropagation();
				e.dataTransfer.dropEffect = "copy";
				if (!dragging) setDragging(true);
			}}
			onDragLeave={(e) => {
				if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
			}}
			onDrop={(e) => {
				if (!e.dataTransfer.types.includes("Files")) return;
				e.preventDefault();
				e.stopPropagation();
				setDragging(false);
				const f = imageFile(e.dataTransfer.items, e.dataTransfer.files);
				if (f) addPicture(f);
				else toast("A note can keep a PNG, JPEG, WebP or GIF picture, and that isn't one.", "error");
				field.current?.focus({ preventScroll: true });
			}}
			onClick={(e) => e.stopPropagation()}
		>
			{/* A note being edited keeps its picture where the card had it, on top. */}
			{variant === "edit" && picBlock}
			<div className="composer-field">
				<textarea
					ref={field}
					value={body}
					rows={1}
					// A short note on the wall reads larger; while it's edited it keeps that size.
					className={variant === "edit" && isShortNote(body.trim()) ? "short" : undefined}
					placeholder={placeholder}
					spellCheck
					aria-label={placeholder}
					onChange={(e) => {
						setBody(e.target.value);
						setCaret(e.target.selectionStart);
					}}
					onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
					onFocus={() => setFocused(true)}
					onBlur={() => setFocused(false)}
					onKeyDown={onKeyDown}
					onPaste={(e) => {
						const f = imageFile(e.clipboardData.items, e.clipboardData.files);
						if (!f) return;
						e.preventDefault();
						addPicture(f);
					}}
				/>
				{variant === "line" && hasContent && !pickerOpen && <span className="composer-enter">↩</span>}
				{pickerOpen && (
					<WorkPicker cards={results.cards} query={at.query} loading={results.loading} hot={hot} onHot={setHot} onPick={pick} />
				)}
			</div>

			{variant !== "edit" && picBlock}

			{(chips.length > 0 || related.length > 0) && (
				<div className="composer-works">
					{chips.map((w) => (
						<span key={w.workId} className="wchip">
							<Cover title={w.title} kind={w.kind} src={w.thumb} width={isSquare(w.kind) ? 16 : 12} className="flat" />
							<span className="wchip-title">{w.title}</span>
							{w.positionText && <span className="wchip-pos">{w.positionText}</span>}
							<button type="button" title={`Detach ${w.title}`} aria-label={`Detach ${w.title}`} onClick={() => setWorks((ws) => ws.filter((x) => x.workId !== w.workId))}>
								<XIcon />
							</button>
						</span>
					))}
					{related.map((r) => (
						<span key={r.id} className="wchip rchip" title={[relatedTitle(r), relatedMeta(r)].filter(Boolean).join("\n")}>
							<RelatedGlyph />
							<span className="wchip-title">{relatedTitle(r)}</span>
							<button type="button" title="No longer related" aria-label={`No longer related to “${relatedTitle(r)}”`} onClick={() => setRelated((rs) => rs.filter((x) => x.id !== r.id))}>
								<XIcon />
							</button>
						</span>
					))}
				</div>
			)}

			{variant === "wall" && (
				<div className="composer-bar">
					<span className="composer-hint">@ attaches a work · paste or drop a picture</span>
{relateButton}
					<button type="button" className="btn-primary composer-save" disabled={!hasContent || busy} title="Save (⌘↩)" onMouseDown={(e) => e.preventDefault()} onClick={() => void save()}>
						Save
					</button>
				</div>
			)}
			{variant === "edit" && (
				<div className="composer-bar">
					{onDelete && (
						<button type="button" className="composer-delete" onClick={onDelete}>
							Delete
						</button>
					)}
					<span className="flex-1" />
					{relateButton}
					<button type="button" className="btn composer-save" onClick={onCancel} title="Cancel (Esc)">
						Cancel
					</button>
					<button type="button" className="btn-primary composer-save" disabled={!hasContent || busy} title="Save (⌘↩)" onClick={() => void save()}>
						Save
					</button>
				</div>
			)}
			{relating && (
				<NotePicker
					exclude={[...(selfId ? [selfId] : []), ...related.map((r) => r.id)]}
					onPick={(note) => {
						setRelated((rs) => (rs.some((x) => x.id === note.id) ? rs : [...rs, note]));
						closeRelating(true);
					}}
					onClose={() => closeRelating(false)}
				/>
			)}
		</div>
	);
}

/**
 * The picture's preview box: in a card being edited, the card's width at the picture's shape; in
 * the wall's and the work page's fields, a modest thumbnail (at most 180 px tall) at its shape.
 */
function previewBox(variant: "wall" | "edit" | "line", w: number, h: number): React.CSSProperties {
	if (variant === "edit") return { aspectRatio: `${w} / ${h}` };
	const height = Math.min(variant === "wall" ? 180 : 120, h);
	return { width: Math.round((height * w) / Math.max(1, h)), height, maxWidth: "100%" };
}

export const XIcon = () => (
	<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
		<path d="m2.5 2.5 5 5m0-5-5 5" />
	</svg>
);
