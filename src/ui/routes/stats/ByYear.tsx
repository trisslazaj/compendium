import { useLayoutEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import type { StatsMonth, StatsView } from "../../../shared/rpc";
import type { GridSelection } from "../../lib/selection";
import { ROW_COVER } from "./Portrait";
import { settle } from "./reveal";
import { StatCover } from "./StatCover";

// Part 2 of Stats: by year, for the years with a dated finish. Over it, when finished things have no
// date, one quiet line says so and links to Roughly when?, where they can be dated in bulk. Then the
// year in big serif type with the other years beside it, the lede, and the covers finished each
// month, newest first. A run of empty months folds into one row ("February–October").

export const monthKey = (c: { entryId: string }) => `year/${c.entryId}`;

interface Row {
	key: string;
	label: string;
	month: StatsMonth | null; // null: a run of empty months
}

/** Months with covers stay as they are; each run of empty ones becomes one row. */
function fold(months: StatsMonth[]): Row[] {
	const out: Row[] = [];
	let run: StatsMonth[] = [];
	const flush = () => {
		if (!run.length) return;
		const newest = run[0]!.label;
		const oldest = run.at(-1)!.label;
		out.push({ key: run.map((m) => m.month).join(","), label: run.length === 1 ? newest : `${oldest}–${newest}`, month: null });
		run = [];
	};
	for (const m of months) {
		if (m.cards.length) {
			flush();
			out.push({ key: m.month, label: m.label, month: m });
		} else run.push(m);
	}
	flush();
	return out;
}

export function ByYear({ view, onYear, bind }: { view: StatsView; onYear: (y: number) => void; bind: GridSelection["bind"] }) {
	const body = useRef<HTMLDivElement>(null);
	const shownYear = useRef(view.year);
	// Another year: its lede and months fade and rise into place (the portrait above stays still).
	useLayoutEffect(() => {
		if (view.year !== shownYear.current) settle(body.current);
		shownYear.current = view.year;
	}, [view.year]);

	if (!view.undatedLine && view.year === null) return null;
	const undated = view.undatedLine && (
		<p className="st-undated">
			{view.undatedLine}{" "}
			<Link to="/roughly-when" className="st-link">
				Roughly when?
			</Link>
		</p>
	);
	return (
		<section className="st-part">
			<div className="eyebrow st-eye">By Year</div>
			{undated}
			{view.year !== null && (
				<>
					<div className="st-yhead">
						<h2 className="st-year">{view.year}</h2>
						{view.years.length > 1 && (
							<div className="st-yalt">
								{view.years
									.filter((y) => y !== view.year)
									.map((y) => (
										<button key={y} type="button" title={`Show ${y}`} onClick={() => onYear(y)}>
											{y}
										</button>
									))}
							</div>
						)}
					</div>
					<div ref={body}>
						<p className="st-lede">{view.lede}</p>
						<div className="st-months">
							{fold(view.months).map((r) =>
								r.month ? (
									<div key={r.key} className="st-month">
										<div className="ml">{r.label}</div>
										<div className="st-covers">
											{r.month.cards.map((c) => (
												<StatCover key={c.entryId} card={c} width={ROW_COVER} caption="rating" bind={bind(monthKey(c))} />
											))}
										</div>
									</div>
								) : (
									<div key={r.key} className="st-month none">
										<div className="ml">{r.label}</div>
										<span aria-label="Nothing">—</span>
									</div>
								),
							)}
						</div>
					</div>
				</>
			)}
		</section>
	);
}
