import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { BackdropChoice, EntryCard, LatelyCard } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { Backdrop, useContentSize, type Size } from "../components/Backdrop";
import { ContinueBanner } from "../components/ContinueBanner";
import { Cover, coverSrc, placeholderColor } from "../components/Cover";
import { Bookmark } from "../components/Bookmark";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { Stars } from "../components/Stars";
import { WelcomePresets, WelcomeRestore } from "../components/Welcome";
import { useEntryKeys } from "../lib/cardKeys";
import { sunAt } from "../lib/horizon";
import { kindInfo, kindLabel } from "../lib/kinds";
import { setMorphTarget, useReflow } from "../lib/motion";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
import { lookAt } from "./Library";

type Item = EntryCard & { key: string };
type LatelyItem = LatelyCard & { key: string };

/** The page's side margin, the gap between covers and the banner's height, as in folio.css. */
const MARGIN = 28;
const GAP = 18;
const BANNER = 318;
/** The heading, title and line that go with a row of covers. */
const WORDS = 110;

/** Seven covers across, or four in a narrow window, and small enough that both rows fit under the banner. */
function rowsFor({ width, height }: Size): { columns: number; cover: number } {
	const columns = width < 752 ? 4 : 7;
	const column = (width - 2 * MARGIN - (columns - 1) * GAP) / columns;
	return { columns, cover: Math.max(48, Math.floor(Math.min(column, Math.max(84, (height - BANNER - 2 * WORDS) / 3)))) };
}

/** The work the banner last opened: coming back to Home from its page, the cover morphs home. */
let bannerOpened: string | null = null;

/** How long, after arriving back, the banner's cover keeps the morph name: the page change's 420 ms, and some. */
const RETURN_MS = 600;

