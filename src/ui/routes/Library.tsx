import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { EntryCard, Kind, LibraryQuery, Sort, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { CoverCard } from "../components/CoverCard";
import { Cover } from "../components/Cover";
import { quickLook } from "../components/QuickLook";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { useEntryKeys } from "../lib/cardKeys";
import { contentEl, swap, useReflow } from "../lib/motion";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
import { kindYear, LIBRARY_TABS, relDay, STATUS_LABEL, STATUS_ORDER, tabForStatus, type LibraryTab } from "../lib/format";
import { isSquare, kindInfo, kindLabel } from "../lib/kinds";
import { rowsBetween, sectionedLayout, type WallLayout, type WallSize } from "../lib/wall";
import { Stars } from "../components/Stars";

// The Library: a wall of covers (or a list) for one status tab, in one order. The core sorts
// (src/core/library.ts); the wall and the list share that one order, so "sorted by" means the same
// in both. Each sort has a natural direction; choosing the sort that's already on flips it.
// A tab that holds several statuses (In Progress with Caught Up and Hiatus) shows the wall in one
// section per status, each in the chosen order; All shows one section per tab, In Progress first and
// a size larger (the lead). The list has a Status column instead.

const SORTS: { id: Sort; label: string; asc: boolean }[] = [
	{ id: "updated", label: "Updated", asc: false },
	{ id: "title", label: "Title", asc: true },
	{ id: "rating", label: "Rating", asc: false },
	{ id: "year", label: "Year", asc: false },
];
const ascending = (sort: Sort, reverse: boolean) => SORTS.find((s) => s.id === sort)!.asc !== reverse;

/**
 * The wall's three sizes. Wall and Medium are covers alone (the selected one shows its title on a
 * small plate); Big brings the titles back under every cover. Row heights are aims: each row is
 * stretched a little to run edge to edge (lib/wall.ts).
 */
type Size = "wall" | "medium" | "big";
const SIZES: Record<Size, WallSize & { label: string }> = {
	wall: { label: "Wall", rowHeight: 144, gap: 10, rowGap: 10, caption: 0 },
	medium: { label: "Medium", rowHeight: 204, gap: 16, rowGap: 16, caption: 0 },
	big: { label: "Big, with titles", rowHeight: 255, gap: 22, rowGap: 20, caption: 60 },
};
/** The selected cover's plate is at most this wide (theme.css, .wall-cap). */
const CAPTION_MAX = 220;
/**
 * A status heading in the wall (theme.css, .wall-head): its height, and the space above all but the
 * first. Without captions that space also has to hold the selected cover's plate from the row above.
 */
const HEAD = { height: 32, gap: 56 };
const HEAD_CAPTIONED = { height: 32, gap: 10 };

const LIST_COLS: { label: string; sort?: Sort; right?: boolean }[] = [
	{ label: "Title", sort: "title" },
	{ label: "Kind" },
	{ label: "Year", sort: "year" },
	{ label: "Status" },
	{ label: "Progress" },
	{ label: "Rating", sort: "rating" },
	{ label: "♥" },
	{ label: "Updated", sort: "updated", right: true },
];

type Item = EntryCard & { key: string };
/** One heading's run of covers in the wall, in order: a status's, or on All, a tab's. */
type Section = { id: string; label: string; count: number };
const NO_SECTIONS: Section[] = [];
const NO_CARDS: Item[] = [];

/**
 * The query for these filters, with `reverse` only when it's on: the default view is then the very
 * query the Shell loads up front, so the wall is there the moment you arrive.
 */
const libraryQuery = (q: LibraryQuery): LibraryQuery => (q.reverse ? q : { status: q.status, group: q.group, kind: q.kind, q: q.q, sort: q.sort });

// Filters survive leaving and coming back to the Library.
const remembered: {
	status: LibraryTab;
	group: string | null;
	kind: Kind | null;
	sort: Sort;
	reverse: boolean;
	view: "grid" | "list";
	size: Size;
	/** Where the content was scrolled and how wide the wall was, so it comes back drawn at the right place. */
	scroll: number;
	wallWidth: number;
} = { status: "all", group: null, kind: null, sort: "updated", reverse: false, view: "grid", size: "wall", scroll: 0, wallWidth: 0 };

/** Opens the Library on a status tab (Home's "Show All"). */
export const showLibraryTab = (status: Status | "all") => {
	remembered.status = status === "all" ? "all" : tabForStatus(status);
};

const qlShowing = () => quickLook.get() !== null;

export function LibraryPage() {
	const { setPaletteOpen } = useUiActions();
	const qc = useQueryClient();
	const openWork = useOpenWork();
	const entryKeys = useEntryKeys();
	const [tab, setTab] = useState(remembered.status);
	const [group, setGroup] = useState(remembered.group);
	const [kind, setKind] = useState(remembered.kind);
	const [sort, setSort] = useState(remembered.sort);
	const [reverse, setReverse] = useState(remembered.reverse);
	const [view, setView] = useState(remembered.view);
	const [size, setSize] = useState(remembered.size);
	const [q, setQ] = useState("");
	const [debouncedQ, setDebouncedQ] = useState("");

	useEffect(() => {
		Object.assign(remembered, { status: tab, group, kind, sort, reverse, view, size });
	}, [tab, group, kind, sort, reverse, view, size]);
	useEffect(() => {
		const t = setTimeout(() => setDebouncedQ(q), 120);
		return () => clearTimeout(t);
	}, [q]);

	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	// Every status at once: tabs filter here, so switching tabs can animate without waiting.
	const query = libraryQuery({ status: "all", group, kind, q: debouncedQ, sort, reverse });
	const lib = useQuery({ queryKey: ["library", query], queryFn: () => api.listLibrary(query), placeholderData: (prev) => prev });
	const counts = lib.data?.counts;
	const all = useMemo<Item[]>(() => (lib.data?.cards ?? []).map((c) => ({ ...c, key: c.workId })), [lib.data]);

	// An emptied tab falls back to All, and zero-count tabs aren't shown.
	const tabCount = (id: LibraryTab) =>
		id === "all" ? (counts?.all ?? 0) : (LIBRARY_TABS.find((x) => x.id === id)?.statuses ?? []).reduce((n, s) => n + (counts?.[s] ?? 0), 0);
	const shownTab: LibraryTab = tab !== "all" && counts && !tabCount(tab) ? "all" : tab;
	const tabStatuses = shownTab === "all" ? STATUS_ORDER : LIBRARY_TABS.find((x) => x.id === shownTab)!.statuses;
	const live = useMemo(() => all.filter((c) => tabStatuses.includes(c.status)), [all, tabStatuses]);
	// The wall groups a tab's statuses under headings (the chosen order runs inside each), and All its
	// four tabs; one group alone needs no heading, and the list stays one run.
	const sectioned = useMemo(() => {
		const heads =
			view === "list"
				? []
				: shownTab === "all"
					? LIBRARY_TABS.map((t) => ({ id: t.id, label: t.label, statuses: t.statuses }))
					: tabStatuses.map((s) => ({ id: s, label: STATUS_LABEL[s], statuses: [s] }));
		const groups = heads.map((h) => ({ ...h, cards: h.statuses.flatMap((s) => live.filter((c) => c.status === s)) })).filter((g) => g.cards.length > 0);
		if (groups.length < 2) return { cards: live, sections: NO_SECTIONS };
		return { cards: groups.flatMap((g) => g.cards), sections: groups.map((g): Section => ({ id: g.id, label: g.label, count: g.cards.length })) };
	}, [live, tabStatuses, view, shownTab]);

	// Quick Look edits the selected entry in place. While it's open the wall holds still: cards update
	// where they are (even one that no longer belongs in its section or on this tab), and move once it closes.
	const qlOn = useSyncExternalStore(quickLook.subscribe, qlShowing, qlShowing);
	const held = useRef<{ keys: string[]; sections: Section[] } | null>(null);
	if (!qlOn) held.current = null;
	else if (!held.current) held.current = { keys: sectioned.cards.map((c) => c.key), sections: sectioned.sections };
	const hold = held.current;
	const ordered = useMemo(() => {
		if (!hold) return sectioned.cards;
		const byKey = new Map(all.map((c) => [c.key, c]));
		return hold.keys.map((k) => byKey.get(k)).filter((c): c is Item => c !== undefined);
	}, [sectioned, all, hold]);
	const sections = hold ? hold.sections : sectioned.sections;

	// Choosing something else to look at (a tab, a sort, a size, a medium) cross-fades the wall (`show`
	// below), and typing in the filter swaps it at once; nothing slides. Covers slide only when the
	// same view changes under you: an entry edited, bumped or removed.
	const wantData = `${debouncedQ}|${group}|${kind}|${sort}|${reverse}`;
	const dataCtx = useRef(wantData);
	const thisData = lib.isPlaceholderData ? dataCtx.current : wantData;
	const context = `${thisData}|${view}|${size}|${shownTab}`;
	const shownContext = useRef(context);
	const animate = context === shownContext.current;
	useEffect(() => {
		dataCtx.current = thisData;
		shownContext.current = context;
	});
	const signature = useMemo(
		() => `${context}|${sections.map((s) => `${s.id}${s.count}`).join(",")}|${ordered.map((c) => c.key).join(",")}`,
		[context, sections, ordered],
	);
	// On All, In Progress leads at Medium (with its progress pills) above the dense wall.
	const lead = shownTab === "all" && size === "wall" && sections[0]?.id === "active";
	// No cards is no wall at all, not a wall of none: useReflow then puts the first cards up at once,
	// rather than holding the empty wall (and "No results") for a frame to slide them in.
	const next = useMemo(() => (ordered.length ? [{ cards: ordered, size, sections, lead }] : []), [ordered, size, sections, lead]);
	const [wall] = useReflow(next, signature, animate);
	const shown = wall?.cards ?? NO_CARDS;

	const sel = useGridSelection(shown, {
		onOpen: (c) => void openWork(c.workId),
		onKey: entryKeys.onKey,
		layout: view === "list" ? "list" : "grid",
	});

	// The one fact under a title: the stars when sorted by rating, where you are in something you're
	// following, else kind and year.
	const facts = useMemo(() => {
		const m = new Map<string, ReactNode>();
		for (const c of shown) m.set(c.key, cardFact(c, sort));
		return m;
	}, [shown, sort]);

	const toTop = () => {
		const el = contentEl();
		if (el) el.scrollTop = 0;
	};
	/**
	 * Shows another view of the library (a tab, a sort, a size, a medium, the list): the page under
	 * the toolbar cross-fades into it. One that needs other data waits for it first (a local read),
	 * so the fade goes straight to the new wall instead of to the old one and then a cut.
	 */
	const show = (set: () => void, data?: Partial<LibraryQuery>) => {
		const go = () => swap(set);
		if (!data) return go();
		const want = libraryQuery({ ...query, ...data });
		void qc.fetchQuery({ queryKey: ["library", want], queryFn: () => api.listLibrary(want) }).then(go, go);
	};
	const pickSort = (s: Sort) => {
		const flip = s === sort ? !reverse : false;
		show(
			() => {
				setSort(s);
				setReverse(flip);
			},
			{ sort: s, reverse: flip },
		);
	};
	const arrow = ascending(sort, reverse) ? "↑" : "↓";
	const groups = meta.data?.groups ?? [];
	const mediaLabel = kind ? kindLabel(kind) : (groups.find((g) => g.id === group)?.name ?? "All Media");
	const mediaOptions: PopOption<string>[] = [
		{ value: "", label: "All Media", on: !group && !kind },
		"-",
		...groups.flatMap((g): PopOption<string>[] => [
			{ value: `g:${g.id}`, label: g.name, on: group === g.id && !kind },
			...(g.kinds.length > 1 ? g.kinds.map((k) => ({ value: `k:${g.id}:${k}`, label: kindLabel(k), on: kind === k, indent: true })) : []),
		]),
	];
	const total = counts?.all ?? 0;
	const filtered = Boolean(debouncedQ || group || kind);
	const viewButton = (v: "list" | Size, title: string, icon: ReactNode) => (
		<button
			type="button"
			title={title}
			aria-label={title}
			aria-pressed={v === "list" ? view === "list" : view === "grid" && size === v}
			onClick={() =>
				show(() => {
					if (v === "list") {
						if (view !== "list") toTop();
						setView("list");
					} else {
						if (view === "list") toTop();
						setView("grid");
						setSize(v);
					}
				})
			}
		>
			{icon}
		</button>
	);

	return (
		<>
			<PageChrome
				title="Library"
				tools={
					<>
						<div className="seg">
							{viewButton("wall", SIZES.wall.label, ICONS.wall)}
							{viewButton("medium", SIZES.medium.label, ICONS.medium)}
							{viewButton("big", SIZES.big.label, ICONS.big)}
							{viewButton("list", "List", ICONS.list)}
						</div>
						<label className="search">
							<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
								<circle cx="7" cy="7" r="4.8" />
								<path d="m10.6 10.6 3.4 3.4" strokeLinecap="round" />
							</svg>
							<input
								value={q}
								onChange={(e) => setQ(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Escape") {
										if (q) setQ("");
										e.currentTarget.blur();
										e.preventDefault();
									}
									if (e.key === "Enter" || e.key === "ArrowDown") {
										e.preventDefault();
										e.currentTarget.blur();
									}
								}}
								placeholder="Filter"
								autoComplete="off"
								spellCheck={false}
							/>
						</label>
					</>
				}
				scope={
					// Stays up while a filter shows nothing, so you can always switch back.
					counts && (total > 0 || filtered) ? (
						<>
							<div className="tabs">
								{[{ id: "all" as const, label: "All" }, ...LIBRARY_TABS]
									.filter((x) => x.id === "all" || tabCount(x.id) > 0)
									.map((x) => (
										<button
											key={x.id}
											type="button"
											className={`tab${shownTab === x.id ? " on" : ""}`}
											onClick={() =>
												show(() => {
													toTop();
													setTab(x.id);
												})
											}
										>
											{x.label}
											<span>{tabCount(x.id)}</span>
										</button>
									))}
							</div>
							<div className="scope-right">
								{/* The list sorts from its column headings instead. */}
								{view === "grid" && (
									<PopButton
										label="Sort:"
										value={`${SORTS.find((s) => s.id === sort)!.label} ${arrow}`}
										options={SORTS.map((s) => ({ value: s.id, label: s.id === sort ? `${s.label} ${arrow}` : s.label, on: s.id === sort }))}
										onPick={pickSort}
									/>
								)}
								<PopButton
									value={mediaLabel}
									options={mediaOptions}
									onPick={(v) => {
										const [t, g, k] = v.split(":");
										const media = { group: t ? g! : null, kind: t === "k" ? (k as Kind) : null };
										show(() => {
											setGroup(media.group);
											setKind(media.kind);
										}, media);
									}}
								/>
							</div>
						</>
					) : null
				}
			/>
			{/* The region show() cross-fades is the scrolled area around this page (theme.css, .page.library). */}
			<div className={`page library${view === "list" && shown.length ? " list" : ""}`}>
				{lib.error && <p className="text-danger">{String(lib.error)}</p>}
				{lib.data && total === 0 && !filtered && (
					<div className="empty">
						<b>Your library is empty</b>
						Search the sources to add something, or import your list.
						<div className="actions">
							<button type="button" className="btn-primary" onClick={() => setPaletteOpen(true)}>
								Search or Add
							</button>
						</div>
					</div>
				)}
				{lib.data && !shown.length && (total > 0 || filtered) && (
					<div className="empty">
						<b>No results</b>
						{debouncedQ ? `Nothing in your library matches “${debouncedQ}”.` : group || kind ? `No ${kind ? kindInfo(kind).nounPlural : mediaLabel.toLowerCase()} in your library yet.` : "Nothing here with these filters."}
						{(group || kind) && (
							<div className="actions">
								<button
									type="button"
									className="btn"
									onClick={() =>
										show(
											() => {
												setGroup(null);
												setKind(null);
											},
											{ group: null, kind: null },
										)
									}
								>
									Show All Media
								</button>
							</div>
						)}
					</div>
				)}
				{shown.length > 0 &&
					(view === "list" ? (
						<ListView cards={shown} bind={sel.bind} sort={sort} asc={ascending(sort, reverse)} onSort={pickSort} />
					) : (
						<Wall cards={shown} sections={wall!.sections} size={wall!.size} lead={wall!.lead} bind={sel.bind} selectedKey={sel.selectedKey} facts={facts} onPlus={entryKeys.bump} />
					))}
			</div>
		</>
	);
}

