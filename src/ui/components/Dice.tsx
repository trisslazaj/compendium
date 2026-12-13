/** Each caller supplies the visible pool, including the current search and filters. */
export function Dice({ onPick, label }: { onPick: () => void; label: string }) {
	return (
		<button className="dice" type="button" title={label} aria-label={label} onClick={onPick}>
			<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
				<rect x="2.5" y="2.5" width="15" height="15" rx="3" />
				<path d="M6.6 6.6h.01M10 10h.01M13.4 13.4h.01" strokeLinecap="round" strokeWidth="2.4" />
			</svg>
		</button>
	);
}
