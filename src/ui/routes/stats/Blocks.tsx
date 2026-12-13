import { Link } from "@tanstack/react-router";
import type { CSSProperties, ReactNode } from "react";
import type { StatsCount, StatsFact, StatsSpreadBar } from "../../../shared/rpc";
import { stars } from "../../lib/format";

// The pieces of Stats' grid (routes/Stats.tsx): a block is a small heading over one short list of
// counts, one chart, or a few rows of plain facts. Nothing opens and nothing is explained in prose;
// the core picks what's in each (src/core/statsSections.ts, statsOdds.ts).

/** One block: its name, the one number that sums it up beside the name, and what's under them. */
export function Block({ title, note, wide, children }: { title: string; note?: string; wide?: boolean; children: ReactNode }) {
	return (
		<section className={wide ? "st-block st-wide" : "st-block"}>
			<h3 className="sh3">
				{title}
				{note && <span>{note}</span>}
			</h3>
			{children}
		</section>
	);
}

/**
 * A short list of counts, each over a thin bar as long as its share of the longest. The largest is
 * in the accent; a row that gathers the rest ("Other", "Earlier", "Elsewhere") never is.
 */
export function Counts({ list }: { list: StatsCount[] }) {
	const longest = Math.max(1, ...list.map((x) => x.n));
	const top = Math.max(0, ...list.filter((x) => x.key !== "rest").map((x) => x.n));
	return (
		<ol className="st-rows">
			{list.map((x, i) => (
				<li key={x.key} data-top={x.key !== "rest" && x.n === top ? true : undefined} style={{ "--w": `${(x.n / longest) * 100}%`, "--i": i } as CSSProperties}>
					<span title={x.label}>{x.label}</span>
					<b>{x.n.toLocaleString("en-US")}</b>
					<i aria-hidden="true" />
				</li>
			))}
		</ol>
	);
}

/**
 * Rows of plain facts with no bars: what it is on the left, the answer on the right, and
 * sometimes a few quieter words after the answer ("Home Alone" "31 years").
 */
export function Facts({ list }: { list: StatsFact[] }) {
	return (
		<dl className="st-facts">
			{list.map((f) => (
				<div key={f.key}>
					<dt>{f.label}</dt>
					<dd title={f.detail ? `${f.value}, ${f.detail}` : f.value}>
						<b>{f.value}</b>
						{f.detail && <span>{f.detail}</span>}
					</dd>
				</div>
			))}
		</dl>
	);
}

/**
 * The spread of ratings as one row of bars, ★ to ★★★★★, with no axis or box. The run most ratings
 * fall in is in the accent, the colour of stars. Each bar says what it is on hover.
 */
export function RatingBars({ bars }: { bars: StatsSpreadBar[] }) {
	const max = Math.max(1, ...bars.map((b) => b.n));
	const say = (b: StatsSpreadBar) => `${stars(b.rating)}: ${b.n}${b.label ? ` · ${b.label}` : ""}`;
	return (
		<div role="group" aria-label="Open a rating in Tiers">
			<div className="st-bars">
				{bars.map((b, i) => (
					<Link to="/tiers" search={{ rating: b.rating }} aria-label={"Open tier " + say(b)} key={b.rating} className={b.common ? "on" : undefined} style={{ height: `${Math.max(3, Math.round((b.n / max) * 100))}%`, "--i": i } as CSSProperties} title={say(b)} />
				))}
			</div>
			<div className="st-ends" aria-hidden="true">
				<span>★</span>
				<span>★★★★★</span>
			</div>
		</div>
	);
}
