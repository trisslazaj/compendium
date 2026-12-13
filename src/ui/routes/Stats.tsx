import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { StatsFact, StatsSection, StatsSectionId, StatsView } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { CoverCard } from "../components/CoverCard";
import { PageChrome } from "../components/Shell";
import { Wave } from "../components/Wave";
import { kindYear } from "../lib/format";
import { useGridSelection, useOpenWork } from "../lib/selection";
import { viewTransition } from "../lib/motion";
import { yearPeek } from "../lib/peek";
import { Block, Counts, Facts, RatingBars } from "./stats/Blocks";
import { yearCards, Years, YearShelf } from "./stats/ByYear";

// Stats (docs/design/README.md, "Stats"; SPEC.md, "Stats"): everything on one page, nothing to
// open. Across the top, a wave that follows the chosen year (components/Wave.tsx); under it the
// years as bars (point at one for a note about it) beside a few odd facts about the library; then the shelf of the year you choose, a
// grid of short lists (ratings, genres, creators, decades, countries, where things stand) and the
// shelf of what you rate highest. The backlog isn't counted: it's one row. The counts come from
// the core (src/core/stats.ts, statsSections.ts and statsOdds.ts); the pieces are in routes/stats/.

// The year and the provisional choice survive leaving Stats and coming back.
const memory: { year: number | null; includeProvisional: boolean } = { year: null, includeProvisional: false };

/** Where things stand, as the page words it. */
const STANDING: Record<StatsView["standing"][number]["key"], string> = { completed: "Finished", in_progress: "In Progress", on_hold: "On Hold", dropped: "Dropped" };

/** The lists of the lower grid, in page order, under the names the page gives them. */
const LISTS: [StatsSectionId, string][] = [
	["genres", "Genres"],
	["creators", "Creators"],
	["decades", "Decades"],
	["countries", "Countries"],
];

/** The most rows Odds and Ends shows: the core sends its facts in the order of preference. */
const ODD_ROWS = 8;

/** A section's one number, as the small text beside its block's name: "150 things". */
const noteOf = (s: StatsSection) => (s.figure ? `${s.figure.value} ${s.figure.label}` : undefined);

export function StatsPage() {
	const [year, setYearState] = useState<number | null>(memory.year);
	const [includeProvisional, setProvState] = useState(memory.includeProvisional);
	const setYear = (y: number) => {
		memory.year = y;
		setYearState(y);
	};
	const toggleProvisional = () => {
		memory.includeProvisional = !includeProvisional;
		setProvState(!includeProvisional);
	};

	const stats = useQuery({
		queryKey: ["stats", year, includeProvisional],
		queryFn: () => api.getStats({ year, includeProvisional }),
		placeholderData: (prev) => prev,
	});
	const view = useAnimatedView(stats.data);
	const part = (id: StatsSectionId) => view?.sections.find((s) => s.id === id);
	const ratings = part("ratings");
	const top = part("top");

	// The selection is the covers on the page's two shelves: the year's, then the highest rated.
	const best = useMemo(() => (top?.cards ?? []).map((c) => ({ ...c, key: `top/${c.entryId}` })), [top]);
	const items = useMemo(() => (view ? [...yearCards(view), ...best] : []), [view, best]);
	const openWork = useOpenWork();
	const sel = useGridSelection(items, { onOpen: (c) => void openWork(c.workId), openOnClick: true });

	const said = (n: number) => n.toLocaleString("en-US");
	const standing: StatsFact[] = (view?.standing ?? []).map((x) => ({ key: x.key, label: STANDING[x.key], value: said(x.n), detail: null }));
	if (view && view.backlog > 0) standing.push({ key: "backlog", label: "Waiting in the Backlog", value: said(view.backlog), detail: null });

	return (
		<>
			<PageChrome title="Stats" tools={<Link className="thread-link" to="/tiers">Tiers ↗</Link>} />
			{stats.error && !view && (
				<div className="page">
					<div className="empty">
						<b>Stats didn't load</b>
						{stats.error instanceof Error ? stats.error.message : String(stats.error)}
						<div className="actions">
							<button type="button" className="btn" onClick={() => void stats.refetch()}>
								Try Again
							</button>
						</div>
					</div>
				</div>
			)}
			{view?.empty && <EmptyStats />}
			{view && !view.empty && (
				<div className="page st-page">
					{view.year !== null && <YearWave view={view} />}
					<div className="st-head">
						{view.yearCounts.length > 0 && <Years view={view} onYear={setYear} />}
						{view.odds.length > 0 && (
							<Block title="Odds and Ends">
								<Facts list={view.odds.slice(0, ODD_ROWS)} />
							</Block>
						)}
					</div>
					<YearShelf view={view} bind={sel.bind} />
					<div className="st-grid">
						{ratings && (ratings.spread || view.provisional > 0) && (
							<Block title="Ratings" note={noteOf(ratings)}>
								{ratings.spread && <RatingBars bars={ratings.spread} />}
								{view.provisional > 0 && <ProvisionalLine n={view.provisional} included={includeProvisional} onToggle={toggleProvisional} />}
							</Block>
						)}
						{LISTS.map(([id, title]) => {
							const s = part(id);
							return s && s.list.length > 0 ? (
								<Block key={id} title={title}>
									<Counts list={s.list} />
								</Block>
							) : null;
						})}
						{standing.length > 0 && (
							<Block title="Status">
								<Facts list={standing} />
							</Block>
						)}
					</div>
					{top && best.length > 0 && (
						<section className="section">
							<h2 className="sh">
								Highest Rated
								{top.figure && <span>{noteOf(top)}</span>}
							</h2>
							<div className="shelf">
								{best.map((c) => (
									<CoverCard key={c.entryId} card={c} bare bind={sel.bind(c.key)} sub={kindYear(c.kind, c.year)} />
								))}
							</div>
						</section>
					)}
				</div>
			)}
		</>
	);
}

