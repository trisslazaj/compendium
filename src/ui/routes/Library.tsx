import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { EntryCard, Kind, LibraryQuery, Sort, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { CoverCard } from "../components/CoverCard";
import { Cover } from "../components/Cover";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { useEntryKeys } from "../lib/cardKeys";
import { useKeys } from "../lib/keys";
import { contentEl, useReflow } from "../lib/motion";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
import { LIBRARY_TABS, plural, relDay, STATUS_LABEL, STATUS_ORDER, tabForStatus, type LibraryTab } from "../lib/format";
import { isSquare, kindInfo, kindLabel } from "../lib/kinds";
import { Stars } from "../components/Stars";

const SORTS: Record<Sort, string> = {
	updated: "Recently Updated",
	title: "Title",
	rating: "Rating",
	year: "Year",
	added: "Date Added",
};

type ListKey = "title" | "kind" | "status" | "progress" | "rating" | "loved" | "updated";
const LIST_COLS: [ListKey, string][] = [
	["title", "Title"],
	["kind", "Kind"],
	["status", "Status"],
	["progress", "Progress"],
	["rating", "Rating"],
	["loved", "♥"],
	["updated", "Last Updated"],
];

type Item = EntryCard & { key: string };

// Filters survive leaving and coming back to the Library.
const remembered: {
	status: LibraryTab;
	group: string | null;
	kind: Kind | null;
	sort: Sort;
	view: "grid" | "list";
	list: { key: ListKey; dir: 1 | -1 };
} = { status: "all", group: null, kind: null, sort: "updated", view: "grid", list: { key: "title", dir: 1 } };

/** Opens the Library on a status tab (Home's "Show All"). */
export const showLibraryTab = (status: Status | "all") => {
	remembered.status = status === "all" ? "all" : tabForStatus(status);
};

export function LibraryPage() {
	const { setPaletteOpen } = useUiActions();
	const openWork = useOpenWork();
	const entryKeys = useEntryKeys();
	const [tab, setTab] = useState(remembered.status);
	const [group, setGroup] = useState(remembered.group);
	const [kind, setKind] = useState(remembered.kind);
	const [sort, setSort] = useState(remembered.sort);
	const [view, setView] = useState(remembered.view);
	const [listSort, setListSort] = useState(remembered.list);
	const [q, setQ] = useState("");
	const [debouncedQ, setDebouncedQ] = useState("");
	const filter = useRef<HTMLInputElement>(null);

	useEffect(() => {
		Object.assign(remembered, { status: tab, group, kind, sort, view, list: listSort });
	}, [tab, group, kind, sort, view, listSort]);
	useEffect(() => {
		const t = setTimeout(() => setDebouncedQ(q), 120);
		return () => clearTimeout(t);
	}, [q]);

	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	// Every status at once: tabs filter here, so switching tabs can animate without waiting.
	const query: LibraryQuery = { status: "all", group, kind, q: debouncedQ, sort };
	const lib = useQuery({ queryKey: ["library", query], queryFn: () => api.listLibrary(query), placeholderData: (prev) => prev });
	const counts = lib.data?.counts;
	const all = useMemo<Item[]>(() => (lib.data?.cards ?? []).map((c) => ({ ...c, key: c.workId })), [lib.data]);

	// An emptied tab falls back to All, and zero-count tabs aren't shown.
	const tabCount = (id: LibraryTab) =>
		id === "all" ? (counts?.all ?? 0) : (LIBRARY_TABS.find((x) => x.id === id)?.statuses ?? []).reduce((n, s) => n + (counts?.[s] ?? 0), 0);
	const shownTab: LibraryTab = tab !== "all" && counts && !tabCount(tab) ? "all" : tab;
	const tabStatuses = shownTab === "all" ? STATUS_ORDER : LIBRARY_TABS.find((x) => x.id === shownTab)!.statuses;
	const ordered = useMemo(() => {
		const inTab = all.filter((c) => tabStatuses.includes(c.status));
		if (view === "list") return sortList(inTab, listSort.key, listSort.dir);
		return tabStatuses.flatMap((s) => inTab.filter((c) => c.status === s));
	}, [all, tabStatuses, view, listSort]);

	// Typing in the filter swaps results at once; tabs, sort, media and status changes slide.
	const dataQ = useRef(debouncedQ);
	const thisQ = lib.isPlaceholderData ? dataQ.current : debouncedQ;
	const animate = thisQ === dataQ.current;
	useEffect(() => {
		dataQ.current = thisQ;
	});
	const signature = useMemo(() => `${view}|${shownTab}|${ordered.map((c) => `${c.key}:${c.status}`).join(",")}`, [view, shownTab, ordered]);
	const shown = useReflow(ordered, signature, animate);

	const sel = useGridSelection(shown, {
		onOpen: (c) => void openWork(c.workId),
		onKey: entryKeys.onKey,
		layout: view === "list" ? "list" : "grid",
	});

	useKeys((e) => {
		if (e.key === "/") {
			e.preventDefault();
			filter.current?.focus();
			filter.current?.select();
		}
	});

	const toTop = () => {
		const el = contentEl();
		if (el) el.scrollTop = 0;
	};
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

	return (
		<>
			<PageChrome
				title="Library"
				subtitle={lib.data ? plural(total, "work") : undefined}
				tools={
					<>
						<div className="seg">
							<button type="button" title="Grid" aria-pressed={view === "grid"} onClick={() => (toTop(), setView("grid"))}>
								<svg viewBox="0 0 16 16" fill="currentColor">
									<rect x="2" y="2" width="5" height="5" rx="1" />
									<rect x="9" y="2" width="5" height="5" rx="1" />
									<rect x="2" y="9" width="5" height="5" rx="1" />
									<rect x="9" y="9" width="5" height="5" rx="1" />
								</svg>
							</button>
							<button type="button" title="List" aria-pressed={view === "list"} onClick={() => (toTop(), setView("list"))}>
								<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
									<path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
								</svg>
							</button>
						</div>
						<label className="search">
							<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
								<circle cx="7" cy="7" r="4.8" />
								<path d="m10.6 10.6 3.4 3.4" strokeLinecap="round" />
							</svg>
							<input
								ref={filter}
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
							<span className="key">/</span>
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
											onClick={() => {
												toTop();
												setTab(x.id);
											}}
										>
											{x.label}
											<span>{tabCount(x.id)}</span>
										</button>
									))}
							</div>
							<div className="scope-right">
								{view === "grid" && (
									<PopButton
										label="Sort:"
										value={SORTS[sort]}
										options={(Object.keys(SORTS) as Sort[]).map((s) => ({ value: s, label: SORTS[s], on: s === sort }))}
										onPick={(s) => setSort(s)}
									/>
								)}
								<PopButton
									value={mediaLabel}
									options={mediaOptions}
									onPick={(v) => {
										const [t, g, k] = v.split(":");
										setGroup(t ? g! : null);
										setKind(t === "k" ? (k as Kind) : null);
									}}
								/>
							</div>
						</>
					) : null
				}
			/>
			<div className={`page${view === "list" && shown.length ? " list" : ""}`}>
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
									onClick={() => {
										setGroup(null);
										setKind(null);
									}}
								>
									Show All Media
								</button>
							</div>
						)}
					</div>
				)}
				{shown.length > 0 &&
					(view === "list" ? (
						<ListView
							cards={shown}
							bind={sel.bind}
							sortKey={listSort.key}
							dir={listSort.dir}
							onSort={(k) =>
								setListSort((s) => (s.key === k ? { key: k, dir: s.dir === 1 ? -1 : 1 } : { key: k, dir: k === "title" || k === "kind" || k === "status" ? 1 : -1 }))
							}
						/>
					) : tabStatuses.filter((s) => shown.some((c) => c.status === s)).length > 1 ? (
						// A tab holding several statuses (All; In Progress with Caught Up and Hiatus) gets a heading per status.
						tabStatuses.map((s) => {
							const list = shown.filter((c) => c.status === s);
							if (!list.length) return null;
							return (
								<section key={s} className="section">
									<h2 className="sh">
										{STATUS_LABEL[s]}
										<span>{list.length}</span>
									</h2>
									<Grid cards={list} bind={sel.bind} onPlus={entryKeys.bump} />
								</section>
							);
						})
					) : (
						<Grid cards={shown} bind={sel.bind} onPlus={entryKeys.bump} />
					))}
			</div>
		</>
	);
}

