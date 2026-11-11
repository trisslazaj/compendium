import { memo, useEffect, useRef, type ReactNode } from "react";
import type { EntryCard } from "../../shared/rpc";
import { kindYear } from "../lib/format";
import { kindInfo } from "../lib/kinds";
import { bump as bumpAnim, pop, roll } from "../lib/motion";
import { useOpenWork } from "../lib/selection";
import { Cover, coverSrc, placeholderColor } from "./Cover";

type Bind = { "data-sel-key": string; "aria-selected": boolean; onClick: () => void; onDoubleClick: () => void };

interface Props {
	card: EntryCard;
	/** Cover width; the card is as wide. Library 150, Tiers 100, Stats 84. */
	width?: number;
	/** From useGridSelection().bind(key). Without it, a click opens the work. */
	bind?: Bind;
	/** "grid" shows pills and a two-line title; "tier" a single line and no pills. */
	variant?: "grid" | "tier";
	/** The line under the title. Defaults to "Kind · Year". */
	sub?: ReactNode;
	/** Round + on hover for in-progress and caught-up cards. */
	onPlus?: (card: EntryCard) => void;
	/** "✓ In Library" in the top-right corner. */
	inLibrary?: boolean;
	/** Hover text, when the line under the title is a summary of something longer (Home's Lately). */
	tip?: string;
	/**
	 * Home's first Continue card, a size up: the cover LEAD_WIDTH wide instead of `width`, the
	 * full-size image so it stays sharp, and a larger title (.card.lead in theme.css).
	 */
	lead?: boolean;
}

/** The lead card's cover: about 1.35× the shelf's 150 px. theme.css drops its neighbours to match. */
const LEAD_WIDTH = 200;

/**
 * A cover with its title: the unit of every grid and shelf. Minimal on purpose: details live in
 * Quick Look and on the work page. Selection (lift, accent ring, tinted glow) is styled from
 * aria-selected in theme.css.
 */
export const CoverCard = memo(function CoverCard({ card, width: base = 150, bind, variant = "grid", sub, onPlus, inLibrary, tip, lead }: Props) {
	const width = lead ? LEAD_WIDTH : base;
	const openWork = useOpenWork();
	const pills = variant === "grid" && width >= 120;
	const glow = card.coverColor ?? placeholderColor(card.title, card.kind);
	const live = card.status === "in_progress" || card.status === "caught_up";

	// ♥ pops when it's switched on; the progress chip rolls when it changes.
	const love = useRef<HTMLSpanElement>(null);
	const prog = useRef<HTMLSpanElement>(null);
	const was = useRef({ loved: card.loved, progress: card.progressLabel });
	useEffect(() => {
		if (card.loved && !was.current.loved) pop(love.current);
		if (card.progressLabel !== was.current.progress) roll(prog.current);
		was.current = { loved: card.loved, progress: card.progressLabel };
	}, [card.loved, card.progressLabel]);

	// Standalone cards (no selection model) open on click.
	const standalone = bind ? {} : { onClick: () => void openWork(card.workId) };

	return (
		<div className={`card ${variant}${lead ? " lead" : ""}`} style={{ width, ["--c" as string]: glow }} title={tip} {...bind} {...standalone}>
			<div className="card-art" style={{ height: Math.round(width * 1.5) }}>
				<Cover
					title={card.title}
					kind={card.kind}
					src={coverSrc(card, width)}
					width={width}
					dashed={card.provisional}
					creator={card.creator}
					vt={`cv-${card.workId}`}
				>
					{pills && (
						<>
							{(card.rereading || card.timesCompleted > 1 || card.needsWhy) && (
								<div className="cover-badges">
									{card.rereading && <span className="pill">{kindInfo(card.kind).again}</span>}
									{!card.rereading && card.timesCompleted > 1 && <span className="pill">×{card.timesCompleted}</span>}
									{card.needsWhy && <span className="pill why">Why?</span>}
								</div>
							)}
							{card.progressLabel && (
								<span ref={prog} className="pill prog">
									{card.status === "completed" ? "✓ " : ""}
									{card.progressLabel}
								</span>
							)}
						</>
					)}
					{inLibrary && <span className="pill lib">✓ In Library</span>}
					{onPlus && live && (
						<button
							type="button"
							className="plus"
							title="+1 (=)"
							onClick={(e) => {
								e.stopPropagation();
								bumpAnim(e.currentTarget);
								onPlus(card);
							}}
							onDoubleClick={(e) => e.stopPropagation()}
						>
							+
						</button>
					)}
				</Cover>
			</div>
			<div data-vt={`mt-${card.workId}`}>
				<div className="card-t">{card.title}</div>
				{variant === "grid" ? (
					<div className="card-s">
						<span>{sub ?? kindYear(card.kind, card.year)}</span>
						<span ref={love} className="love">
							{card.loved ? "♥" : ""}
						</span>
					</div>
				) : (
					sub !== undefined && <div className="card-s">{sub}</div>
				)}
			</div>
		</div>
	);
}, sameCard);

function sameCard(a: Props, b: Props) {
	return (
		a.card === b.card &&
		a.width === b.width &&
		a.variant === b.variant &&
		a.sub === b.sub &&
		a.onPlus === b.onPlus &&
		a.inLibrary === b.inLibrary &&
		a.tip === b.tip &&
		a.lead === b.lead &&
		a.bind?.["aria-selected"] === b.bind?.["aria-selected"] &&
		a.bind?.onClick === b.bind?.onClick
	);
}
