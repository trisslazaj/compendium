import { Bookmark, PartName } from "./Bookmark";
import { Horizon } from "./Horizon";
import { useEffect, useRef, type KeyboardEvent, type Ref } from "react";
import type { EntryCard, HomeBanner } from "../../shared/rpc";
import { kindYear } from "../lib/format";
import { roll } from "../lib/motion";
import { nextStep, progressShort } from "../routes/work/progress";
import { Cover, coverSrc, placeholderColor } from "./Cover";

const COVER = 132;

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

export function ContinueBanner({ card, more, coverRef, onOpen, onLog, onFinish }: Props) {
	const work = { kind: card.kind, unit: more.unit, totalUnits: card.totalUnits, seasonEpisodes: more.seasonEpisodes };
	const step = nextStep(more.progress, work);
	const where = more.progress.text || progressShort(more.progress, more.unit);
	const position = !more.progress.text && (more.progress.unit ?? more.unit) === (card.kind === "book" ? "chapter" : "episode") ? more.progress.value : null;
	const tint = card.coverColor ?? placeholderColor(card.title, card.kind);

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
		<section className="banner frontispiece" style={{ ["--c" as string]: tint }} onKeyDown={ownKeys}>
			<Horizon seed={card.title} />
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
				<h2 className="banner-title">
					<button onClick={onOpen}>{card.title}</button>
				</h2>
				{(card.creator || where) && (
					<div className="banner-meta">
						{card.creator && <span className="by">{card.creator}</span>}
						{card.creator && where && <span aria-hidden>·</span>}
						{where && (
							<span ref={whereEl} className="where">
								{where}
								{position && (card.kind === "show" || card.kind === "book") ? (
									<PartName workId={card.workId} position={position} season={more.progress.season} />
								) : null}
							</span>
						)}
					</div>
				)}

				<div className="banner-actions">
					<button type="button" className="btn-primary" onClick={step.log ? onLog : onFinish}>
						{step.label}
					</button>
					<Bookmark workId={card.workId} kind={card.kind} />
				</div>
			</div>
		</section>
	);
}
