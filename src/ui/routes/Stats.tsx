import { memo, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { EntryCard, StatsView } from "../../shared/rpc";
import { api } from "../rpc";
import { PageChrome } from "../components/Shell";
import { Cover, coverHeight, placeholderColor } from "../components/Cover";
import { useGridSelection, useOpenWork } from "../lib/selection";
import { viewTransition } from "../lib/motion";
import { Stars } from "../components/Stars";

// Stats as "a year in covers" (docs/design/README.md, "Stats"): year tabs, a big serif year, a
// written lede, the covers finished each month (newest first), an all-time line and a few notes.
// No charts, no tiles. The sentences are written by the core (src/core/stats.ts).

// The year and the provisional toggle survive leaving Stats and coming back.
const memory: { year: number | null; includeProvisional: boolean } = { year: null, includeProvisional: false };

const COVER = 84;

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
	const shownYear = view?.year ?? year;

	const items = useMemo<Item[]>(() => (view?.months ?? []).flatMap((m) => m.cards.map((c) => ({ ...c, key: c.entryId }))), [view]);
	const openWork = useOpenWork();
	const sel = useGridSelection(items, { onOpen: (c) => void openWork(c.workId), openOnClick: true });

	const scope = view ? (
		<>
			<div className="tabs" role="tablist">
				{view.years.map((y) => (
					<button key={y} type="button" role="tab" aria-selected={y === shownYear} className={`tab${y === shownYear ? " on" : ""}`} onClick={() => setYear(y)}>
						{y}
					</button>
				))}
			</div>
			<div className="scope-right">
				<button
					type="button"
					className={`toggle${includeProvisional ? " on" : ""}`}
					aria-pressed={includeProvisional}
					title="Count ratings on unfinished entries in averages and notes"
					onClick={toggleProvisional}
				>
					<b>~</b> Include Provisional Ratings
				</button>
			</div>
		</>
	) : null;

	return (
		<div className="page">
			<PageChrome title="Stats" subtitle={shownYear ? String(shownYear) : undefined} scope={scope} />
			{stats.error && !view && (
				<div className="empty">
					<b>Stats didn't load</b>
					{stats.error instanceof Error ? stats.error.message : String(stats.error)}
					<div className="actions">
						<button type="button" className="btn" onClick={() => void stats.refetch()}>
							Try Again
						</button>
					</div>
				</div>
			)}
			{!view && !stats.error && <p className="quiet">Loading…</p>}
			{view && (
				<div className="max-w-[980px]">
					<h1 className="serif m-0 text-[44px] font-semibold leading-none tracking-[-0.01em]">{view.year}</h1>
					<p className="serif mb-7 mt-3 max-w-[640px] text-[17px] leading-[1.5] text-text-2">{view.lede}</p>

					<div>
						{view.months.map((m) =>
							m.cards.length ? (
								<div key={m.month} className="grid grid-cols-[120px_minmax(0,1fr)] gap-4 border-t border-line py-3.5">
									<div className="pt-0.5 text-[13px] font-semibold">{m.label}</div>
									<div className="tcovers">
										{m.cards.map((c) => (
											<StatCard key={c.entryId} card={c} {...sel.bind(c.entryId)} />
										))}
									</div>
								</div>
							) : (
								<div key={m.month} className="grid grid-cols-[120px_minmax(0,1fr)] gap-4 border-t border-line py-2.5">
									<div className="text-[13px] font-medium text-text-3">{m.label}</div>
									<span className="text-text-3">—</span>
								</div>
							),
						)}
					</div>

					{view.undated > 0 && (
						<p className="quiet mt-4">
							{view.undated === 1
								? "1 finished entry has no finish date, so it isn't in any month. "
								: `${view.undated} finished entries have no finish date, so they aren't in any month. `}
							<Link to="/roughly-when" className="text-accent hover:underline">
								Roughly when?
							</Link>
						</p>
					)}

					<p className="mt-[26px] border-t border-line pt-3.5 text-[12.5px] text-text-3">All time: {view.allTime}</p>

					{view.notes.length > 0 && (
						<ul className="mt-3 flex max-w-[640px] flex-col gap-1.5 text-[13px] leading-[1.5] text-text-2">
							{view.notes.map((n) => (
								<li key={n}>{n}</li>
							))}
						</ul>
					)}
				</div>
			)}
		</div>
	);
}

/**
 * Shows the latest stats, but swaps them inside a view transition: a new year fades and rises like
 * a page change; the same year (provisional toggle, a refresh) moves only what changed.
 */
function useAnimatedView(data: StatsView | undefined): StatsView | undefined {
	const [shown, setShown] = useState(data);
	useEffect(() => {
		if (!data || data === shown) return;
		if (!shown) return setShown(data);
		void viewTransition(() => flushSync(() => setShown(data)), data.year !== shown.year ? "nav" : "reflow");
	}, [data, shown]);
	return shown ?? data;
}

interface CardProps {
	card: EntryCard;
	"data-sel-key"?: string;
	"aria-selected"?: boolean;
	onClick?: () => void;
	onDoubleClick?: () => void;
}

/** A small cover with its title and rating; one click opens the work. */
const StatCard = memo(function StatCard({ card, ...sel }: CardProps) {
	return (
		<div className="card tier" style={{ width: COVER, ["--c" as string]: card.coverColor ?? placeholderColor(card.title, card.kind) }} title={card.title} {...sel}>
			<div className="card-art" style={{ height: coverHeight(card.kind, COVER) }}>
				<Cover title={card.title} kind={card.kind} src={card.thumb} width={COVER} dashed={card.provisional} creator={card.creator} vt={`cv-${card.workId}`} />
			</div>
			<div className="card-t">{card.title}</div>
			<div className="card-s">
				<span>{card.rating ? <Stars className="stars-s" rating={card.rating} provisional={card.provisional} /> : "Unrated"}</span>
				{card.loved && <span className="love">♥</span>}
			</div>
		</div>
	);
});