function cardFact(c: Item, sort: Sort): ReactNode {
	if (sort === "rating") return c.rating ? <Stars className="stars-s" rating={c.rating} provisional={c.provisional} /> : "Unrated";
	if ((c.status === "in_progress" || c.status === "caught_up") && c.progressLabel) return c.progressLabel;
	return kindYear(c.kind, c.year);
}

type BindFn = GridSelection["bind"];

/**
 * The wall: covers placed by lib/wall.ts. Only the rows within a screen of the view are drawn (and
 * always the selected cover, so it can morph into its page and back), so a library of thousands
 * stays light.
 */
function Wall({
	cards,
	sections,
	size,
	lead,
	bind,
	selectedKey,
	facts,
	onPlus,
}: {
	cards: Item[];
	sections: Section[];
	size: Size;
	/** The first section at Medium (All's In Progress) when the rest is the dense wall. */
	lead: boolean;
	bind: BindFn;
	selectedKey: string | null;
	facts: Map<string, ReactNode>;
	onPlus: (c: EntryCard) => void;
}) {
	const box = useRef<HTMLDivElement>(null);
	const s = SIZES[size];
	const [width, setWidth] = useState(() => remembered.wallWidth || Math.max(300, (contentEl()?.clientWidth ?? window.innerWidth - 224) - 56));
	const [view, setView] = useState(() => ({ top: remembered.scroll, height: contentEl()?.clientHeight ?? window.innerHeight }));
	// Headings only when the sections account for every cover (they always should).
	const heads = sections.length > 1 && sections.reduce((n, x) => n + x.count, 0) === cards.length ? sections : NO_SECTIONS;
	const layout = useMemo(() => {
		const sizes = heads.length ? heads.map((_, i) => (i === 0 && lead ? SIZES.medium : s)) : [s];
		return sectionedLayout(
			cards.map((c) => (isSquare(c.kind) ? 1 : 2 / 3)),
			heads.length ? heads.map((x) => x.count) : [cards.length],
			width,
			sizes,
			sizes.map((z) => (z.caption ? 0 : (CAPTION_MAX - (z.rowHeight * 2) / 3) / 2)),
			heads.length ? (s.caption ? HEAD_CAPTIONED : HEAD) : null,
		);
	}, [cards, heads, width, s, lead]);

	// Width from the page; the drawn rows follow the scroll (re-drawn every 80 px or so).
	useLayoutEffect(() => {
		const el = box.current;
		const content = contentEl();
		if (!el || !content) return;
		let raf = 0;
		const read = () => {
			raf = 0;
			const top = content.scrollTop;
			const height = content.clientHeight;
			setView((v) => (Math.abs(v.top - top) < 80 && v.height === height ? v : { top, height }));
		};
		const onScroll = () => {
			remembered.scroll = content.scrollTop;
			if (!raf) raf = requestAnimationFrame(read);
		};
		const ro = new ResizeObserver(() => {
			if (el.clientWidth) {
				remembered.wallWidth = el.clientWidth;
				setWidth(el.clientWidth);
			}
			read();
		});
		ro.observe(el);
		content.addEventListener("scroll", onScroll, { passive: true });
		return () => {
			ro.disconnect();
			content.removeEventListener("scroll", onScroll);
			cancelAnimationFrame(raf);
		};
	}, []);

	// Other cards (another tab, sort or medium) usually come with a scroll to the top: draw the rows
	// for where the page is now, in this same commit, so a cross-fade's new picture isn't blank.
	useLayoutEffect(() => {
		const content = contentEl();
		if (!content) return;
		const top = content.scrollTop;
		const height = content.clientHeight;
		setView((v) => (Math.abs(v.top - top) < 80 && v.height === height ? v : { top, height }));
	}, [cards]);

	// A new size keeps the selected cover (or, if it's off screen, the first cover on screen) where it was.
	const prev = useRef<{ layout: WallLayout; cards: Item[]; size: Size } | null>(null);
	useLayoutEffect(() => {
		const p = prev.current;
		prev.current = { layout, cards, size };
		const content = contentEl();
		const el = box.current;
		if (!p || p.size === size || !content || !el) return;
		const viewTop = content.scrollTop - el.offsetTop;
		const visible = (i: number) => {
			const t = p.layout.tiles[i];
			return t !== undefined && t.y + t.h > viewTop && t.y < viewTop + content.clientHeight;
		};
		const was = p.cards.findIndex((c) => c.key === selectedKey);
		const anchor = was >= 0 && visible(was) ? was : p.layout.tiles.findIndex((t) => t.y + t.h > viewTop);
		const now = anchor >= 0 ? cards.findIndex((c) => c.key === p.cards[anchor]!.key) : -1;
		if (now < 0) return;
		content.scrollTop = Math.max(0, layout.tiles[now]!.y + el.offsetTop - (p.layout.tiles[anchor]!.y - viewTop));
		setView({ top: content.scrollTop, height: content.clientHeight });
	}, [layout, cards, size, selectedKey]);

	const wallTop = box.current?.offsetTop ?? 0;
	const top = view.top - wallTop;
	const [first, last] = rowsBetween(layout.rows, top - view.height, top + view.height * 2);
	const drawn: number[] = [];
	for (let r = first; r < last; r++) for (let i = layout.rows[r]!.from; i < layout.rows[r]!.to; i++) drawn.push(i);
	const selected = selectedKey ? cards.findIndex((c) => c.key === selectedKey) : -1;
	if (selected >= 0 && !drawn.includes(selected)) drawn.push(selected);

	return (
		<div ref={box} className={`wall wall-${size}`} style={{ height: layout.height }}>
			{heads.map((x, i) => (
				<h2 key={x.id} className="wall-head" style={{ top: layout.heads[i] }}>
					{x.label}
					<span>{x.count}</span>
				</h2>
			))}
			{drawn.map((i) => {
				const c = cards[i]!;
				const t = layout.tiles[i];
				if (!t) return null;
				return (
					<div key={c.key} className="wall-tile" data-edge={t.edge ?? undefined} style={{ left: t.x, top: t.y }}>
						<CoverCard card={c} width={t.w} bind={bind(c.key)} variant="wall" captions={s.caption > 0} sub={facts.get(c.key)} onPlus={onPlus} />
					</div>
				);
			})}
		</div>
	);
}

