import { useEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import type { EntryCard, HomeBanner } from "../../shared/rpc";
import { kindYear } from "../lib/format";
import { roll } from "../lib/motion";
import { nextStep, progressFraction, progressText } from "../routes/work/progress";
import { Cover, coverSrc, placeholderColor, previewSrc } from "./Cover";

/** The banner's cover: a shelf card's size, so the thumbnail is still sharp on a 2× display. */
const COVER = 150;

interface Props {
	/** The first Continue card: the most recently touched work in progress. */
	card: EntryCard;
	/** What only the banner shows: exact progress, the unit it counts in, the synopsis. */
	more: HomeBanner;
	/** The cover's wrapper. Home names the cover inside it for the morph into the work page. */
	coverRef: Ref<HTMLDivElement>;
	onOpen: () => void;
	/** +1, as the round + on a card does. */
	onLog: () => void;
	/** In Progress → Completed, with the usual rating follow-up. */
	onFinish: () => void;
}

/**
 * The top of Home: what you're in the middle of, edge to edge under the toolbar. The work's own
 * cover, blurred and faint, is the background (there's no wide art); beside the sharp cover, the
 * kind and year, the title, who made it and where you are, a little of the synopsis, then one
 * button that does the next thing (and says exactly what it records) and one that opens the work.
 * Not part of the grid selection: hovering it leaves the selection alone, and its buttons are
 * ordinary buttons.
 */
export function ContinueBanner({ card, more, coverRef, onOpen, onLog, onFinish }: Props) {
	const work = { kind: card.kind, unit: more.unit, totalUnits: card.totalUnits, seasonEpisodes: more.seasonEpisodes };
	const step = nextStep(more.progress, work);
	// "Ch. 29 of 194", "S2 E4 of 10", or the note; nothing before the first unit is logged.
	const where = card.progressLabel ? progressText({ progress: more.progress, progressLabel: card.progressLabel }, work) : null;
	const frac = where ? progressFraction(more.progress, work) : null;
	const tint = card.coverColor ?? placeholderColor(card.title, card.kind);
	const [artFailed, setArtFailed] = useState(false);

	// The progress rolls into place when it changes, like the chip on a card.
	const whereEl = useRef<HTMLSpanElement>(null);
	const was = useRef(where);
	useEffect(() => {
		if (where !== was.current) roll(whereEl.current);
		was.current = where;
	}, [where]);

	// The grid's keys listen on the window: Enter and Space on a focused banner button press that
	// button, not the selected card.
	const ownKeys = (e: KeyboardEvent) => {
		if ((e.key === "Enter" || e.key === " ") && e.target instanceof HTMLButtonElement) e.stopPropagation();
	};

	return (
		<section className="banner" style={{ ["--c" as string]: tint }} onKeyDown={ownKeys}>
			{/* The thumbnail, not the full-size image: it's blurred to a wash anyway. */}
			<div className="banner-art" aria-hidden>
				{card.thumb && !artFailed && <img src={previewSrc(card.thumb)} alt="" decoding="async" draggable={false} onError={() => setArtFailed(true)} />}
			</div>
			<div ref={coverRef} className="banner-cover" onClick={onOpen}>
				<Cover
					title={card.title}
					kind={card.kind}
					src={coverSrc(card, COVER)}
					width={COVER}
					dashed={card.provisional}
					creator={card.creator}
					vt={`cv-${card.workId}`}
				/>
			</div>
			<div className="banner-text">
				<div className="eyebrow">{kindYear(card.kind, card.year)}</div>
				<h2 className="banner-title" onClick={onOpen}>
					{card.title}
				</h2>
				{(card.creator || where) && (
					<div className="banner-meta">
						{card.creator && <span className="by">{card.creator}</span>}
						{card.creator && where && <span aria-hidden>·</span>}
						{where && (
							<span ref={whereEl} className="where">
								{where}
							</span>
						)}
						{frac !== null && (
							<span className="bar">
								<i style={{ width: `${Math.round(frac * 100)}%` }} />
							</span>
						)}
					</div>
				)}
				{more.synopsis && <p className="banner-syn">{more.synopsis}</p>}
				<div className="banner-actions">
					<button type="button" className="btn-primary" onClick={step.log ? onLog : onFinish}>
						{step.label}
					</button>
					<button type="button" className="btn" onClick={onOpen}>
						Open
					</button>
				</div>
			</div>
		</section>
	);
}
