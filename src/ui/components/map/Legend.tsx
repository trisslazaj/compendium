import { EDGE_LABEL, EDGE_TOGGLES, type EdgeToggle } from "./model";

// The legend, which is also the switches: each kind of tie with a sample of its line and how many
// there are; click one to hide or show those lines. Kinds the library has none of aren't listed.

export function Legend({ counts, on, onToggle }: { counts: Record<EdgeToggle, number>; on: Record<EdgeToggle, boolean>; onToggle: (t: EdgeToggle) => void }) {
	const shown = EDGE_TOGGLES.filter((t) => counts[t] > 0);
	if (!shown.length) return null;
	return (
		<div className="map-legend" role="group" aria-label="Ties shown">
			{shown.map((t) => (
				<button key={t} type="button" className={`ml-row${on[t] ? " on" : ""}`} aria-pressed={on[t]} onClick={() => onToggle(t)} title={on[t] ? "Hide these ties" : "Show these ties"}>
					<svg className={`ml-line t-${t}`} viewBox="0 0 24 8" aria-hidden="true">
						{t === "note" ? <path d="M1 6 Q12 0 23 6" /> : <path d="M1 4 H23" />}
					</svg>
					<span className="ml-label">{EDGE_LABEL[t]}</span>
					<span className="ml-n">{counts[t]}</span>
				</button>
			))}
		</div>
	);
}

export function ZoomControls({ onZoom, onFit }: { onZoom: (factor: number) => void; onFit: () => void }) {
	return (
		<div className="map-zoom" role="group" aria-label="Zoom">
			<button type="button" title="Zoom out" onClick={() => onZoom(1 / 1.5)}>
				<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
					<path d="M4 8h8" />
				</svg>
			</button>
			<button type="button" title="Show the whole map" onClick={onFit}>
				<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
				</svg>
			</button>
			<button type="button" title="Zoom in" onClick={() => onZoom(1.5)}>
				<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
					<path d="M4 8h8M8 4v8" />
				</svg>
			</button>
		</div>
	);
}
