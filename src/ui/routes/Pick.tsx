import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { placeName } from "../../shared/board";
import { readPick } from "../../shared/command";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { isBuiltinKind } from "../../shared/kinds";
import type { BrowseQuery, BrowseSort, CatalogHit, PickFrom, PickLength, PickQuery, PickView } from "../../shared/rpc";
import { Wave } from "../components/Wave";
import { openThread } from "../components/Thread";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { Cover, coverSrc, HitCover, placeholderColor, previewSrc } from "../components/Cover";
import { CoverCard } from "../components/CoverCard";
import { HitCard, hitKey, hitSubline } from "../components/HitCard";
import { WhereToFind } from "../components/WhereToFind";
import { useGridSelection, useOpenWork } from "../lib/selection";
import { reflow, setMorphTarget } from "../lib/motion";
import { markInLibrary, useRefreshLibrary } from "../lib/mutations";
import { kindYear } from "../lib/format";
import { kindInfo } from "../lib/kinds";
import { DECADES, isKeyError, isNetworkError } from "./Browse";
import { hitVtName, rememberHit } from "./Catalogue";

// Pick (docs/SPEC.md, "Pick"): say what you're in the mood for and get one work back, with the
// reason it was chosen. From your own library the core chooses (src/core/pick.ts, from your
// ratings); "Something New" draws from what Browse would show, leaving out what you already have.

type From = PickFrom | "new";

type Source = Exclude<From, "backlog"> | NonNullable<PickQuery["pool"]>;
const SOURCE_LABEL: Record<Source, string> = {
	queue: "Your plan",
	saved: "Saved",
	all: "Entire Backlog",
	paused: "Something I Paused",
	again: "An Old Favourite",
	new: "Something New",
};
const SOURCE_ORDER: (Source | "-")[] = ["queue", "saved", "all", "-", "paused", "again", "new"];
const WAVE_KIND: Record<string, string> = { Reading: "book", Watching: "movie", Playing: "game", Listening: "album" };
const LENGTH_LABEL: Record<PickLength, string> = { short: "Short", medium: "Medium", long: "Long" };
/** What "Something New" draws from, best first: whichever of these the source can sort by. */
const NEW_SORTS: BrowseSort[] = ["top_rated", "popular", "trending", "new"];
const NEW_SORT_PHRASE: Record<BrowseSort, string> = { top_rated: "Among the top rated on", popular: "Among the most popular on", trending: "Trending on", new: "New on" };

interface Filters {
	pool?: PickQuery["pool"];
	group: string | null;
	from: From;
	genre: string | null;
	length: PickLength | null;
	decade: string | null;
}