type BindFn = GridSelection["bind"];

function Grid({ cards, bind, onPlus }: { cards: Item[]; bind: BindFn; onPlus: (c: EntryCard) => void }) {
	return (
		<div className="cgrid">
			{cards.map((c) => (
				<CoverCard key={c.key} card={c} bind={bind(c.key)} onPlus={onPlus} />
			))}
		</div>
	);
}

const chev = (up: boolean) => (
	<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
		<path d={up ? "m2 6.5 3-3 3 3" : "m2 3.5 3 3 3-3"} />
	</svg>
);

function ListView({ cards, bind, sortKey, dir, onSort }: { cards: Item[]; bind: BindFn; sortKey: ListKey; dir: 1 | -1; onSort: (k: ListKey) => void }) {
	return (
		<div>
			<div className="lhead">
				<span />
				{LIST_COLS.map(([k, label]) => (
					<button key={k} type="button" className={`th${k === sortKey ? " on" : ""}${k === "updated" ? " r" : ""}`} onClick={() => onSort(k)}>
						{label}
						{k === sortKey && chev(dir > 0)}
					</button>
				))}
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
					<div className="muted">{STATUS_LABEL[c.status]}</div>
					<div className="muted">{c.progressLabel ?? "—"}</div>
					<div className="muted">{c.rating ? <Stars rating={c.rating} provisional={c.provisional} /> : "—"}</div>
					<div>
						<span className="love">{c.loved ? "♥" : ""}</span>
					</div>
					<div className="muted r">{relDay(c.updatedAt)}</div>
				</div>
			))}
		</div>
	);
}

function sortList(cards: Item[], key: ListKey, dir: 1 | -1): Item[] {
	const value = (c: Item): string | number => {
		switch (key) {
			case "title":
				return c.title.toLowerCase();
			case "kind":
				return kindLabel(c.kind);
			case "status":
				return STATUS_ORDER.indexOf(c.status);
			case "progress":
				return parseFloat(c.progressLabel?.replace(/^\D+/, "") ?? "") || -1;
			case "rating":
				return c.rating ?? 0;
			case "loved":
				return c.loved ? 1 : 0;
			case "updated":
				return c.updatedAt;
		}
	};
	return [...cards].sort((a, b) => {
		const x = value(a);
		const y = value(b);
		return (x < y ? -1 : x > y ? 1 : 0) * dir || a.title.localeCompare(b.title);
	});
}
