import { useLayoutEffect, useState, type RefObject } from "react";
import { titleWords } from "../../../shared/command";
import { isSquare, kindLabel } from "../../lib/kinds";
import { Cover } from "../Cover";
import type { ActionChip, TitleChip } from "./useCommand";
import type { Attachment, NoteWork } from "./useNote";
import { RowCover, rowKind } from "./rows";

// The ⌘K bar's field: the command as up to three segments, left to right. A settled segment is a chip
// (the action, then the title with its tiny cover); the one being typed is a real input after them,
// with its placeholder saying what belongs there and Tab's completion in grey after the caret. Plain
// text is a search, and a quiet chip on the right says so. Chips are a fixed height, so the field
// never changes size as segments settle.
//
// A note is looser: after its chip come the works attached to it and a pasted picture, as chips in
// the order they were added, then the note itself in a field that grows to a few lines (and scrolls
// past that), so pasted line breaks stay. The first line sits level with the chips.

/** A note's line height: the chips' height, so its first line sits level with them. */
const NOTE_LINE = 28;
/** How many lines a note's field grows to before it scrolls. */
const NOTE_LINES = 5;

export type FieldElement = HTMLInputElement | HTMLTextAreaElement;

export function Field({
	input,
	value,
	action,
	title,
	note,
	placeholder,
	ghost,
	mode,
	onChange,
	onCaret,
}: {
	input: RefObject<FieldElement | null>;
	value: string;
	action: ActionChip | null;
	title: TitleChip | null;
	/** The bar is a note: its chips after the action chip, and what clicking a chip's × does. */
	note: { attachments: Attachment[]; onRemove: (index: number) => void } | null;
	placeholder: string;
	/** Grey text right after the caret: what Tab takes. Shown only when the text fits the field. */
	ghost: string | null;
	/** The quiet chip on the right ("Search", "Search · Manga"), when the bar is searching. */
	mode: string | null;
	onChange: (value: string) => void;
	/** Whether the caret sits at the very end, with nothing selected, and where it is. */
	onCaret: (atEnd: boolean, at: number) => void;
}) {
	const [fits, setFits] = useState(true);
	const isNote = note !== null;
	useLayoutEffect(() => {
		const el = input.current;
		if (!el) return;
		if (isNote) {
			// A note grows with its lines, up to a few, then scrolls. Measured without a scrollbar, which
			// would narrow it and wrap a line that fits.
			el.style.overflowY = "hidden";
			el.style.height = "0px";
			const full = el.scrollHeight;
			el.style.height = `${Math.min(full, NOTE_LINE * NOTE_LINES)}px`;
			el.style.overflowY = full > NOTE_LINE * NOTE_LINES ? "auto" : "hidden";
		} else setFits(el.scrollWidth <= el.clientWidth);
	}, [value, action, title, input, isNote]);

	const caret = (el: FieldElement) => onCaret(el.selectionStart === el.value.length && el.selectionEnd === el.value.length, el.selectionStart ?? el.value.length);
	const works = note?.attachments.flatMap((a) => (a.type === "work" ? [a.work] : [])) ?? [];
	const key = (w: NoteWork) => titleWords(w.title).join(" ");

	return (
		<div className={`flex gap-2 px-4 text-text-2 ${isNote ? "min-h-[54px] flex-wrap items-start gap-y-1.5 py-[13px]" : "h-[54px] items-center"}`}>
			<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className={`mr-0.5 h-[18px] w-[18px] shrink-0 ${isNote ? "mt-[5px]" : ""}`}>
				<circle cx="7" cy="7" r="4.8" />
				<path d="m10.6 10.6 3.4 3.4" strokeLinecap="round" />
			</svg>
			{action && (
				<span
					className={`flex h-[28px] shrink-0 items-center rounded-[7px] px-2.5 text-[15px] font-medium ${
						action.action === "delete" ? "bg-danger/15 text-danger" : "bg-accent/15 text-accent"
					}`}
				>
					{action.word}
				</span>
			)}
			{title && (
				<span className="flex h-[28px] min-w-0 max-w-[55%] items-center gap-2 rounded-[7px] bg-fill-2 pl-1.5 pr-2.5 text-[15px] text-text">
					<span className="flex w-[18px] shrink-0 justify-center">
						<RowCover row={title.row} width={14} />
					</span>
					<span className="truncate">{title.title}</span>
					{title.shared && <span className="shrink-0 text-[12px] text-text-3">{kindLabel(rowKind(title.row))}</span>}
				</span>
			)}
			{note?.attachments.map((a, i) =>
				a.type === "work" ? (
					<WorkChip key={a.work.workId} work={a.work} shared={works.some((w) => w !== a.work && key(w) === key(a.work))} onRemove={() => note.onRemove(i)} />
				) : (
					<PictureChip key={`p-${a.id}`} src={a.data} onRemove={() => note.onRemove(i)} />
				),
			)}
			{isNote ? (
				<textarea
					ref={input as RefObject<HTMLTextAreaElement | null>}
					value={value}
					rows={1}
					onChange={(e) => {
						onChange(e.target.value);
						caret(e.currentTarget);
					}}
					onSelect={(e) => caret(e.currentTarget)}
					placeholder={placeholder}
					aria-label="Note"
					autoComplete="off"
					autoCorrect="off"
					className="ml-0.5 min-w-[200px] flex-1 resize-none border-0 bg-transparent p-0 text-[19px] leading-[28px] text-text outline-none placeholder:text-text-3"
				/>
			) : (
				<div className="relative ml-0.5 min-w-[60px] flex-1">
					{/* Tab's completion, in grey right after what's typed: an invisible copy of the text pushes it into place. */}
					{ghost && fits && (
						<div aria-hidden className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-[19px]">
							<span className="invisible">{value}</span>
							<span className="text-text-3">{ghost}</span>
						</div>
					)}
					<input
						ref={input as RefObject<HTMLInputElement | null>}
						value={value}
						onChange={(e) => {
							onChange(e.target.value);
							caret(e.currentTarget);
						}}
						onSelect={(e) => caret(e.currentTarget)}
						placeholder={placeholder}
						aria-label="Command or search"
						autoComplete="off"
						spellCheck={false}
						className="relative w-full border-0 bg-transparent text-[19px] text-text outline-none placeholder:text-text-3"
					/>
				</div>
			)}
			{mode && <span className="flex h-[22px] shrink-0 items-center rounded-full bg-fill-2 px-2.5 text-[11.5px] text-text-2">{mode}</span>}
		</div>
	);
}

