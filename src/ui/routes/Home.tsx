import { Fragment, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { EntryCard, LatelyCard, LatelyDay, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { CoverCard } from "../components/CoverCard";
import { PageChrome } from "../components/Shell";
import { useEntryKeys } from "../lib/cardKeys";
import { useReflow } from "../lib/motion";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
import { kindYear, longToday } from "../lib/format";
import { kindLabel } from "../lib/kinds";
import { showLibraryTab } from "./Library";
import { StarText, Stars } from "../components/Stars";
import { WelcomePresets, WelcomeRestore } from "../components/Welcome";

type Item = EntryCard & { key: string };
type LatelyItem = LatelyCard & { key: string };
type LatelyGroup = Omit<LatelyDay, "cards"> & { cards: LatelyItem[] };

/** Home: what you're in the middle of, what you did lately, what's next. */
export function HomePage() {
	const { setPaletteOpen } = useUiActions();
	const navigate = useNavigate();
	const openWork = useOpenWork();
	const entryKeys = useEntryKeys();
	// Keyed under "library" so every entry change (which refreshes the library) refreshes Home too.
	const home = useQuery({ queryKey: ["library", "home"], queryFn: () => api.getHome({}) });
	const d = home.data;

	const data = useMemo(() => {
		const keyed = (cards: EntryCard[] = []): Item[] => cards.map((c) => ({ ...c, key: c.workId }));
		// Lately repeats works (one may also be on a shelf, and in several days), so its keys add the
		// day: selection, Quick Look and opening then find this card, not another copy of the work.
		const lately: LatelyGroup[] = (d?.lately ?? []).map((day) => ({
			...day,
			cards: day.cards.map((c) => ({ ...c, key: `lately-${day.day}-${c.workId}` })),
		}));
		return { cont: keyed(d?.continue), lately, finished: keyed(d?.finished), upNext: keyed(d?.upNext) };
	}, [d]);
	// A card that changes shelf (finished, started) slides to its new place.
	const order = (xs: Item[]) => xs.map((c) => c.key).join(",");
	const loaded = useRef(false);
	const [shelves] = useReflow(
		[data],
		`${order(data.cont)}|${order(data.lately.flatMap((g) => g.cards))}|${order(data.finished)}|${order(data.upNext)}`,
		loaded.current,
	);
	useEffect(() => {
		if (d) loaded.current = true;
	}, [d]);
	// In the order they sit on the page.
	const items = useMemo(
		() => [...shelves.cont, ...shelves.lately.flatMap((g) => g.cards), ...shelves.finished, ...shelves.upNext],
		[shelves],
	);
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
							<WelcomeRestore />
						</div>
						<WelcomePresets />
					</div>
				)}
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

						{shelves.lately.length > 0 && (
							<section className="section">
								<h2 className="sh">
									Lately
									<button type="button" className="sh-link" onClick={() => void navigate({ to: "/diary" })}>
										Show All
									</button>
								</h2>
								<LatelyShelf days={shelves.lately} bind={sel.bind} />
							</section>
						)}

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
												<Stars className="stars-s" rating={c.rating} /> · {kindLabel(c.kind)}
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

/**
 * Lately: one shelf, its cards grouped by day under the diary's day labels. Each card says what
 * happened that day ("Watched 3 episodes", "Finished · ★★★★½"); when that leaves something out,
 * hovering shows the whole day. No round +: that belongs to Continue. data-vt-repeat tells
 * lib/motion that these covers give way to the same work on another shelf.
 */
function LatelyShelf({ days, bind }: { days: LatelyGroup[]; bind: GridSelection["bind"] }) {
	return (
		<div className="shelf" data-vt-repeat>
			{days.map((day) => (
				<div key={day.day} className="shelf-day">
					<div className="dday">{day.label}</div>
					<div className="shelf-day-cards">
						{day.cards.map((c) => (
							<CoverCard
								key={c.key}
								card={c}
								bind={bind(c.key)}
								sub={<StarText text={c.short} starClass="stars-s" />}
								tip={c.text !== c.short ? c.text : undefined}
							/>
						))}
					</div>
				</div>
			))}
		</div>
	);
}