/** Home: what you're in the middle of, what you did lately, what's next. */
export function HomePage() {
	const { setPaletteOpen, notify } = useUiActions();
	const openWork = useOpenWork();
	const entryKeys = useEntryKeys();
	// Keyed under "library" so every entry change (which refreshes the library) refreshes Home too.
	const home = useQuery({ queryKey: ["library", "home"], queryFn: () => api.getHome({}) });
	const d = home.data;

	const qc = useQueryClient();
	const backdrop = useQuery({ queryKey: ["backdrop"], queryFn: () => api.getBackdrop({}) });
	const size = useContentSize();
	const { columns, cover } = rowsFor(size);

	const data = useMemo(() => {
		const keyed = <C extends EntryCard>(cards: C[] = []) => cards.map((c) => ({ ...c, key: c.workId }));
		// The banner is the first Continue card, with the details the core sent for it; the row under
		// it has the rest, so the work isn't shown twice.
		const cont: Item[] = keyed(d?.continue);
		const first = cont[0];
		const banner = first && d?.banner?.entryId === first.entryId ? { card: first, more: d.banner } : null;
		const lately: LatelyItem[] = keyed(d?.lately);
		const upNext: Item[] = keyed(d?.upNext);
		return { banner, cont: banner ? cont.slice(1) : cont.slice(0, 7), lately, upNext };
	}, [d]);
	// A card that changes shelf (finished, started) slides to its new place; a new work in the
	// banner trades places with it (theme.css cross-fades the rest of the banner).
	const order = (xs: Item[]) => xs.map((c) => c.key).join(",");
	const loaded = useRef(false);
	const [shelves] = useReflow(
		[data],
		`${data.banner?.card.key ?? ""}|${order(data.cont)}|${order(data.lately)}|${order(data.upNext)}`,
		loaded.current,
	);
	useEffect(() => {
		if (d) loaded.current = true;
	}, [d]);
	// In the order they sit on the page. The banner isn't in the grid: its buttons are plain buttons.
	const items = useMemo(() => [...shelves.cont, ...shelves.lately, ...shelves.upNext], [shelves]);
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

	const empty = d?.empty;
	const banner = shelves.banner;

	const show = backdrop.data?.show ?? "horizon";
	const behind = show === "picture" ? (backdrop.data?.picture ?? null) : show === "cover" && banner ? (banner.card.full ?? banner.card.thumb) : null;
	const changeBackdrop = async (to: BackdropChoice | "another") => {
		const pick = to === "another" || (to === "picture" && !backdrop.data?.picture);
		const r = pick ? await api.pickBackdrop({}) : await api.setBackdrop({ show: to as BackdropChoice });
		if (!r.ok) notify(r.error);
		await qc.invalidateQueries({ queryKey: ["backdrop"] });
	};
	const own = backdrop.data?.picture != null;
	const choices: PopOption<BackdropChoice | "another">[] = [
		{ value: "horizon", label: "Horizon", on: show === "horizon" },
		{ value: "cover", label: "Cover Art", on: show === "cover" },
		{ value: "picture", label: own ? "Your Picture" : "Your Own Picture…", on: show === "picture" },
		...(own ? (["-", { value: "another", label: "Choose Another…" }] as const) : []),
	];
	const sun = sunAt(size.width, size.height);

	return (
		<>
			<PageChrome
				title="Now"
				subtitle={new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
				tools={d && !empty && <PopButton value="Background" options={choices} onPick={(to) => void changeBackdrop(to)} />}
			/>
			<Backdrop finished={d && backdrop.data ? d.finished : null} src={behind} size={size} />
			{/* Keyed by work: another work gets a fresh banner (and cover element) of its own. */}
			{banner && (
				<ContinueBanner
					key={banner.card.workId}
					card={banner.card}
					more={banner.more}
					until={sun.x - sun.r}
					coverRef={bannerCover}
					onOpen={() => openBanner(banner.card.workId)}
					onLog={() => entryKeys.bump(banner.card)}
					onFinish={() => entryKeys.setStatus(banner.card, "completed")}
				/>
			)}
			<div className="page now-page">
				{home.error && <p className="text-danger">{String(home.error)}</p>}
				{empty && (
					<>
						<div className="empty welcome-now">
							<b>Welcome to Compendium</b>
							<div className="actions">
								<button type="button" className="btn-primary" onClick={() => setPaletteOpen(true)}>
									Search or Add
								</button>
								<Link to="/import" className="btn">
									Import
								</Link>
								<WelcomeRestore />
							</div>
						</div>
						{/* Shows only for a new, empty library. */}
						<WelcomePresets />
					</>
				)}
				{d && !empty && (
					<>
						{!banner && (
							<div className="quiet-now">
								<h2 className="serif">What’s next?</h2>
								<div className="flex gap-4">
									<Link className="thread-link" to="/backlog">
										Backlog ↗
									</Link>
									<button className="thread-link" onClick={() => setPaletteOpen(true)}>
										Search or Add
									</button>
								</div>
							</div>
						)}
						<div className="now-rows" data-columns={columns} style={{ ["--cover" as string]: `${cover}px` }}>
							{shelves.cont.length > 0 && (
								<section>
									<RowHead to="/library" onClick={() => lookAt("active")}>
										Continue
										{/* Past what the page shows, how many there really are. */}
										{d.inProgress > d.continue.length && <small>{d.inProgress}</small>}
									</RowHead>
									<div className="now-row">
										{shelves.cont.map((c) => (
											<NowCard key={c.key} card={c} width={cover} bind={sel.bind(c.key)} sub={c.progressLabel || kindLabel(c.kind)}>
												{c.kind === "book" || c.kind === "show" ? (
													<Bookmark workId={c.workId} kind={c.kind} className="now-log" />
												) : kindInfo(c.kind).unit !== "none" ? (
													<button type="button" className="now-log" title="Log the next one" aria-label={"Log next for " + c.title} onClick={() => entryKeys.bump(c)}>
														+
													</button>
												) : (
													<button type="button" className="now-log" title="Mark finished" aria-label={"Finish " + c.title} onClick={() => entryKeys.setStatus(c, "completed")}>
														✓
													</button>
												)}
											</NowCard>
										))}
									</div>
								</section>
							)}
							{/* A quiet month keeps the heading, so the way to the Diary doesn't vanish with it. */}
							{(shelves.lately.length > 0 || d.hasDiary) && (
								<section className="third">
									<RowHead to="/diary">Lately</RowHead>
									{shelves.lately.length ? (
										<div className="now-row">
											{shelves.lately.map((c) => (
												<NowCard
													key={c.key}
													card={c}
													width={cover}
													bind={sel.bind(c.key)}
													tip={c.text}
													sub={c.rating ? <Stars rating={c.rating} provisional={c.provisional} className="stars-s" /> : c.short}
												/>
											))}
										</div>
									) : (
										<p className="quiet">Nothing lately.</p>
									)}
								</section>
							)}
							{shelves.upNext.length > 0 && (
								<section className="third next">
									<RowHead to="/backlog">Up Next</RowHead>
									<div className="now-row">
										{shelves.upNext.map((c) => (
											<NowCard key={c.key} card={c} width={cover} bind={sel.bind(c.key)} tip={c.reason ?? undefined} sub={c.plan?.after && `After ${c.plan.after}`}>
												{c.plan?.ready && (
													<button type="button" className="now-start" aria-label={"Start " + c.title} onClick={() => entryKeys.start(c)}>
														Start
													</button>
												)}
											</NowCard>
										))}
									</div>
								</section>
							)}
						</div>
					</>
				)}
			</div>
		</>
	);
}

/** A row's name, which is the way to the rest of it. */
function RowHead({ to, onClick, children }: { to: "/library" | "/diary" | "/backlog"; onClick?: () => void; children: ReactNode }) {
	return (
		<h2 className="now-head">
			<Link to={to} onClick={onClick}>
				{children}
				<svg width="6" height="10" viewBox="0 0 6 10" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
					<path d="M1 1l4 4-4 4" />
				</svg>
			</Link>
		</h2>
	);
}

/** A cover, its title and one line. `children` is its button: over the cover (.now-log), or in place of the line. */
function NowCard({
	card,
	width,
	bind,
	sub,
	tip,
	children,
}: {
	card: EntryCard;
	width: number;
	bind: ReturnType<GridSelection["bind"]>;
	sub?: ReactNode;
	tip?: string;
	children?: ReactNode;
}) {
	return (
		<div className="now-card" style={{ ["--c" as string]: card.coverColor ?? placeholderColor(card.title, card.kind) }}>
			<button type="button" className="card" title={tip} {...bind}>
				<span className="card-art">
					<Cover title={card.title} kind={card.kind} src={coverSrc(card, width)} width={width} creator={card.creator} vt={"cv-" + card.workId} />
				</span>
				<b className="card-t">{card.title}</b>
				{sub && (
					<span className="card-s">
						<span>{sub}</span>
					</span>
				)}
			</button>
			{children}
		</div>
	);
}
