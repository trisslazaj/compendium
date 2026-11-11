import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { isBuiltinKind } from "../../shared/kinds";
import type { BrowseOptions, BrowseQuery, BrowseSort, CatalogHit, MediumGroup, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { HitCard, hitKey, hitSubline } from "../components/HitCard";
import { KeyHint } from "../components/KeyHint";
import { useGridSelection, useOpenWork } from "../lib/selection";
import { useReflow } from "../lib/motion";
import { useRefreshLibrary } from "../lib/mutations";
import { STATUS_LABEL } from "../lib/format";

// Browse (docs/design/README.md, "Browse"): titles you haven't touched yet, 30 at a time, from the
// source that covers each medium group. b / s / c add the selected hit; ↩ or double-click opens it.

const SORT_LABEL: Record<BrowseSort, string> = { trending: "Trending", popular: "Popular", top_rated: "Top Rated", new: "New" };

const DECADES: { id: string; label: string; from: number | null; to: number | null }[] = [
	{ id: "2020", label: "2020s", from: 2020, to: 2029 },
	{ id: "2010", label: "2010s", from: 2010, to: 2019 },
	{ id: "2000", label: "2000s", from: 2000, to: 2009 },
	{ id: "1990", label: "1990s", from: 1990, to: 1999 },
	{ id: "old", label: "Before 1990", from: null, to: 1989 },
];

const ADD_KEYS: Record<string, Status> = { b: "backlog", s: "in_progress", c: "completed" };

interface Filters {
	sort: BrowseSort;
	genre: string | null;
	decade: string | null;
	tag: string | null;
}
const DEFAULT_FILTERS: Filters = { sort: "trending", genre: null, decade: null, tag: null };

// Leaving Browse and coming back keeps the group you were on and each group's last filters.
const memory: { group: string | null; filters: Map<string, Filters> } = { group: null, filters: new Map() };

const isMusic = (g: MediumGroup | undefined) => Boolean(g?.kinds.includes("album"));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** "a TMDB key", "an IGDB key" */
const article = (name: string) => (/^[AEIOU]/i.test(name) ? "an" : "a");

type Page = { hits: CatalogHit[]; cursor: string | null; error: string | null };
interface Item {
	key: string;
	hit: CatalogHit;
}

let seq = 0;

export function BrowsePage() {
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	// Only groups a source can browse: custom kinds are added by hand, so a group of only those has nothing here.
	const groups = (meta.data?.groups ?? []).filter((g) => g.kinds.some(isBuiltinKind));
	const [groupId, setGroupId] = useState<string | null>(memory.group);
	const group = groups.find((g) => g.id === groupId) ?? groups[0];
	const gid = group?.id ?? null;

	// Module memory is the source of truth for filters; the counter just re-renders after a change.
	const [, rerender] = useState(0);
	const filters = (gid && memory.filters.get(gid)) || DEFAULT_FILTERS;
	const pickGroup = (id: string) => {
		memory.group = id;
		setGroupId(id);
	};
	const setFilters = (patch: Partial<Filters>) => {
		if (!gid) return;
		memory.filters.set(gid, { ...filters, ...patch });
		rerender((n) => n + 1);
	};

	const options = useQuery({
		queryKey: ["browseOptions", gid],
		queryFn: () => api.browseOptions({ group: gid! }),
		enabled: Boolean(gid),
		staleTime: 5 * 60_000,
	});
	const opts = options.data;
	const canBrowse = Boolean(opts?.sources.length);

	// Remembered filters may not fit this source: fall back to its first sort, drop unknown genres.
	const sort = opts && !opts.sorts.includes(filters.sort) ? (opts.sorts[0] ?? "trending") : filters.sort;
	const genre = opts && filters.genre && !opts.genres.includes(filters.genre) ? null : filters.genre;
	const decade = DECADES.find((d) => d.id === filters.decade) ?? null;
	const music = isMusic(group);

	const query: BrowseQuery = {
		group: gid ?? "",
		sort,
		genre: music ? null : genre,
		yearFrom: decade?.from ?? null,
		yearTo: decade?.to ?? null,
		tag: music ? filters.tag : null,
	};
	const queryKey = ["browse", query.group, query.sort, query.genre, query.yearFrom, query.yearTo, query.tag] as const;

	const results = useInfiniteQuery({
		queryKey,
		queryFn: ({ pageParam, signal }) => {
			// A stale request (filters changed, page left) is aborted, and the core drops its queued work.
			const requestId = `browse-${++seq}`;
			signal.addEventListener("abort", () => void api.cancel({ requestId }));
			return api.browse({ ...query, cursor: pageParam, requestId });
		},
		initialPageParam: null as string | null,
		getNextPageParam: (last: Page) => last.cursor ?? undefined,
		enabled: canBrowse,
		staleTime: 60_000,
		// Keep the old covers up while the new ones load, so the switch can animate.
		placeholderData: (prev) => prev,
	});

	const pages = results.data?.pages ?? [];
	const items = useMemo(() => {
		const seen = new Set<string>();
		const out: Item[] = [];
		for (const p of pages) for (const hit of p.hits) {
			const key = hitKey(hit);
			if (seen.has(key)) continue;
			seen.add(key);
			out.push({ key, hit });
		}
		return out;
	}, [pages]);
	const lastError = pages.length ? pages[pages.length - 1]!.error : null;
	const signature = queryKey.join("|");
	// New filters: the cards move (or cross-fade) to their new places. "Show More" just appends.
	const shown = useReflow(items, signature);
	const enterDelays = useEntrance(shown);

	// --- actions ---
	const qc = useQueryClient();
	const navigate = useNavigate();
	const openWork = useOpenWork();
	const refresh = useRefreshLibrary();
	const { notify } = useUiActions();
	const busy = useRef(new Set<string>());

	const openHit = useCallback(
		async (hit: CatalogHit) => {
			if (hit.inLibrary) return void openWork(hit.inLibrary.workId);
			// Fetch the details first (briefly), so the page arrives complete and the cover morphs into it.
			const ref = { source: hit.source, kind: hit.kind, sourceId: hit.sourceId };
			const pre = qc.prefetchQuery({ queryKey: ["preview", hit.source, hit.kind, hit.sourceId], queryFn: () => api.previewHit(ref), staleTime: 5 * 60_000 });
			await Promise.race([pre, new Promise((r) => setTimeout(r, 150))]);
			void navigate({ to: "/c/$source/$kind/$sourceId", params: { source: hit.source, kind: hit.kind, sourceId: hit.sourceId }, viewTransition: true });
		},
		[navigate, openWork, qc],
	);

	const add = useCallback(
		async (hit: CatalogHit, status: Status) => {
			const key = hitKey(hit);
			if (busy.current.has(key)) return;
			busy.current.add(key);
			try {
				const have = hit.inLibrary;
				let mark: { workId: string; entryId: string };
				if (have?.entryId) {
					// Already in the library: move the entry rather than adding it twice.
					const r = await api.updateEntry({ entryId: have.entryId, patch: { status } });
					if (!r.ok) return notify(r.error, { tone: "error" });
					mark = { workId: have.workId, entryId: have.entryId };
				} else {
					const r = await api.addFromHit({ source: hit.source, sourceId: hit.sourceId, kind: hit.kind, status });
					if (!r.ok) return notify(r.error, { tone: "error" });
					mark = { workId: r.workId, entryId: r.entryId };
				}
				// Show ✓ In Library at once, then let every browse page refetch when next shown.
				qc.setQueriesData<InfiniteData<Page>>({ queryKey: ["browse"] }, (data) =>
					data && {
						...data,
						pages: data.pages.map((p) => ({ ...p, hits: p.hits.map((h) => (hitKey(h) === key ? { ...h, inLibrary: mark } : h)) })),
					},
				);
				void qc.invalidateQueries({ queryKey: ["browse"], refetchType: "none" });
				refresh();
				notify(`${have ? "Moved" : "Added"} ${hit.title} to ${STATUS_LABEL[status]}.`, {
					action: { label: "Open", run: () => void openWork(mark.workId) },
				});
			} catch (e) {
				notify(message(e), { tone: "error" });
			} finally {
				busy.current.delete(key);
			}
		},
		[notify, openWork, qc, refresh],
	);
	const addToBacklog = useCallback((hit: CatalogHit) => void add(hit, "backlog"), [add]);

	const sel = useGridSelection(shown, {
		onOpen: (item) => void openHit(item.hit),
		onKey: (e, item) => {
			const status = ADD_KEYS[e.key];
			if (!status) return false;
			void add(item.hit, status);
			return true;
		},
		statusText: (item) => {
			const h = item.hit;
			const by = h.creators[0]?.name;
			return [h.title, by, hitSubline(h), h.inLibrary ? "In your library" : "b s c to add"].filter(Boolean).join(" · ");
		},
	});

	// --- chrome ---
	const sourceName = opts?.sources.map((s) => s.name).join(", ");
	const subtitle = group ? [group.name, canBrowse ? SORT_LABEL[sort] : null, sourceName].filter(Boolean).join(" · ") : undefined;
	const offline = Boolean(lastError && items.length);

	const scope = groups.length ? (
		<>
			<div className="tabs" role="tablist">
				{groups.map((g) => (
					<button key={g.id} type="button" role="tab" aria-selected={g.id === gid} className={`tab${g.id === gid ? " on" : ""}`} onClick={() => pickGroup(g.id)}>
						{g.name}
					</button>
				))}
			</div>
			{canBrowse && opts && (
				<div className="scope-right">
					{offline && <span className="chip mr-1.5">Offline</span>}
					{opts.sorts.length > 1 && (
						<PopButton<BrowseSort>
							label="Sort:"
							value={SORT_LABEL[sort]}
							options={opts.sorts.map((s) => ({ value: s, label: SORT_LABEL[s], on: s === sort }))}
							onPick={(s) => setFilters({ sort: s })}
						/>
					)}
					{music ? (
						<TagField key={gid} value={filters.tag} suggestions={opts.genres} onChange={(tag) => setFilters({ tag })} />
					) : (
						opts.genres.length > 0 && (
							<PopButton<string>
								value={genre ?? "All Genres"}
								options={[{ value: "", label: "All Genres", on: !genre }, "-", ...opts.genres.map((g) => ({ value: g, label: g, on: g === genre }))]}
								onPick={(g) => setFilters({ genre: g || null })}
							/>
						)
					)}
					<PopButton<string>
						value={decade?.label ?? "Any Year"}
						options={[{ value: "", label: "Any Year", on: !decade }, "-", ...DECADES.map((d): PopOption<string> => ({ value: d.id, label: d.label, on: d.id === decade?.id }))]}
						onPick={(d) => setFilters({ decade: d || null })}
					/>
				</div>
			)}
		</>
	) : null;

	// --- body ---
	const optsLoading = !opts && !options.error;
	const grid = (
		<>
			<div className="cgrid transition-opacity duration-200" style={{ opacity: results.isPlaceholderData || optsLoading ? 0.55 : 1 }}>
				{shown.map((it) => (
					<HitCard
						key={it.key}
						hit={it.hit}
						onAdd={addToBacklog}
						enterDelay={enterDelays.get(it.key) ?? null}
						{...sel.bind(it.key)}
					/>
				))}
			</div>
			{lastError && <p className="quiet mt-6 text-center">{lastError}</p>}
			{(results.hasNextPage || lastError) && !optsLoading && (
				<div className="mt-[30px] flex justify-center">
					<button type="button" className="btn" disabled={results.isFetchingNextPage} onClick={() => void results.fetchNextPage()}>
						{results.isFetchingNextPage ? "Loading…" : lastError ? "Try Again" : "Show 30 More"}
					</button>
				</div>
			)}
		</>
	);

	let body: ReactNode;
	if (meta.error || options.error) {
		body = <Empty title="Browse isn't available" text={message(meta.error ?? options.error)} />;
	} else if (!opts || (canBrowse && results.isPending)) {
		// Switching groups keeps the old covers (dimmed) until the new ones arrive.
		body = shown.length ? grid : <Skeleton square={music} />;
	} else if (!canBrowse) {
		body = <NeedsKey group={group} opts={opts} onSettings={() => void navigate({ to: "/settings" })} />;
	} else if (results.error && !items.length) {
		body = <Empty title="Couldn't load these" text={message(results.error)} retry={() => void results.refetch()} />;
	} else if (lastError && !items.length) {
		body = <Empty title={`${sourceName ?? "The source"} didn't answer`} text={`${lastError} You may be offline.`} retry={() => void results.refetch()} />;
	} else if (music && !filters.tag && !items.length) {
		body = <Empty title="Pick a tag" text="Type a tag above, like hip-hop or jazz." />;
	} else if (!items.length) {
		body = <Empty title="No results" text="Try another genre or year." />;
	} else {
		body = grid;
	}

	return (
		<div className="page">
			<PageChrome title="Browse" subtitle={subtitle} scope={scope} />
			{opts?.note && canBrowse && <p className="quiet mb-4">{opts.note}</p>}
			{/* A group nothing can browse already says so (NeedsKey); this covers a mixed group with some kinds keyless. */}
			{canBrowse && <KeyHint scope={group?.kinds} className="quiet mb-4" onOpenSettings={() => void navigate({ to: "/settings" })} />}
			{body}
		</div>
	);
}

/**
 * Entrance delays per card: a card plays the fade-and-rise the first time it appears (first load,
 * "Show More", or new results after a filter change, while the old covers fade out), staggered in
 * order. The delay sticks to the key, so later re-renders never cut the animation short.
 */
function useEntrance(items: Item[]): Map<string, number> {
	const delays = useRef(new Map<string, number>()).current;
	const present = new Set(items.map((it) => it.key));
	// Cards that left forget their delay, so they animate again if they come back.
	for (const key of delays.keys()) if (!present.has(key)) delays.delete(key);
	let n = 0;
	for (const it of items) if (!delays.has(it.key)) delays.set(it.key, Math.min(n++ * 18, 360));
	return delays;
}

/** Music browses by Last.fm tag: a field with suggestions, applied after a short pause or on ↩. */
function TagField({ value, suggestions, onChange }: { value: string | null; suggestions: string[]; onChange: (tag: string | null) => void }) {
	const [text, setText] = useState(value ?? "");
	const latest = useRef(onChange);
	latest.current = onChange;
	useEffect(() => {
		const tag = text.trim().toLowerCase() || null;
		if (tag === (value ?? null)) return;
		const t = setTimeout(() => latest.current(tag), suggestions.includes(text) ? 0 : 600);
		return () => clearTimeout(t);
	}, [text, value, suggestions]);
	return (
		<>
			<input
				className="field h-[26px] w-48 py-0 text-[12.5px]"
				list="browse-tags"
				placeholder="Tag, like hip-hop"
				aria-label="Tag"
				value={text}
				onChange={(e) => setText(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						latest.current(text.trim().toLowerCase() || null);
						e.currentTarget.blur();
					} else if (e.key === "Escape") {
						if (text) setText("");
						else e.currentTarget.blur();
					}
				}}
			/>
			<datalist id="browse-tags">
				{suggestions.map((s) => (
					<option key={s} value={s} />
				))}
			</datalist>
		</>
	);
}

