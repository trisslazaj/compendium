import { forwardRef, useState, type KeyboardEvent } from "react";

interface Props {
	value: number | null;
	provisional: boolean;
	label: string | null;
	onChange: (rating: number | null) => void;
}

/**
 * Five stars; click the left or right half of a star. Keyboard (when focused): ←/→ move half a star,
 * 0 clears, Enter saves. Clicking the left half of the first star gives ★ — there's no half-star rating.
 */
export const RatingPicker = forwardRef<HTMLDivElement, Props>(function RatingPicker({ value, provisional, label, onChange }, ref) {
	const [hover, setHover] = useState<number | null>(null);
	const [draft, setDraft] = useState<number | null>(null);
	const shown = hover ?? draft ?? value;

	const commit = (v: number | null) => {
		setDraft(null);
		if (v !== value) onChange(v);
	};
	const onKey = (e: KeyboardEvent) => {
		const cur = draft ?? value;
		if (e.key === "ArrowRight") setDraft(cur === null ? 2 : Math.min(10, cur + 1));
		else if (e.key === "ArrowLeft") setDraft(cur === null || cur <= 2 ? null : cur - 1);
		else if (e.key === "0") commit(null);
		else if (e.key === "Enter") commit(draft ?? value);
		else if (e.key === "Escape") setDraft(null);
		else return;
		e.preventDefault();
		e.stopPropagation();
	};

	return (
		<div className="flex items-center gap-4">
			<div
				ref={ref}
				tabIndex={0}
				role="slider"
				aria-label="Rating"
				aria-valuemin={0}
				aria-valuemax={10}
				aria-valuenow={shown ?? 0}
				aria-valuetext={shown ? `${shown / 2} stars` : "unrated"}
				onKeyDown={onKey}
				onBlur={() => draft !== null && commit(draft)}
				onMouseLeave={() => setHover(null)}
				className="flex select-none text-3xl leading-none outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rust-hot"
			>
				{[1, 2, 3, 4, 5].map((star) => {
					const full = (shown ?? 0) >= star * 2;
					const half = !full && (shown ?? 0) === star * 2 - 1;
					return (
						<span key={star} className="relative inline-block w-[1.1em] cursor-pointer">
							<span className="text-steel">★</span>
							<span className={`absolute inset-0 overflow-hidden ${provisional && draft === null && hover === null ? "text-ash" : "text-rust-hot"}`} style={{ width: full ? "100%" : half ? "50%" : "0%" }}>
								★
							</span>
							{/* hit areas: left half and right half of the star */}
							<span
								className="absolute inset-y-0 left-0 w-1/2"
								onMouseEnter={() => setHover(Math.max(2, star * 2 - 1))}
								onClick={() => commit(Math.max(2, star * 2 - 1))}
							/>
							<span className="absolute inset-y-0 right-0 w-1/2" onMouseEnter={() => setHover(star * 2)} onClick={() => commit(star * 2)} />
						</span>
					);
				})}
			</div>
			<div className="min-w-0 text-sm">
				{shown ? (
					<span className="text-bone">{label}</span>
				) : (
					<span className="text-ash-dim">Unrated</span>
				)}
				{value !== null && hover === null && draft === null && (
					<button type="button" className="ml-3 text-xs text-ash-dim hover:text-bone" onClick={() => commit(null)}>
						Clear
					</button>
				)}
			</div>
		</div>
	);
});
