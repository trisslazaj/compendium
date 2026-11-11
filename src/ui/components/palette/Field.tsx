import { useLayoutEffect, useState, type RefObject } from "react";
import { kindLabel } from "../../lib/kinds";
import type { ActionChip, TitleChip } from "./useCommand";
import { RowCover, rowKind } from "./rows";

// The ⌘K bar's field: the command as up to three segments, left to right. A settled segment is a chip
// (the action, then the title with its tiny cover); the one being typed is a real input after them,
// with its placeholder saying what belongs there and Tab's completion in grey after the caret. Plain
// text is a search, and a quiet chip on the right says so. Chips are a fixed height, so the field
// never changes size as segments settle.

export function Field({
	input,
	value,
	action,
	title,
	placeholder,
	ghost,
	mode,
	onChange,
	onCaret,
}: {
	input: RefObject<HTMLInputElement | null>;
	value: string;
	action: ActionChip | null;
	title: TitleChip | null;
	placeholder: string;
	/** Grey text right after the caret: what Tab takes. Shown only when the text fits the field. */
	ghost: string | null;
	/** The quiet chip on the right ("Search", "Search · Manga"), when the bar is searching. */
	mode: string | null;
	onChange: (value: string) => void;
	/** Whether the caret sits at the very end, with nothing selected. */
	onCaret: (atEnd: boolean) => void;
}) {
	const [fits, setFits] = useState(true);
	useLayoutEffect(() => {
		const el = input.current;
		setFits(!el || el.scrollWidth <= el.clientWidth);
	}, [value, action, title, input]);

	return (
		<div className="flex h-[54px] items-center gap-2 px-4 text-text-2">
			<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className="mr-0.5 h-[18px] w-[18px] shrink-0">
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
			<div className="relative ml-0.5 min-w-[60px] flex-1">
				{/* Tab's completion, in grey right after what's typed: an invisible copy of the text pushes it into place. */}
				{ghost && fits && (
					<div aria-hidden className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-[19px]">
						<span className="invisible">{value}</span>
						<span className="text-text-3">{ghost}</span>
					</div>
				)}
				<input
					ref={input}
					value={value}
					onChange={(e) => onChange(e.target.value)}
					onSelect={(e) => {
						const el = e.currentTarget;
						onCaret(el.selectionStart === el.value.length && el.selectionEnd === el.value.length);
					}}
					placeholder={placeholder}
					aria-label="Command or search"
					autoComplete="off"
					spellCheck={false}
					className="relative w-full border-0 bg-transparent text-[19px] text-text outline-none placeholder:text-text-3"
				/>
			</div>
			{mode && <span className="flex h-[22px] shrink-0 items-center rounded-full bg-fill-2 px-2.5 text-[11.5px] text-text-2">{mode}</span>}
		</div>
	);
}