const chev = (up: boolean) => (
	<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
		<path d={up ? "m2 6.5 3-3 3 3" : "m2 3.5 3 3 3-3"} />
	</svg>
);

function ListView({ cards, bind, sort, asc, onSort }: { cards: Item[]; bind: BindFn; sort: Sort; asc: boolean; onSort: (s: Sort) => void }) {
	return (
		<div>
			<div className="lhead">
				<span />
				{LIST_COLS.map((col) =>
					col.sort ? (
						<button key={col.label} type="button" className={`th${col.sort === sort ? " on" : ""}${col.right ? " r" : ""}`} onClick={() => onSort(col.sort!)}>
							{col.label}
							{col.sort === sort && chev(asc)}
						</button>
					) : (
						<span key={col.label} className="th plain">
							{col.label}
						</span>
					),
				)}
			</div>
			{cards.map((c) => (
				<div key={c.key} className="lrow" {...bind(c.key)}>
					<Cover title={c.title} kind={c.kind} src={c.thumb} width={isSquare(c.kind) ? 32 : 26} className="flat" vt={`cv-${c.workId}`} />
					<div className="ltitle">
						<b>
							{c.title}
							{c.rereading && <span className="tag">{kindInfo(c.kind).again}</span>}
							{!c.rereading && c.timesCompleted > 1 && <span className="tag">×{c.timesCompleted}</span>}
							{c.needsWhy && <span className="tag">Why?</span>}
						</b>
						{c.creator && <span className="muted">{c.creator}</span>}
					</div>
					<div className="muted">{kindLabel(c.kind)}</div>
					<div className="muted">{c.year ?? "—"}</div>
					<div className="muted">{STATUS_LABEL[c.status]}</div>
					<div className="muted">{c.progressLabel ?? "—"}</div>
					<div className="muted">{c.rating ? <Stars className="stars-s" rating={c.rating} provisional={c.provisional} /> : "—"}</div>
					<div>
						<span className="love">{c.loved ? "♥" : ""}</span>
					</div>
					<div className="muted r">{relDay(c.updatedAt)}</div>
				</div>
			))}
		</div>
	);
}

const ICONS = {
	// Many small covers, fewer bigger ones, covers with titles, a list.
	wall: (
		<svg viewBox="0 0 16 16" fill="currentColor">
			{[1.5, 6.25, 11].flatMap((x) => [1.5, 6.25, 11].map((y) => <rect key={`${x}-${y}`} x={x} y={y} width="3.5" height="3.5" rx="0.7" />))}
		</svg>
	),
	medium: (
		<svg viewBox="0 0 16 16" fill="currentColor">
			<rect x="2" y="2" width="5" height="5" rx="1" />
			<rect x="9" y="2" width="5" height="5" rx="1" />
			<rect x="2" y="9" width="5" height="5" rx="1" />
			<rect x="9" y="9" width="5" height="5" rx="1" />
		</svg>
	),
	big: (
		<svg viewBox="0 0 16 16" fill="currentColor">
			<rect x="2" y="1.5" width="5" height="8.5" rx="1" />
			<rect x="9" y="1.5" width="5" height="8.5" rx="1" />
			<rect x="2" y="12" width="5" height="1.5" rx="0.75" />
			<rect x="9" y="12" width="5" height="1.5" rx="0.75" />
		</svg>
	),
	list: (
		<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
			<path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
		</svg>
	),
};