function NeedsKey({ group, opts, onSettings }: { group: MediumGroup | undefined; opts: BrowseOptions; onSettings: () => void }) {
	const what = group?.name.toLowerCase() ?? "this";
	if (!opts.missingKeys.length) return <Empty title="Nothing to browse here yet" text={opts.note ?? `No source can browse ${what} yet.`} />;
	const names = opts.missingKeys.map((k) => k.name);
	const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0]!;
	return (
		<div className="empty">
			<b>Needs a key</b>
			Add {article(list)} {list} key in Settings to browse {what}.
			<div className="actions">
				<button type="button" className="btn-primary" onClick={onSettings}>
					Open Settings
				</button>
			</div>
		</div>
	);
}

function Empty({ title, text, retry }: { title: string; text: string; retry?: () => void }) {
	return (
		<div className="empty">
			<b>{title}</b>
			{text}
			{retry && (
				<div className="actions">
					<button type="button" className="btn" onClick={retry}>
						Try Again
					</button>
				</div>
			)}
		</div>
	);
}

/** Grey cards in the shape of the grid while the first page loads. */
function Skeleton({ square }: { square: boolean }) {
	return (
		<div className="cgrid" aria-busy="true" aria-label="Loading">
			{Array.from({ length: 12 }, (_, i) => (
				<div key={i} style={{ width: 150, animation: `rise-in 320ms var(--ease-mac) ${i * 25}ms both` }}>
					<div className="animate-pulse rounded-[6px] bg-fill-2" style={{ height: square ? 150 : 225 }} />
					<div className="mt-2.5 h-3 w-4/5 animate-pulse rounded bg-fill" />
					<div className="mt-1.5 h-2.5 w-1/2 animate-pulse rounded bg-fill" />
				</div>
			))}
		</div>
	);
}
