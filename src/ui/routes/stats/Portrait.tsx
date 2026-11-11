import type { EntryCard, StatsRow, StatsSection, StatsSectionId, StatsSpreadBar } from "../../../shared/rpc";
import { placeholderColor, previewSrc } from "../../components/Cover";
import { stars } from "../../lib/format";
import type { GridSelection } from "../../lib/selection";
import { StatCover, type Caption } from "./StatCover";

// Part 1 of Stats: the portrait (docs/design/README.md, "Stats"). Each section is a small eyebrow,
// one sentence set large in the serif, a few plain sentences under it, and covers as the evidence.
// The core writes every sentence (src/core/statsPortrait.ts); this only lays them out.

/** Cover widths: rows, and the smaller covers in the creators' blocks. */
export const ROW_COVER = 84;
const BLOCK_COVER = 54;

const EYEBROW: Record<StatsSectionId, string> = {
	library: "Your Library",
	top: "Highest Rated",
	loved: "Loved",
	ratings: "How You Rate",
	creators: "Who You Return To",
	genres: "Genres",
	decades: "When It's From",
	countries: "Where It's From",
	backlog: "The Backlog",
	endings: "Finishing",
};

/** A card's key in the page's one selection: section, row and entry, since a work can be in several rows. */
export const cardKey = (s: StatsSection, r: StatsRow, c: EntryCard) => `${s.id}/${r.key}/${c.entryId}`;

/**
 * The opening, edge to edge under the toolbar like Home's banner: the library's sentences over a
 * wash made from your favourite covers, blurred (with a cover colour behind each, for the ones
 * without art). Not part of the selection.
 */
export function StatsHero({ section, covers }: { section: StatsSection; covers: EntryCard[] }) {
	return (
		<section className="st-hero">
			<div className="st-hero-art" aria-hidden>
				<div className="st-hero-strip">
					{covers.map((c) => (
						<span key={c.entryId} style={{ background: c.coverColor ?? placeholderColor(c.title, c.kind) }}>
							{c.thumb && <img src={previewSrc(c.thumb)} alt="" decoding="async" draggable={false} />}
						</span>
					))}
				</div>
			</div>
			<div className="st-hero-text">
				<h1 className="st-hero-say">{section.statement}</h1>
				{section.detail && <p className="st-hero-more">{section.detail}</p>}
			</div>
		</section>
	);
}

export function StatsSectionView({ section, bind }: { section: StatsSection; bind: GridSelection["bind"] }) {
	const s = section;
	return (
		<section className="st-sec" data-reveal>
			<div className="eyebrow st-eye">{EYEBROW[s.id]}</div>
			<h2 className="st-say">{s.statement}</h2>
			{s.detail && <p className="st-more">{s.detail}</p>}
			{s.spread && <Spread bars={s.spread} />}
			{s.rows.length > 0 &&
				(s.id === "countries" ? (
					// One shelf, the covers grouped under each country's name (Home's Lately pattern).
					<div className="st-rows">
						<div className="st-covers">
							{s.rows.map((r) => (
								<div key={r.key} className="st-group">
									<div className="st-gl">{r.label}</div>
									<div className="st-group-cards">
										{r.cards.map((c) => (
											<StatCover key={c.entryId} card={c} width={ROW_COVER} caption={r.caption} bind={bind(cardKey(s, r, c))} />
										))}
									</div>
								</div>
							))}
						</div>
					</div>
				) : s.id === "creators" ? (
					<div className="st-blocks">
						{s.rows.map((r) => (
							<div key={r.key} className="st-block">
								<Label row={r} />
								<Covers section={s} row={r} width={BLOCK_COVER} caption="stars" bind={bind} />
							</div>
						))}
					</div>
				) : (
					<div className="st-rows">
						{s.rows.map((r) =>
							r.label ? (
								<div key={r.key} className="st-row">
									<Label row={r} />
									<Covers section={s} row={r} width={ROW_COVER} caption={r.caption} bind={bind} />
								</div>
							) : (
								<Covers key={r.key} section={s} row={r} width={ROW_COVER} caption={r.caption} bind={bind} />
							),
						)}
					</div>
				))}
		</section>
	);
}

function Label({ row }: { row: StatsRow }) {
	return (
		<div className="st-lab">
			<b>{row.label}</b>
			{row.sub && <span>{row.sub}</span>}
		</div>
	);
}

function Covers({ section, row, width, caption, bind }: { section: StatsSection; row: StatsRow; width: number; caption: Caption; bind: GridSelection["bind"] }) {
	return (
		<div className={`st-covers${width < ROW_COVER ? " sm" : ""}`}>
			{row.cards.map((c) => (
				<StatCover key={c.entryId} card={c} width={width} caption={caption} bind={bind(cardKey(section, row, c))} />
			))}
		</div>
	);
}

/**
 * The spread of ratings as one quiet row of thin bars, ★ to ★★★★★, with no axis or box. The run the
 * statement names ("most land between 3½ and 4½") is in the accent, the colour of stars. Each bar
 * says what it is on hover.
 */
function Spread({ bars }: { bars: StatsSpreadBar[] }) {
	const max = Math.max(1, ...bars.map((b) => b.n));
	const say = (b: StatsSpreadBar) => `${stars(b.rating)}: ${b.n}${b.label ? ` · ${b.label}` : ""}`;
	return (
		<div className="st-spread" role="img" aria-label={bars.map(say).join(", ")}>
			<div className="st-bars">
				{bars.map((b) => (
					<i key={b.rating} className={b.common ? "on" : undefined} style={{ height: `${Math.max(3, Math.round((b.n / max) * 100))}%` }} title={say(b)} />
				))}
			</div>
			<div className="st-bar-ends" aria-hidden>
				<span>★</span>
				<span>★★★★★</span>
			</div>
		</div>
	);
}
