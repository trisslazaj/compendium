import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { EntryCard, LatelyCard, LatelyDay, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { ContinueBanner } from "../components/ContinueBanner";
import { CoverCard } from "../components/CoverCard";
import { PageChrome } from "../components/Shell";
import { useEntryKeys } from "../lib/cardKeys";
import { setMorphTarget, useReflow } from "../lib/motion";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
import { kindYear } from "../lib/format";
import { kindInfo } from "../lib/kinds";
import { showLibraryTab } from "./Library";
import { StarText } from "../components/Stars";
import { WelcomePresets, WelcomeRestore } from "../components/Welcome";

type Item = EntryCard & { key: string };
type LatelyItem = LatelyCard & { key: string };
type LatelyGroup = Omit<LatelyDay, "cards"> & { cards: LatelyItem[] };

/** The work the banner last opened: coming back to Home from its page, the cover morphs home. */
let bannerOpened: string | null = null;

/** How long, after arriving back, the banner's cover keeps the morph name: the page change's 420 ms, and some. */
const RETURN_MS = 600;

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
		// The banner is the first Continue card, with the details the core sent for it; the shelf
		// has the rest, so the work isn't shown twice.
		const cont = keyed(d?.continue);
		const first = cont[0];
		const banner = first && d?.banner?.entryId === first.entryId ? { card: first, more: d.banner } : null;
		// Lately repeats works (one may also be on a shelf, and in several days), so its keys add the
		// day: selection, Quick Look and opening then find this card, not another copy of the work.
		const lately: LatelyGroup[] = (d?.lately ?? []).map((day) => ({
			...day,
			cards: day.cards.map((c) => ({ ...c, key: `lately-${day.day}-${c.workId}` })),
		}));
		return { banner, cont: banner ? cont.slice(1) : cont, lately, upNext: keyed(d?.upNext) };
	}, [d]);
	// A card that changes shelf (finished, started) slides to its new place; a new work in the
	// banner trades places with it (theme.css cross-fades the rest of the banner).
	const order = (xs: Item[]) => xs.map((c) => c.key).join(",");
	const loaded = useRef(false);
	const [shelves] = useReflow(
		[data],
		`${data.banner?.card.key ?? ""}|${order(data.cont)}|${order(data.lately.flatMap((g) => g.cards))}|${order(data.upNext)}`,
		loaded.current,
	);
	useEffect(() => {
		if (d) loaded.current = true;
	}, [d]);
	// In the order they sit on the page. The banner isn't in the grid: its buttons are plain buttons.
	const items = useMemo(
		() => [...shelves.cont, ...shelves.lately.flatMap((g) => g.cards), ...shelves.upNext],
		[shelves],
	);
	// The selection keeps its card's cover named for the morph into the work page (a layout effect
	// in useGridSelection, run on every render). The banner's cover takes the name instead (the
	// layout effect below runs after it) when the banner opens its work, and on the way back from
	// that page while it moves in; a moment later the selection has it again.
	const bannerCover = useRef<HTMLDivElement>(null);
	const [claim, setClaim] = useState(() => bannerOpened);
	useEffect(() => {
		bannerOpened = null;
	}, []);
	useEffect(() => {
		if (!claim) return;
		const t = setTimeout(() => setClaim(null), RETURN_MS);
		return () => clearTimeout(t);
	}, [claim]);

	// Shelves open on a single click; arrows and Space still work on the selection.
	const sel = useGridSelection(items, {
		onOpen: (c) => {
			setClaim(null);
			void openWork(c.workId);
		},
		onKey: entryKeys.onKey,
		openOnClick: true,
	});
	useLayoutEffect(() => {
		if (claim && claim === shelves.banner?.card.workId && !sel.quickLookOpen) setMorphTarget(bannerCover.current);
	});
	const openBanner = (workId: string) => {
		bannerOpened = workId;
		setClaim(workId);
		setMorphTarget(bannerCover.current);
		void openWork(workId);
	};

	const showAll = (status: Status) => {
		showLibraryTab(status);
		void navigate({ to: "/library" });
	};
	const empty = d?.empty;
	const banner = shelves.banner;

	return (
		<>
			<PageChrome title="Home" />
			{/* Keyed by work: another work gets a fresh banner (and cover element) of its own. */}
			{banner && (
				<ContinueBanner
					key={banner.card.workId}
					card={banner.card}
					more={banner.more}
					coverRef={bannerCover}
					onOpen={() => openBanner(banner.card.workId)}
					onLog={() => entryKeys.bump(banner.card)}
					onFinish={() => entryKeys.setStatus(banner.card, "completed")}
				/>
			)}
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
						{/* Under the banner, the rest of what's in progress; nothing left, no heading. */}
						{(shelves.cont.length > 0 || !banner) && (
							<section className="section">
								<h2 className="sh">Continue</h2>
								{shelves.cont.length ? (
									<Shelf cards={shelves.cont} bind={sel.bind} onPlus={entryKeys.bump} sub={whereAt} />
								) : (
									<p className="quiet">Nothing in progress. Start something from Up Next.</p>
								)}
							</section>
						)}

						{/* A quiet week keeps the heading, so the way to the Diary doesn't vanish with it. */}
						{(shelves.lately.length > 0 || d.hasDiary) && (
							<section className="section">
								<h2 className="sh">
									Lately
									<button type="button" className="sh-link" onClick={() => void navigate({ to: "/diary" })}>
										Show All
									</button>
								</h2>
								{shelves.lately.length ? (
									<LatelyShelf days={shelves.lately} bind={sel.bind} />
								) : (
									<p className="quiet">Nothing in the last week.</p>
								)}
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

/**
 * Continue's second line: where you are. A kind that counts nothing (a movie, a book, a game) has no
 * place to be, so it says what it is instead.
 */
const whereAt = (c: Item) => c.progressLabel ?? (kindInfo(c.kind).unit === "none" ? kindYear(c.kind, c.year) : "Not started");

/** A row of cards. */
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
