import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import type { EntryCard, StatsView, StatsYear } from "../../../shared/rpc";
import { CoverCard } from "../../components/CoverCard";
import { Stars } from "../../components/Stars";
import { kindInfo } from "../../lib/kinds";
import { EASE, reducedMotion } from "../../lib/motion";
import { yearPeek } from "../../lib/peek";
import type { GridSelection } from "../../lib/selection";
import { Block } from "./Blocks";

// Stats by year, in two parts. A bar for every year, as tall as what you finished in it, is how
// you choose one; pointing at a bar (or moving to it with the keyboard) shows a small note about
// that year: how many, of what kinds, the genres most of it shared and how you rated it. The wave
// across the top of the page follows the bar you're on (lib/peek.ts). Under the bars, the chosen
// year's covers on one shelf, newest first. When finished things have no date, one quiet line says
// so and links to Roughly when?, where they can be dated in bulk.

/** The most kinds the note lists; a year with more ends in "and 2 more". */
const NOTE_KINDS = 4;

/** A year's finishes by kind, as the note and a screen reader say them: "10 Games · 4 Movies", "10 Games, 4 Movies". */
function kindsSaid(y: StatsYear, between: string): string {
	// A no-break space after each number, so a line never ends in "1" with its kind on the next.
	const said = y.kinds.slice(0, NOTE_KINDS).map((k) => `${k.n}\u00a0${(k.n === 1 ? kindInfo(k.kind).label : kindInfo(k.kind).pluralLabel).replaceAll(" ", "\u00a0")}`);
	const more = y.kinds.slice(NOTE_KINDS).reduce((sum, k) => sum + k.n, 0);
	return [...said, ...(more ? [`${more}\u00a0more`] : [])].join(between);
}

/** The line about a year's ratings: "4.2 average · 3 with five stars"; "" when nothing in it is rated. */
const ratingSaid = (y: StatsYear) => (y.average ? `${y.average} average${y.fives ? ` · ${y.fives} with five stars` : ""}` : "");

/**
 * The years to choose from, as bars. A year is written in full under its bar where there's room
 * ("2026"), short where there's less ("’26"); with room for neither, only the first, the last and
 * the chosen year are written.
 */
