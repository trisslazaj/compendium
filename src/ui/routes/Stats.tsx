import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { EntryCard, StatsView } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { PageChrome } from "../components/Shell";
import { useGridSelection, useOpenWork } from "../lib/selection";
import { viewTransition } from "../lib/motion";
import { cardKey, StatsHero, StatsSectionView } from "./stats/Portrait";
import { ByYear, monthKey } from "./stats/ByYear";
import { useReveal } from "./stats/reveal";

// Stats (docs/design/README.md, "Stats"; SPEC.md, "Stats"), in two parts on one scrolling page:
// 1. a written portrait of the whole library that needs no dates: sentences with covers as the
//    evidence, opening over a wash of your favourite covers;
// 2. by year, for the years with a dated finish, with a line about the undated ones.
// No charts, tiles or boxes. The sentences are written by the core (src/core/stats.ts and
// statsPortrait.ts); the pieces of the page are in routes/stats/.

// The year and the provisional choice survive leaving Stats and coming back.
const memory: { year: number | null; includeProvisional: boolean } = { year: null, includeProvisional: false };

type Item = EntryCard & { key: string };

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

	// One selection for every cover on the page, in reading order: the portrait's rows, then the months.
	const items = useMemo<Item[]>(() => {
		if (!view) return [];
		const portrait = view.sections.flatMap((s) => s.rows.flatMap((r) => r.cards.map((c) => ({ ...c, key: cardKey(s, r, c) }))));
		const months = view.months.flatMap((m) => m.cards.map((c) => ({ ...c, key: monthKey(c) })));
		return [...portrait, ...months];
	}, [view]);
	const openWork = useOpenWork();
	const sel = useGridSelection(items, { onOpen: (c) => void openWork(c.workId), openOnClick: true });

	const page = useRef<HTMLDivElement>(null);
	useReveal(page, view?.sections);

	const opening = view?.sections.find((s) => s.id === "library");
	const rest = view?.sections.filter((s) => s.id !== "library") ?? [];

	return (
		<>
			<PageChrome title="Stats" />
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
			{!view && !stats.error && <p className="page quiet">Loading…</p>}
			{view?.empty && <EmptyStats />}
			{view && !view.empty && (
				<>
					{opening && <StatsHero section={opening} covers={view.hero} />}
					<div ref={page} className="page st">
						{rest.map((s) => (
							<StatsSectionView key={s.id} section={s} bind={sel.bind} />
						))}
						{view.provisional > 0 && <ProvisionalLine n={view.provisional} included={includeProvisional} onToggle={toggleProvisional} />}
						<ByYear view={view} onYear={setYear} bind={sel.bind} />
					</div>
				</>
			)}
		</>
	);
}

/**
 * Provisional ratings (on things not finished yet) are left out of everything rating-based unless
 * you count them. The choice is only offered when there are any.
 */
function ProvisionalLine({ n, included, onToggle }: { n: number; included: boolean; onToggle: () => void }) {
	const ratings = n === 1 ? "1 provisional rating" : `${n} provisional ratings`;
	return (
		<p className="st-foot">
			{included ? `${ratings} on unfinished things ${n === 1 ? "is" : "are"} counted here. ` : `${ratings} on unfinished things ${n === 1 ? "isn't" : "aren't"} counted here. `}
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
				<p className="st-empty">
					Stats is written from your library: what you rate highest, who you come back to, when it was all made. Add a few things and it fills in.
				</p>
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
