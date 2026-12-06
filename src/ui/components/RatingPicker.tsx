import { forwardRef, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Tier } from "../../shared/rpc";
import { pop } from "../lib/motion";

interface Props {
	value: number | null;
	provisional: boolean;
	/** The tier label for `value`. With `tiers`, hovering previews the hovered value's label too. */
	label: string | null;
	tiers?: Tier[];
	onChange: (rating: number | null) => void;
	/** For the outer span: how it sits in its row (the work page lets it fill the row's free space). */
	className?: string;
}

const FIVE_STARS = "Would you hand this to someone who doesn't like the genre?";

/** How much of star `i` (0-based) a rating fills: 0, 1 (half) or 2 (full). */
const fillOf = (rating: number | null, i: number) => Math.max(0, Math.min(2, (rating ?? 0) - i * 2));

/**
 * Five stars; click the left or right half of a star. Keyboard, once focused (a click, Tab, or the
 * page asking after a finish): ←/→ move half a star, 0 clears, ↩ saves, Esc leaves. The left half
 * of the first star gives ★: there's no half-star rating.
 * When the rating grows, the stars that gained fill pop one after another, 45 ms apart.
 */
export const RatingPicker = forwardRef<HTMLDivElement, Props>(function RatingPicker({ value, provisional, label, tiers, onChange, className = "" }, ref) {
	const [hover, setHover] = useState<number | null>(null);
	const [draft, setDraft] = useState<number | null | undefined>(undefined);
	const settled = draft === undefined ? value : draft;
	const shown = hover ?? settled;
	const stars = useRef<(HTMLSpanElement | null)[]>([]);
	const before = useRef(settled);

	useLayoutEffect(() => {
		const old = before.current;
		before.current = settled;
		if (old === settled) return;
		let n = 0;
		stars.current.forEach((el, i) => {
			if (fillOf(settled, i) > fillOf(old, i)) pop(el, n++ * 45);
		});
	}, [settled]);

	const commit = (v: number | null) => {
		setDraft(undefined);
		if (v !== value) onChange(v);
	};
	const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
		const cur = settled;
		if (e.key === "ArrowRight") setDraft(cur === null ? 2 : Math.min(10, cur + 1));
		else if (e.key === "ArrowLeft") setDraft(cur === null || cur <= 2 ? null : cur - 1);
		else if (e.key === "0") commit(null);
		else if (e.key === "Enter") {
			commit(settled);
			e.currentTarget.blur();
		} else if (e.key === "Escape") {
			// First Esc drops an unsaved change; the next one leaves the stars.
			if (draft !== undefined) setDraft(undefined);
			else e.currentTarget.blur();
		} else return;
		e.preventDefault();
		e.stopPropagation();
	};

	const shownLabel = shown === null ? null : (tiers?.find((t) => t.rating === shown)?.label ?? (shown === value ? label : null));
	const dim = provisional && hover === null && draft === undefined;

	return (
		<span className={`group/rate inline-flex items-center gap-2.5 ${className}`}>
			<div
				ref={ref}
				tabIndex={0}
				role="slider"
				aria-label="Rating"
				aria-valuemin={0}
				aria-valuemax={10}
				aria-valuenow={shown ?? 0}
				aria-valuetext={shown ? `${shown / 2} stars` : "unrated"}
				title="Click a star · ← → half-stars · 0 clears"
				onKeyDown={onKey}
				onBlur={() => draft !== undefined && commit(draft)}
				onMouseLeave={() => setHover(null)}
				className="-ml-1 inline-flex shrink-0 items-center gap-0.5 rounded-md px-1 py-0.5 outline-none focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_45%,transparent)] focus-visible:outline-none"
			>
				{dim && value !== null && <span className="mr-0.5 text-[15px] text-text-3">~</span>}
				{[0, 1, 2, 3, 4].map((i) => {
					const f = fillOf(shown, i);
					return (
						<span
							key={i}
							ref={(el) => {
								stars.current[i] = el;
							}}
							className="relative inline-block h-[22px] w-5 text-[20px] leading-[22px] text-fill-2"
							// The question five stars answers, where you'd reach for them.
							title={i === 4 ? FIVE_STARS : undefined}
						>
							<span aria-hidden>★</span>
							<span
								aria-hidden
								className={`absolute left-0 top-0 overflow-hidden ${dim ? "text-accent/70" : "text-accent"}`}
								style={{ width: `${f * 50}%` }}
							>
								★
							</span>
							{/* hit areas: the left and right half of the star */}
							<span
								className="absolute inset-y-0 left-0 z-[1] w-1/2"
								onMouseEnter={() => setHover(i === 0 ? 2 : i * 2 + 1)}
								onClick={() => commit(i === 0 ? 2 : i * 2 + 1)}
							/>
							<span className="absolute inset-y-0 right-0 z-[1] w-1/2" onMouseEnter={() => setHover(i * 2 + 2)} onClick={() => commit(i * 2 + 2)} />
						</span>
					);
				})}
			</div>
			{/* A long label gives way (an ellipsis) rather than push the row onto two lines. */}
			<span className="serif min-w-0 truncate text-[14px] italic text-text-2" title={shownLabel ?? undefined}>
				{shown ? (shownLabel ?? "") : ""}
			</span>
			{value !== null && hover === null && draft === undefined && (
				<button
					type="button"
					tabIndex={-1}
					className="shrink-0 text-[11.5px] text-text-3 opacity-0 transition-opacity duration-150 hover:text-text group-hover/rate:opacity-100"
					onClick={() => commit(null)}
				>
					Clear
				</button>
			)}
		</span>
	);
});