/**
 * The wave across the top: a line for each kind of thing finished in the year the pointer is on in
 * the chart, else in the chosen year; livelier the more there was, and still for an empty year.
 */
function YearWave({ view }: { view: StatsView }) {
	const peeked = useSyncExternalStore(yearPeek.subscribe, yearPeek.get);
	const year = view.yearCounts.find((y) => y.year === (peeked ?? view.year));
	const peak = Math.max(1, ...view.yearCounts.map((y) => y.n));
	return <Wave shares={year?.kinds ?? []} energy={(year?.n ?? 0) / peak} className="st-wave" />;
}

/**
 * Provisional ratings (on things not finished yet) are left out of everything rating-based unless
 * you count them. The choice is only offered when there are any.
 */
function ProvisionalLine({ n, included, onToggle }: { n: number; included: boolean; onToggle: () => void }) {
	const ratings = n === 1 ? "1 provisional rating" : `${n} provisional ratings`;
	return (
		<p className="st-foot">
			{included ? `${ratings} ${n === 1 ? "is" : "are"} counted. ` : `${ratings} ${n === 1 ? "isn't" : "aren't"} counted. `}
			<button type="button" className="st-link" onClick={onToggle}>
				{included ? "Leave Out" : "Count Them"}
			</button>
		</p>
	);
}

function EmptyStats() {
	const { setPaletteOpen } = useUiActions();
	return (
		<div className="page">
			<div className="empty">
				<b>Nothing to describe yet</b>
				Add a few things and this fills in.
				<div className="actions">
					<button type="button" className="btn-primary" onClick={() => setPaletteOpen(true)}>
						Search or Add
					</button>
					<Link to="/import" className="btn">
						Import
					</Link>
				</div>
			</div>
		</div>
	);
}

/**
 * Shows the latest stats. A change on the same year (counting provisional ratings, a refresh after
 * an edit) happens inside a reflow, so covers that move slide to their new places; another year
 * swaps at once and the year part settles in by itself (stats/ByYear.tsx).
 */
function useAnimatedView(data: StatsView | undefined): StatsView | undefined {
	const [shown, setShown] = useState(data);
	useEffect(() => {
		if (!data || data === shown) return;
		if (!shown || data.year !== shown.year) return setShown(data);
		void viewTransition(() => flushSync(() => setShown(data)), "reflow");
	}, [data, shown]);
	return shown ?? data;
}
