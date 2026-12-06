import { useMemo, type CSSProperties } from "react";
import type { EntryCard, TierCard, TierChange } from "../../../shared/rpc";
import { Cover, coverSrc } from "../../components/Cover";
import { Stars } from "../../components/Stars";
import { stars } from "../../lib/format";
import { kindInfo } from "../../lib/kinds";
import { useOpenWork } from "../../lib/selection";
import { Block } from "../stats/Blocks";
import { byMedium, pickWords } from "./tally";

// Under the Tiers scale, three short columns about how you rate (docs/design/README.md, "Tiers"):
// each kind's average beside your average of everything, a few of the things you wrote about what
// you rated, and the ratings you changed. They follow the page's filters, and a column with
// nothing to say isn't there. Everything named opens its work.

/** The most rows in By Medium and in Changed Your Mind. */
const ROWS = 5;

const avg = (rating: number) => (rating / 2).toFixed(1);

export function TierDigest({ cards, changes }: { cards: TierCard[]; changes: TierChange[] }) {
	const openWork = useOpenWork();
	const media = useMemo(() => byMedium(cards), [cards]);
	// A different handful each day.
	const words = useMemo(() => pickWords(cards, Math.floor(Date.now() / 86_400_000)), [cards]);
	// The widest lean fills half the track; a library that rates everything alike still shows small bars.
	const reach = Math.max(1, ...media.rows.map((r) => Math.abs(r.lean)));
	const rows = media.rows.slice(0, ROWS);
	if (rows.length < 2 && !words.length && !changes.length) return null;

	const thumb = (c: EntryCard, width: number) => <Cover title={c.title} kind={c.kind} src={coverSrc(c, width)} width={width} creator={c.creator} />;
	return (
		<div className="tier-digest">
			{rows.length >= 2 && media.overall !== null && (
				<Block title="By Medium" note={`${avg(media.overall)} average overall`}>
					<ol className="td-media">
						{rows.map((r) => {
							const name = kindInfo(r.kind).pluralLabel;
							const off = Math.abs(r.lean / 2).toFixed(1);
							const lean = off === "0.0" ? "the same as your average" : `${off} ${r.lean > 0 ? "above" : "below"} your average`;
							return (
								<li key={r.kind} title={`${name}: ${avg(r.avg)} average of ${r.n} ${r.n === 1 ? "rating" : "ratings"}, ${lean}`}>
									<span>{name}</span>
									<i data-side={r.lean >= 0 ? "above" : "below"} style={{ "--w": `${(Math.abs(r.lean) / reach) * 50}%` } as CSSProperties} aria-hidden="true" />
									<b>{avg(r.avg)}</b>
									<em>{r.n}</em>
								</li>
							);
						})}
					</ol>
				</Block>
			)}
			{words.length > 0 && (
				<Block title="In Your Words">
					<ul className="td-words">
						{words.map((c) => (
							<li key={c.entryId}>
								<button type="button" onClick={() => void openWork(c.workId)} title={`Open ${c.title}`}>
									{thumb(c, 46)}
									<span>
										<q>{c.said}</q>
										<small>
											{c.title}
											{c.rating ? <Stars rating={c.rating} className="stars-s" /> : null}
										</small>
									</span>
								</button>
							</li>
						))}
					</ul>
				</Block>
			)}
			{changes.length > 0 && (
				<Block title="Changed Your Mind">
					<ul className="td-changes">
						{changes.slice(0, ROWS).map(({ card, from, to }) => (
							<li key={card.entryId}>
								<button type="button" onClick={() => void openWork(card.workId)} title={`Open ${card.title}`} aria-label={`${card.title}: ${stars(from)} to ${stars(to)}`}>
									{thumb(card, 28)}
									<span>{card.title}</span>
									<span className="td-was" aria-hidden="true">
										<Stars rating={from} />
									</span>
									<span className="td-arrow" data-way={to > from ? "up" : "down"} aria-hidden="true">
										→
									</span>
									<span className="td-now" aria-hidden="true">
										<Stars rating={to} />
									</span>
								</button>
							</li>
						))}
					</ul>
				</Block>
			)}
		</div>
	);
}