// Leaving Pick and coming back keeps what you asked for and what you were handed. `draw` only
// ever goes up, so a pick already shown is never mistaken for a new one.
const memory: { filters: Filters; seen: string[]; draw: number } = {
	filters: { group: null, from: "backlog", genre: null, length: null, decade: null },
	seen: [],
	draw: 0,
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
let seq = 0;

export function PickPage() {
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const [, rerender] = useState(0);
	const filters = memory.filters;
	const setFilters = (patch: Partial<Filters>) => {
		memory.filters = { ...filters, ...patch };
		memory.seen = [];
		memory.draw++;
		rerender((n) => n + 1);
	};

	const ask = useRouterState({ select: (s) => s.location.searchStr });
	useEffect(() => {
		const params = new URLSearchParams(ask);
		const request = readPick(params.get("ask") ?? "");
		if (request) setFilters({ ...request, from: "backlog", group: params.get("group"), genre: null, decade: null });
	}, [ask]);

	const isNew = filters.from === "new";
	const allGroups = meta.data?.groups ?? [];
	// Something new comes from a source, and a source browses one medium group at a time.
	const groups = isNew ? allGroups.filter((g) => g.kinds.some(isBuiltinKind)) : allGroups;
	const group = groups.find((g) => g.id === filters.group) ?? (isNew ? groups[0] : undefined);
	const gid = group?.id ?? null;
	const decade = DECADES.find((d) => d.id === filters.decade) ?? null;

	// --- from your library ---
	const query: PickQuery = {
		pool: filters.pool,
		from: isNew ? "backlog" : (filters.from as PickFrom),
		group: gid,
		genre: filters.genre,
		length: filters.length,
		yearFrom: decade?.from ?? null,
		yearTo: decade?.to ?? null,
	};
	const local = useQuery({
		queryKey: ["pick", query, memory.draw],
		queryFn: () => api.pick({ ...query, seen: memory.seen }),
		enabled: !isNew,
		placeholderData: (prev) => prev,
	});
	// Another: the next pick is fetched first; then its cover glides up from the shelf into the banner,
	// the words cross-fade and the shelf closes the gap (never a one-frame swap).
	const qc = useQueryClient();
	const drawing = useRef(false);
	const another = async (entryId: string, prefer?: string) => {
		if (drawing.current) return;
		drawing.current = true;
		// After a full round it starts again from the one just shown.
		const seen = local.data?.wrapped ? [entryId] : [...memory.seen, entryId];
		const draw = memory.draw + 1;
		try {
			await qc.prefetchQuery({ queryKey: ["pick", query, draw], queryFn: () => api.pick({ ...query, seen, prefer }) });
		} finally {
			drawing.current = false;
		}
		reflow(() => {
			memory.seen = seen;
			memory.draw = draw;
			rerender((n) => n + 1);
		});
	};
	// Starting a pick refreshes every view, this one included: until its page opens, the pick you
	// started stays on screen rather than the next one flashing up.
	const [held, setHeld] = useState<PickView | null>(null);
	const view = held ?? local.data;

	// --- something new ---
	const options = useQuery({ queryKey: ["browseOptions", gid], queryFn: () => api.browseOptions({ group: gid! }), enabled: isNew && Boolean(gid), staleTime: 5 * 60_000 });
	const opts = isNew ? options.data : undefined;

	const genres = isNew ? (opts?.genres ?? []) : (local.data?.genres ?? []);
	// A remembered genre the new pool doesn't have still shows, so you can see why nothing fits and clear it.
	const genreOptions: PopOption<string>[] = [
		{ value: "", label: "Any Genre", on: !filters.genre },
		"-",
		...[...new Set([...(filters.genre ? [filters.genre] : []), ...genres])].map((g) => ({ value: g, label: g, on: g === filters.genre })),
	];

	const source: Source = filters.from === "backlog" ? (filters.pool ?? (view?.queued ? "queue" : "all")) : filters.from;
	const scope = (
		<>
			<PopButton<Source>
				value={SOURCE_LABEL[source]}
				options={SOURCE_ORDER.map((s) => (s === "-" ? "-" : { value: s, label: SOURCE_LABEL[s], on: source === s }))}
				onPick={(s) => setFilters(s === "queue" || s === "saved" || s === "all" ? { from: "backlog", pool: s, genre: null } : { from: s, genre: null })}
			/>
			<div className="scope-right">
				<PopButton<string>
					value={group?.name ?? "All Media"}
					options={[
						...(isNew ? [] : ([{ value: "", label: "All Media", on: !gid }, "-"] as PopOption<string>[])),
						...groups.map((g): PopOption<string> => ({ value: g.id, label: g.name, on: g.id === gid })),
					]}
					onPick={(g) => setFilters({ group: g || null, genre: null })}
				/>
				<PopButton<string> value={filters.genre ?? "Any Genre"} options={genreOptions} onPick={(g) => setFilters({ genre: g || null })} />
				{!isNew && (
					<PopButton<string>
						value={filters.length ? LENGTH_LABEL[filters.length] : "Any Length"}
						options={[
							{ value: "", label: "Any Length", on: !filters.length },
							"-",
							...(Object.keys(LENGTH_LABEL) as PickLength[]).map((l): PopOption<string> => ({ value: l, label: LENGTH_LABEL[l], on: l === filters.length })),
						]}
						onPick={(l) => setFilters({ length: (l || null) as PickLength | null })}
					/>
				)}
				<PopButton<string>
					value={decade?.label ?? "Any Year"}
					options={[
						{ value: "", label: "Any Year", on: !decade },
						"-",
						...DECADES.map((d): PopOption<string> => ({ value: d.id, label: d.label, on: d.id === decade?.id })),
					]}
					onPick={(d) => setFilters({ decade: d || null })}
				/>
			</div>
		</>
	);

	let body: ReactNode;
	if (isNew) {
		body = !gid ? (
			<Empty title="Nothing to draw from" text="No source can browse your media kinds yet." />
		) : !opts ? (
			options.error ? <Empty title="Pick isn't available" text={message(options.error)} /> : null
		) : !opts.sources.length ? (
			<Empty title="Needs a key" text={opts.note ?? "Add a key in Settings to find new things here."} />
		) : (
			<NewPick
				// A new question starts a new draw.
				key={`${gid}|${filters.genre}|${filters.decade}`}
				group={gid}
				music={Boolean(group?.kinds.includes("album"))}
				sort={NEW_SORTS.find((s) => opts.sorts.includes(s)) ?? opts.sorts[0] ?? "popular"}
				genre={filters.genre && opts.genres.includes(filters.genre) ? filters.genre : null}
				yearFrom={decade?.from ?? null}
				yearTo={decade?.to ?? null}
				sourceName={opts.sources.map((s) => s.name).join(", ")}
			/>
		);
	} else if (local.error && !held) {
		body = <Empty title="Pick isn't available" text={message(local.error)} />;
	} else if (!view) {
		body = null;
	} else if (!view.pick) {
		body =
			filters.from === "backlog" && !view.pool && (view.queued || filters.pool) && filters.pool !== "all" ? (
				<Empty
					title={filters.pool === "saved" ? "Nothing in Saved here" : "Nothing on your plan here"}
					text="Try another source."
					retry={() => setFilters({ pool: "all", group: null, genre: null, length: null, decade: null })}
					retryLabel="Entire Backlog"
				/>
			) : (
				<NoFit view={view} from={filters.from as PickFrom} />
			);
	} else {
		// Which draw this is: the count goes up with each Another and starts again after a full round.
		const nth = view.wrapped ? 1 : Math.min(memory.seen.length + 1, view.fits);
		body = (
			<LibraryPick
				view={view}
				nth={nth}
				from={filters.from as PickFrom}
				dim={local.isPlaceholderData && !held}
				onAnother={another}
				canBroaden={(source !== "all" && (source !== "saved" || !!view.queued)) || view.pool > view.fits}
				onBroaden={() => setFilters({ pool: "all", genre: null, length: null, decade: null, group: null })}
				onHold={() => setHeld(view)}
			/>
		);
	}

	return (
		<>
			<PageChrome title="Pick" scope={scope} />
			{body}
		</>
	);
}

// --- a pick from your library ------------------------------------------------------------------

const POOL_NOUN: Record<PickFrom, string> = { backlog: "in your backlog", paused: "you paused", again: "of your favourites" };
/** The pool, in the eyebrow: "3 of 94 · Backlog". */
const POOL_WORD: Record<PickFrom, string> = { backlog: "Backlog", paused: "Paused", again: "Favourites" };

function LibraryPick({
	view,
	nth,
	from,
	dim,
	onAnother,
	onHold,
	canBroaden,
	onBroaden,
}: {
	view: PickView;
	nth: number;
	from: PickFrom;
	dim: boolean;
	onAnother: (entryId: string, prefer?: string) => void;
	canBroaden: boolean;
	onBroaden: () => void;
	/** Keep showing this pick until its page opens. */
	onHold: () => void;
}) {
	const { card, reasons, length } = view.pick!;
	const openWork = useOpenWork();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const [busy, setBusy] = useState(false);
	const [artFailed, setArtFailed] = useState(false);
	// The cover morphs into the work page, as Home's banner does.
	const cover = useRef<HTMLDivElement>(null);
	const open = () => {
		setMorphTarget(cover.current);
		void openWork(card.workId);
	};

	// Starting it is the entry's ordinary change (or a reread, for a favourite); then its page opens.
	const start = async () => {
		if (busy) return;
		setBusy(true);
		try {
			const r =
				from === "again"
					? await api.startReread({ entryId: card.entryId })
					: await api.updateEntry({ entryId: card.entryId, patch: { status: "in_progress" } });
			if (!r.ok) return toast(r.error, "error");
			onHold();
			refresh();
			open();
		} catch (e) {
			toast(message(e), "error");
		} finally {
			setBusy(false);
		}
	};
	const startLabel = from === "again" ? `Start ${kindInfo(card.kind).again}` : from === "paused" ? "Pick It Back Up" : "Start Now";

	// The chart draws another match on the chosen path. The shelf is always available.
	const others = useMemo(() => view.others.map((c) => ({ ...c, key: c.workId })), [view.others]);
	const sel = useGridSelection(others, { onOpen: (c) => void openWork(c.workId), openOnClick: true });

	return (
		<>
			<div className="pick-layout">
				<section className="banner pick" style={{ ["--c" as string]: card.coverColor ?? placeholderColor(card.title, card.kind), opacity: dim ? 0.6 : 1 }}>
					<div className="banner-art" aria-hidden>
						{card.thumb && !artFailed && (
							<img key={card.thumb} src={previewSrc(card.thumb)} alt="" decoding="async" draggable={false} onError={() => setArtFailed(true)} />
						)}
					</div>
					<div ref={cover} className="banner-cover" onClick={open}>
						<Cover title={card.title} kind={card.kind} src={coverSrc(card, COVER)} width={COVER} creator={card.creator} vt={`cv-${card.workId}`} />
					</div>
					<PickText
						eyebrow={`${nth} of ${view.fits} · ${POOL_WORD[from]}`}
						title={card.title}
						meta={[card.creator, kindYear(card.kind, card.year), length]}
						reasons={from === "backlog" && card.reason ? [card.reason] : reasons.slice(0, 1)}
						onOpen={open}
					>
						<button type="button" className="btn-primary" disabled={busy} onClick={() => void start()}>
							{startLabel}
						</button>
						<button
							type="button"
							className="btn"
							disabled={view.fits < 2}
							title={view.fits < 2 ? "It's the only one that fits" : undefined}
							onClick={() => onAnother(card.entryId)}
						>
							Another
						</button>
						<button type="button" className="btn" onClick={open}>
							Open
						</button>
						{card.reasonId && (
							<button type="button" className="intent-link thread-link" onClick={() => openThread(card.reasonId!)}>
								Follow thread ↗
							</button>
						)}
						<WhereToFind kind={card.kind} title={card.title} creator={card.creator} year={card.year} className="btn" />
					</PickText>
				</section>
				<aside className="pick-mix">
					<Wave
						className="mix-wave"
						shares={(view.mix ?? []).map((p) => ({ kind: Object.hasOwn(WAVE_KIND, p.name) ? WAVE_KIND[p.name]! : p.name, n: p.count }))}
						energy={Math.min(1, view.fits / 10)}
					/>
					<div className="mix-title">
						<h2 className="serif">In the mix</h2>
						<span>{view.fits}</span>
					</div>
					{view.mix?.map(({ name, count, next }) => (
						<button
							key={name}
							className={"mix-bar" + (placeName(card) === name ? " current" : "")}
							disabled={!next}
							title={next ? "Pick from " + name : "No more unseen matches in " + name}
							onClick={() => onAnother(card.entryId, next)}
						>
							<span>
								{name}
								{next && <em aria-hidden="true"> ↗</em>}
							</span>
							<span>{count}</span>
							<i>
								<b style={{ width: (100 * count) / (view.mix?.[0]?.count || 1) + "%" }} />
							</i>
						</button>
					))}
					{from === "backlog" && (
						<div className="mix-links">
							{canBroaden && (
								<button className="intent-link" onClick={onBroaden}>
									Show all
								</button>
							)}
							<Link className="thread-link" to="/backlog">
								Open the board ↗
							</Link>
						</div>
					)}
				</aside>
			</div>
			{others.length > 0 && (
				<Others>
					{others.map((c) => (
						<CoverCard key={c.key} card={c} bind={sel.bind(c.key)} sub={kindYear(c.kind, c.year)} />
					))}
				</Others>
			)}
		</>
	);
}

function NoFit({ view, from }: { view: PickView; from: PickFrom }) {
	if (view.pool)
		return <Empty title="Nothing fits" text={`None of the ${view.pool} ${POOL_NOUN[from]} ${view.pool === 1 ? "matches" : "match"}. Try another genre, length or year. A length only fits works that say how long they are.`} />;
	if (from === "backlog") return <Empty title="Your backlog is empty here" text="Add things from Browse or with ⌘K, or ask for Something New." />;
	if (from === "paused") return <Empty title="Nothing paused here" text="Works you put on hold or mean to revisit show up here." />;
	return <Empty title="No favourites here yet" text="Finished works you rated ★★★★ or more, or gave a ♥, show up here." />;
}

// --- something new -----------------------------------------------------------------------------

type Page = { hits: CatalogHit[]; cursor: string | null; error: string | null };

function NewPick({ group, music, sort, genre, yearFrom, yearTo, sourceName }: { group: string; music: boolean; sort: BrowseSort; genre: string | null; yearFrom: number | null; yearTo: number | null; sourceName: string }) {
	// Music browses by tag (Last.fm), so there the genre is the tag.
	const query: BrowseQuery = { group, sort, genre: music ? null : genre, tag: music ? genre : null, yearFrom, yearTo };
	const results = useInfiniteQuery({
		queryKey: ["pickNew", group, sort, genre, yearFrom, yearTo],
		queryFn: ({ pageParam, signal }) => {
			const requestId = `pick-${++seq}`;
			signal.addEventListener("abort", () => void api.cancel({ requestId }));
			return api.browse({ ...query, cursor: pageParam, requestId });
		},
		initialPageParam: null as string | null,
		getNextPageParam: (last: Page) => last.cursor ?? undefined,
		enabled: !music || Boolean(genre),
		staleTime: 60_000,
	});
	const navigate = useNavigate();
	const openWork = useOpenWork();
	const refresh = useRefreshLibrary();
	const qc = useQueryClient();
	const { toast } = useUiActions();
	const cover = useRef<HTMLDivElement>(null);
	const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
	const [chosen, setChosen] = useState<string | null>(null);
	const [added, setAdded] = useState<{ key: string; workId: string } | null>(null);
	const [busy, setBusy] = useState(false);

	const pages = results.data?.pages ?? [];
	const all = useMemo(() => pages.flatMap((p) => p.hits), [pages]);
	const fresh = useMemo(() => all.filter((h) => !h.inLibrary), [all]);
	const left = useMemo(() => fresh.filter((h) => !seen.has(hitKey(h))), [fresh, seen]);
	// From every hit, not only the fresh ones: the one you just added stays up, marked as yours.
	const hit = all.find((h) => hitKey(h) === chosen) ?? null;
	const lastError = pages.length ? pages[pages.length - 1]!.error : null;
	const { hasNextPage, isFetching, fetchNextPage } = results;

	// Draw one when there's none; when this page is used up, fetch the next and draw from that.
	useEffect(() => {
		if (hit || isFetching) return;
		if (left.length) setChosen(hitKey(left[Math.floor(Math.random() * left.length)]!));
		else if (hasNextPage && !lastError) void fetchNextPage();
	}, [hit, left, isFetching, hasNextPage, lastError, fetchNextPage]);

	// Under the pick, the next of what the source turned up, in its order.
	const others = useMemo(() => left.filter((h) => hitKey(h) !== chosen).slice(0, OTHERS).map((h) => ({ key: hitKey(h), hit: h })), [left, chosen]);
	const openHit = (h: CatalogHit) => {
		if (h.inLibrary) return void openWork(h.inLibrary.workId);
		rememberHit(qc, h);
		void navigate({ to: "/c/$source/$kind/$sourceId", params: { source: h.source, kind: h.kind, sourceId: h.sourceId }, viewTransition: true });
	};
	const sel = useGridSelection(others, { onOpen: (it) => openHit(it.hit), openOnClick: true });

	const img = useQuery({ queryKey: ["img", hit?.thumbUrl ?? hit?.coverUrl], queryFn: () => api.cacheImage({ url: (hit!.thumbUrl ?? hit!.coverUrl)! }), enabled: Boolean(hit && (hit.thumbUrl ?? hit.coverUrl)), staleTime: Infinity });

	if (music && !genre) return <Empty title="Pick a genre" text="Music is found by tag: choose one above." />;
	if (results.error) return <Empty title="Couldn't load these" text={message(results.error)} retry={() => void results.refetch()} />;
	if (!hit) {
		if (isFetching || left.length) return null;
		if (lastError)
			return isKeyError(lastError) ? (
				<Empty title={`${sourceName} didn't answer`} text={lastError} retry={() => void navigate({ to: "/settings" })} retryLabel="Open Settings" />
			) : (
				<Empty title={`${sourceName} didn't answer`} text={`${lastError}${isNetworkError(lastError) ? " You may be offline." : ""}`} retry={() => void results.refetch()} />
			);
		return seen.size ? (
			<Empty title="That's all of them" text="Start over, or try another genre or year." retry={() => setSeen(new Set())} retryLabel="Start Over" />
		) : (
			<Empty title="Nothing new here" text="Everything this turned up is already in your library. Try another genre or year." />
		);
	}

	const key = hitKey(hit);
	const mine = hit.inLibrary?.workId ?? (added?.key === key ? added.workId : null);
	// The cover morphs into the page it opens; a catalogue page draws itself from the hit at once.
	const open = () => {
		setMorphTarget(cover.current);
		if (mine) return void openWork(mine);
		openHit(hit);
	};
	const add = async () => {
		if (busy) return;
		setBusy(true);
		try {
			const r = await api.addFromHit({ source: hit.source, sourceId: hit.sourceId, kind: hit.kind, status: "backlog" });
			if (!r.ok) return toast(r.error, "error");
			setAdded({ key, workId: r.workId });
			markInLibrary(qc, hit, { workId: r.workId, entryId: r.entryId });
			refresh();
			toast(`Added ${hit.title} to Backlog.`);
		} catch (e) {
			toast(message(e), "error");
		} finally {
			setBusy(false);
		}
	};
	// Another: draw the next one from the front of the shelf (and fetch its cover) first; then its
	// cover glides up into the banner and the words cross-fade.
	const next = async () => {
		const nowSeen = new Set([...seen, key]);
		const rest = fresh.filter((h) => !nowSeen.has(hitKey(h))).slice(0, 5);
		const following = rest.length ? rest[Math.floor(Math.random() * rest.length)]! : null;
		const url = following && (following.thumbUrl ?? following.coverUrl);
		if (url) await qc.prefetchQuery({ queryKey: ["img", url], queryFn: () => api.cacheImage({ url }), staleTime: Infinity });
		reflow(() => {
			setSeen(nowSeen);
			setChosen(following && hitKey(following));
		});
	};
	const creator = hit.creators[0]?.name ?? null;

	return (
		<>
			<section className="banner pick" style={{ ["--c" as string]: placeholderColor(hit.title, hit.kind) }}>
				<div className="banner-art" aria-hidden>
					{img.data?.src && <img key={img.data.src} src={previewSrc(img.data.src)} alt="" decoding="async" draggable={false} />}
				</div>
				<div ref={cover} className="banner-cover" onClick={open}>
					<HitCover
						title={hit.title}
						kind={hit.kind}
						url={hit.thumbUrl ?? hit.coverUrl}
						width={COVER}
						vt={mine ? `cv-${mine}` : hitVtName(hit.source, hit.sourceId)}
					/>
				</div>
				<PickText
					eyebrow={hitSubline(hit)}
					title={hit.title}
					meta={[hit.kind === "album" ? null : creator]}
					reasons={[`${NEW_SORT_PHRASE[sort]} ${sourceName}${genre ? `, in ${genre}` : ""}.`]}
					onOpen={open}
				>
					{mine ? (
						<button type="button" className="btn-primary" onClick={open}>
							✓ In Backlog · Open
						</button>
					) : (
						<button type="button" className="btn-primary" disabled={busy} onClick={() => void add()}>
							Add to Backlog
						</button>
					)}
					<button type="button" className="btn" onClick={() => void next()}>
						Another
					</button>
					{!mine && (
						<button type="button" className="btn" onClick={open}>
							Open
						</button>
					)}
					<WhereToFind kind={hit.kind} title={hit.title} creator={creator} year={hit.year} className="btn" />
				</PickText>
			</section>
			{others.length > 0 && (
				<Others>
					{others.map((it) => (
						<HitCard key={it.key} hit={it.hit} {...sel.bind(it.key)} />
					))}
				</Others>
			)}
		</>
	);
}

// --- shared pieces -----------------------------------------------------------------------------

/** The pick's cover: lead size, like Home's banner. */
const COVER = 184;
/** How many of the next candidates sit on the shelf under a pick from a source. */
const OTHERS = 14;

/** The shelf under the pick: the others it could have been. */
function Others({ children }: { children: ReactNode }) {
	return (
		<div className="page">
			<section className="section pick-others">
				<h2 className="sh">Other matches</h2>
				<div className="shelf">{children}</div>
			</section>
		</div>
	);
}

function PickText({
	eyebrow,
	title,
	meta,
	reasons,
	onOpen,
	children,
}: {
	eyebrow: string;
	title: string;
	meta: (string | null)[];
	reasons: string[];
	onOpen: () => void;
	children: ReactNode;
}) {
	const sub = meta.filter(Boolean);
	return (
		<div className="banner-text">
			<div className="eyebrow">{eyebrow}</div>
			<h2 className="banner-title" onClick={onOpen}>
				{title}
			</h2>
			{sub.length > 0 && (
				<div className="banner-meta">
					<span className="by">{sub.join(" · ")}</span>
				</div>
			)}
			<p className="pick-why">{reasons.join(" ")}</p>
			<div className="banner-actions">{children}</div>
		</div>
	);
}

function Empty({ title, text, retry, retryLabel = "Try Again" }: { title: string; text: string; retry?: () => void; retryLabel?: string }) {
	return (
		<div className="empty">
			<b>{title}</b>
			{text}
			{retry && (
				<div className="actions">
					<button type="button" className="btn" onClick={retry}>
						{retryLabel}
					</button>
				</div>
			)}
		</div>
	);
}
