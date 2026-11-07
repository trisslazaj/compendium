import { Fragment, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { DiaryDay, EntryCard, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { Cover } from "../components/Cover";
import { CoverCard } from "../components/CoverCard";
import { PageChrome } from "../components/Shell";
import { useEntryKeys } from "../lib/cardKeys";
import { useReflow } from "../lib/motion";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
import { KIND_LABEL, kindYear, longToday, stars } from "../lib/format";
import { showLibraryTab } from "./Library";

type Item = EntryCard & { key: string };

/** Home: what you're in the middle of, what you did lately, what's next. */
export function HomePage() {
	const { setPaletteOpen } = useUiActions();
	const navigate = useNavigate();
	const openWork = useOpenWork();
	const entryKeys = useEntryKeys();
	// Keyed under "library" so every entry change (which refreshes the library) refreshes Home too.
	const home = useQuery({ queryKey: ["library", "home"], queryFn: () => api.getHome({}) });
	const d = home.data;
	const review = useQuery({ queryKey: ["review"], queryFn: () => api.listReview({}), select: (r) => r.items.length });

	const data = useMemo(() => {
		const keyed = (cards: EntryCard[] = []): Item[] => cards.map((c) => ({ ...c, key: c.workId }));
		return { cont: keyed(d?.continue), finished: keyed(d?.finished), upNext: keyed(d?.upNext) };
	}, [d]);
	// A card that changes shelf (finished, started) slides to its new place.
	const order = (xs: Item[]) => xs.map((c) => c.key).join(",");
	const loaded = useRef(false);
	const [shelves] = useReflow([data], `${order(data.cont)}|${order(data.finished)}|${order(data.upNext)}`, loaded.current);
	useEffect(() => {
		if (d) loaded.current = true;
	}, [d]);
	const items = useMemo(() => [...shelves.cont, ...shelves.finished, ...shelves.upNext], [shelves]);
	// Shelves open on a single click; arrows and Space still work on the selection.
	const sel = useGridSelection(items, { onOpen: (c) => void openWork(c.workId), onKey: entryKeys.onKey, openOnClick: true });

	const showAll = (status: Status) => {
		showLibraryTab(status);
		void navigate({ to: "/library" });
	};
	const empty = d && !d.continue.length && !d.waiting.length && !d.lately.length && !d.finished.length && !d.upNext.length;

	return (
		<>
			<PageChrome title="Home" subtitle={longToday()} />
			<div className="page">
				{home.error && <p className="text-danger">{String(home.error)}</p>}
				{empty && (
					<div className="empty">
						<b>Welcome to Compendium</b>
						Add what you're reading, watching and playing, or bring in your list.
						<div className="actions">
							<button type="button" className="btn-primary" onClick={() => setPaletteOpen(true)}>
								Search or Add
							</button>
							<Link to="/import" className="btn">
								Import
							</Link>
						</div>
					</div>
				)}
				{review.data ? (
					<Link
						to="/review"
						className="mb-6 flex items-center gap-3 rounded-lg border border-accent/30 bg-accent/10 px-4 py-2.5 text-[13px] text-text transition-colors hover:bg-accent/15"
					>
						<span className="grid h-5 min-w-5 place-items-center rounded-full px-1.5 bg-accent text-[11px] font-semibold text-white">{review.data}</span>
						<span className="flex-1">
							{review.data === 1 ? "1 imported line needs" : `${review.data} imported lines need`} your call: pick the right match and they're in.
						</span>
						<span className="text-accent">Review ›</span>
					</Link>
				) : null}
				{d && !empty && (
					<>
						<section className="section">
							<h2 className="sh">Continue</h2>
							{shelves.cont.length ? (
								<Shelf cards={shelves.cont} bind={sel.bind} onPlus={entryKeys.bump} sub={(c) => c.progressLabel ?? kindYear(c.kind, c.year)} />
							) : (
								<p className="quiet">Nothing in progress. Start something from Up Next.</p>
							)}
							{d.waiting.length > 0 && (
								<p className="waiting">
									Waiting on new releases:{" "}
									{d.waiting.map((c, i) => (
										<Fragment key={c.entryId}>
											{i > 0 && ", "}
											<button type="button" onClick={() => void openWork(c.workId)}>
												{c.title}
											</button>
											{c.status === "hiatus" && " (on hiatus)"}
										</Fragment>
									))}
								</p>
							)}
						</section>

						<section className="section">
							<h2 className="sh">Lately</h2>
							{d.lately.length ? <Diary days={d.lately} onOpen={(id) => void openWork(id)} /> : <p className="quiet">Your diary fills in as you read, watch and play.</p>}
						</section>

						{shelves.finished.length > 0 && (
							<section className="section">
								<h2 className="sh">
									Recently Finished
									<button type="button" className="sh-link" onClick={() => showAll("completed")}>
										Show All
									</button>
								</h2>
								<Shelf
									cards={shelves.finished}
									bind={sel.bind}
									sub={(c) =>
										c.rating ? (
											<>
												<span className="stars-s">{stars(c.rating)}</span> · {KIND_LABEL[c.kind]}
											</>
										) : (
											kindYear(c.kind, c.year)
										)
									}
								/>
							</section>
						)}

						{shelves.upNext.length > 0 && (
							<section className="section">
								<h2 className="sh">
									Up Next
									<button type="button" className="sh-link" onClick={() => showAll("backlog")}>
										Show All
									</button>
								</h2>
								<Shelf cards={shelves.upNext} bind={sel.bind} sub={(c) => kindYear(c.kind, c.year)} />
							</section>
						)}
					</>
				)}
			</div>
		</>
	);
}

function Shelf({
	cards,
	bind,
	sub,
	onPlus,
}: {
	cards: Item[];
	bind: GridSelection["bind"];
	sub: (c: Item) => ReactNode;
	onPlus?: (c: EntryCard) => void;
}) {
	return (
		<div className="shelf">
			{cards.map((c) => (
				<CoverCard key={c.key} card={c} bind={bind(c.key)} sub={sub(c)} onPlus={onPlus} />
			))}
		</div>
	);
}

/** "Read Ch. 42 · Loved · Rated ~★★★★½", with the stars in the accent. */
function DiaryText({ text }: { text: string }) {
	return (
		<>
			{text.split(/(~?[★½]+)/).map((part, i) =>
				/^~?[★½]+$/.test(part) ? (
					<span key={i} className="st">
						{part}
					</span>
				) : (
					part
				),
			)}
		</>
	);
}

function Diary({ days, onOpen }: { days: DiaryDay[]; onOpen: (workId: string) => void }) {
	return (
		<div className="diary">
			{days.map((day) => (
				<div key={day.day} className="dgroup">
					<div className="dday">{day.label}</div>
					<div>
						{day.lines.map((l) => (
							<button key={l.entryId} type="button" className="drow" onClick={() => onOpen(l.workId)}>
								<Cover title={l.title} kind={l.kind} src={l.thumb} width={l.kind === "album" ? 30 : 22} className="flat" />
								<b>{l.title}</b>
								<span className="what">
									<DiaryText text={l.text} />
								</span>
								<span className="kind">{KIND_LABEL[l.kind]}</span>
							</button>
						))}
					</div>
				</div>
			))}
		</div>
	);
}
