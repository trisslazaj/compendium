import { memo } from "react";
import type { EntryCard, StatsRow } from "../../../shared/rpc";
import { Cover, coverSrc, placeholderColor } from "../../components/Cover";
import { Stars } from "../../components/Stars";
import { kindYear } from "../../lib/format";

type Bind = { "data-sel-key": string; "aria-selected": boolean; onClick: () => void; onDoubleClick: () => void };

/** What the line under a cover says: the rows' captions, plus "stars" for the small covers (no title). */
export type Caption = StatsRow["caption"] | "stars";

interface Props {
	card: EntryCard;
	width: number;
	caption: Caption;
	bind: Bind;
}

/**
 * A cover in a Stats row: the cover, a one-line title and a line that says why it's here (its
 * stars, its year, its kind). Part of the page's selection (lib/selection.ts): pointing at it
 * selects it, one click opens the work. Rows animate in by this class (stats/reveal.ts).
 */
export const StatCover = memo(function StatCover({ card, width, caption, bind }: Props) {
	const glow = card.coverColor ?? placeholderColor(card.title, card.kind);
	const love = card.loved ? <span className="love">♥</span> : null;
	const stars = card.rating ? <Stars className="stars-s" rating={card.rating} provisional={card.provisional} /> : null;
	let line;
	if (caption === "year") line = <span>{card.year ?? ""}</span>;
	else if (caption === "kindYear") line = <span>{kindYear(card.kind, card.year)}</span>;
	else if (caption === "times")
		line = (
			<>
				<span className="st-times">×{card.timesCompleted}</span>
				{stars}
				{love}
			</>
		);
	// The small covers have room for the stars only.
	else if (caption === "stars") line = stars;
	else
		line = (
			<>
				{stars ?? <span className="st-unrated">Unrated</span>}
				{love}
			</>
		);
	return (
		<div className="card st-card" style={{ width, ["--c" as string]: glow }} title={card.title} {...bind}>
			<div className="card-art" style={{ height: Math.round(width * 1.5) }}>
				<Cover title={card.title} kind={card.kind} src={coverSrc(card, width)} width={width} dashed={card.provisional} creator={card.creator} vt={`cv-${card.workId}`} />
			</div>
			{caption !== "stars" && <div className="st-ct">{card.title}</div>}
			<div className="st-cs">{line}</div>
		</div>
	);
}, same);

function same(a: Props, b: Props) {
	return a.card === b.card && a.width === b.width && a.caption === b.caption && a.bind["aria-selected"] === b.bind["aria-selected"] && a.bind.onClick === b.bind.onClick;
}