export function Years({ view, onYear }: { view: StatsView; onYear: (y: number) => void }) {
	const dated = new Set(view.years);
	const chart = useRef<HTMLDivElement>(null);
	const note = useRef<HTMLDivElement>(null);
	const [room, setRoom] = useState<"full" | "short" | "none">("short");
	// The bar the pointer or the keyboard is on, by its place in the row; the note keeps the last
	// one's words while it fades out.
	const [at, setAt] = useState<number | null>(null);
	const last = useRef(0);
	if (at !== null) last.current = Math.min(at, view.yearCounts.length - 1);
	const n = view.yearCounts.length;
	useLayoutEffect(() => {
		const el = chart.current;
		if (!el) return;
		const measure = () => {
			const each = el.clientWidth / n;
			setRoom(each >= 34 ? "full" : each >= 22 ? "short" : "none");
		};
		measure();
		const watch = new ResizeObserver(measure);
		watch.observe(el);
		return () => watch.disconnect();
	}, [n]);

	const on = (i: number | null) => {
		setAt(i);
		yearPeek.set(i === null ? null : (view.yearCounts[i]?.year ?? null));
	};
	useEffect(() => () => yearPeek.set(null), []);

	// Put the note over its bar: centred above the bar's top where there's room, else beside the bar.
	useLayoutEffect(() => {
		const box = chart.current;
		const tip = note.current;
		const col = at === null ? null : (box?.children[at] as HTMLElement | undefined);
		if (!box || !tip || !col) return;
		const frame = box.getBoundingClientRect();
		const c = col.getBoundingClientRect();
		const bar = col.firstElementChild!.getBoundingClientRect();
		const w = tip.offsetWidth;
		const h = tip.offsetHeight;
		const middle = c.left + c.width / 2 - frame.left;
		const top = bar.top - frame.top;
		let x = Math.max(0, Math.min(frame.width - w, middle - w / 2));
		let y = top - h - 8;
		if (y < 0) {
			const right = middle + c.width / 2 + 4;
			x = right + w <= frame.width ? right : middle - c.width / 2 - 4 - w;
			y = Math.max(0, Math.min(frame.height - h, top));
		}
		tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
	}, [at, view]);

	const peak = Math.max(1, ...view.yearCounts.map((y) => y.n));
	const shown = view.yearCounts[last.current];
	return (
		<Block title="Finished by Year" wide>
			<div
				ref={chart}
				className="st-cols"
				data-room={room}
				role="group"
				aria-label="Year"
				onPointerMove={(e) => {
					const frame = e.currentTarget.getBoundingClientRect();
					on(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - frame.left) / frame.width) * n))));
				}}
				onPointerLeave={() => on(null)}
			>
				{view.yearCounts.map((y, i) => (
					<button
						key={y.year}
						type="button"
						disabled={!dated.has(y.year)}
						aria-pressed={y.year === view.year}
						aria-label={[`${y.year}: ${y.n} finished`, kindsSaid(y, ", "), y.genres.join(", "), ratingSaid(y)].filter(Boolean).join(". ")}
						data-at={at === i || undefined}
						style={{ "--i": i } as CSSProperties}
						onClick={() => y.year !== view.year && onYear(y.year)}
						onFocus={(e) => e.currentTarget.matches(":focus-visible") && on(i)}
						onBlur={() => on(null)}
					>
						<i style={{ height: y.n ? `${Math.max(4, (y.n / peak) * 100)}%` : 0 }} />
						<span>{room === "full" ? y.year : `’${String(y.year).slice(2)}`}</span>
					</button>
				))}
				{shown && (
					<div ref={note} className="st-note" data-on={at !== null} aria-hidden="true">
						<p>
							<b>{shown.year}</b>
							{shown.n ? `${shown.n} finished` : "Nothing finished"}
						</p>
						{shown.kinds.length > 0 && <p>{kindsSaid(shown, "\u00a0· ")}</p>}
						{shown.genres.length > 0 && <p>{shown.genres.join(", ")}</p>}
						{ratingSaid(shown) && <p>{ratingSaid(shown)}</p>}
					</div>
				)}
			</div>
		</Block>
	);
}

export const yearKey = (c: { entryId: string }) => `year/${c.entryId}`;

/** The covers on the year's shelf, in the order they sit, keyed for the selection. */
export const yearCards = (view: StatsView): (EntryCard & { key: string })[] => view.months.flatMap((m) => m.cards.map((c) => ({ ...c, key: yearKey(c) })));

/** What you finished in the chosen year, on one shelf. With nothing dated at all, only the line about that. */
export function YearShelf({ view, bind }: { view: StatsView; bind: GridSelection["bind"] }) {
	const body = useRef<HTMLDivElement>(null);
	const shownYear = useRef(view.year);
	// Another year: its covers fade and rise into place (the page around them stays still).
	useLayoutEffect(() => {
		if (view.year !== shownYear.current) {
			if (body.current) body.current.scrollLeft = 0;
			settle(body.current);
		}
		shownYear.current = view.year;
	}, [view.year]);

	const cards = yearCards(view);
	const undated = view.undatedLine && (
		<p className="st-foot">
			{view.undatedLine}{" "}
			<Link to="/roughly-when" className="st-link">
				Roughly when?
			</Link>
		</p>
	);
	if (view.year === null) return undated ? <section className="section">{undated}</section> : null;
	return (
		<section className="section">
			<h2 className="sh">
				Finished in {view.year}
				<span>{cards.length}</span>
			</h2>
			<div className="shelf" ref={body}>
				{cards.map((c) => (
					<CoverCard key={c.entryId} card={c} bare bind={bind(c.key)} sub={c.rating ? <Stars className="stars-s" rating={c.rating} provisional={c.provisional} /> : "Unrated"} />
				))}
			</div>
			{undated}
		</section>
	);
}

/** A part that changed in place (another year): its contents fade and rise a little. */
function settle(el: HTMLElement | null) {
	if (!el || reducedMotion() || typeof el.animate !== "function") return;
	el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: EASE });
}