/** The small round × a note's chip shows on hover: clicking it takes the chip off (so does Backspace). */
const Remove = ({ label, onRemove }: { label: string; onRemove: () => void }) => (
	<button
		type="button"
		tabIndex={-1}
		aria-label={label}
		title={label}
		// The field keeps the focus.
		onMouseDown={(e) => e.preventDefault()}
		onClick={onRemove}
		className="absolute inset-0 hidden items-center justify-center group-hover:flex"
	>
		<span className="flex h-[15px] w-[15px] items-center justify-center rounded-full bg-black/65 text-[11px] leading-none text-white">×</span>
	</button>
);

/** A work attached to a note: the title chip's look, tiny cover and title. */
function WorkChip({ work, shared, onRemove }: { work: NoteWork; shared: boolean; onRemove: () => void }) {
	return (
		<span className="group flex h-[28px] min-w-0 max-w-[240px] items-center gap-2 rounded-[7px] bg-fill-2 pl-1.5 pr-2.5 text-[15px] text-text">
			<span className="relative flex w-[18px] shrink-0 justify-center">
				<Cover title={work.title} kind={work.kind} src={work.thumb} width={isSquare(work.kind) ? 18 : 14} />
				<Remove label={`Take ${work.title} off the note`} onRemove={onRemove} />
			</span>
			<span className="truncate">{work.title}</span>
			{shared && <span className="shrink-0 text-[12px] text-text-3">{kindLabel(work.kind)}</span>}
		</span>
	);
}

/** A pasted or dropped picture: itself, small, at the chips' height. */
function PictureChip({ src, onRemove }: { src: string; onRemove: () => void }) {
	return (
		<span className="group relative flex h-[28px] shrink-0 overflow-hidden rounded-[6px] bg-fill-2 shadow-[inset_0_0_0_0.5px_var(--color-cover-edge)]">
			<img src={src} alt="" draggable={false} className="h-[28px] w-auto min-w-[28px] max-w-[60px] object-cover" />
			<Remove label="Take the picture off the note" onRemove={onRemove} />
		</span>
	);
}
