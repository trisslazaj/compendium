import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { isBuiltinKind } from "../../shared/kinds";
import type { BrowseQuery, BrowseSort, CatalogHit, PickFrom, PickLength, PickQuery, PickView } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { Cover, coverSrc, HitCover, placeholderColor, previewSrc } from "../components/Cover";
import { hitKey, hitSubline } from "../components/HitCard";
import { WhereToFind } from "../components/WhereToFind";
import { useOpenWork } from "../lib/selection";
import { useRefreshLibrary } from "../lib/mutations";
import { kindYear } from "../lib/format";
import { kindInfo } from "../lib/kinds";
import { DECADES } from "./Browse";
import { hitVtName } from "./Catalogue";

// Pick (docs/SPEC.md, "Pick"): say what you're in the mood for and get one work back, with the
// reason it was chosen. From your own library the core chooses (src/core/pick.ts, from your
// ratings); "Something New" draws from what Browse would show, leaving out what you already have.

type From = PickFrom | "new";

const FROM_LABEL: Record<From, string> = { backlog: "My Backlog", paused: "Something I Paused", again: "An Old Favourite", new: "Something New" };
const FROM_ORDER: From[] = ["backlog", "paused", "again", "new"];
const LENGTH_LABEL: Record<PickLength, string> = { short: "Short", medium: "Medium", long: "Long" };
/** What "Something New" draws from, best first: whichever of these the source can sort by. */
const NEW_SORTS: BrowseSort[] = ["top_rated", "popular", "trending", "new"];
const NEW_SORT_PHRASE: Record<BrowseSort, string> = { top_rated: "Among the top rated on", popular: "Among the most popular on", trending: "Trending on", new: "New on" };

interface Filters {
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

	const isNew = filters.from === "new";
	const allGroups = meta.data?.groups ?? [];
	// Something new comes from a source, and a source browses one medium group at a time.
	const groups = isNew ? allGroups.filter((g) => g.kinds.some(isBuiltinKind)) : allGroups;
	const group = groups.find((g) => g.id === filters.group) ?? (isNew ? groups[0] : undefined);
	const gid = group?.id ?? null;
	const decade = DECADES.find((d) => d.id === filters.decade) ?? null;

	// --- from your library ---
	const query: PickQuery = { from: isNew ? "backlog" : (filters.from as PickFrom), group: gid, genre: filters.genre, length: filters.length, yearFrom: decade?.from ?? null, yearTo: decade?.to ?? null };
	const local = useQuery({
		queryKey: ["pick", query, memory.draw],
		queryFn: () => api.pick({ ...query, seen: memory.seen }),
		enabled: !isNew,
		placeholderData: (prev) => prev,
	});
	const another = (entryId: string) => {
		// After a full round it starts again from the one just shown.
		memory.seen = local.data?.wrapped ? [entryId] : [...memory.seen, entryId];
		memory.draw++;
		rerender((n) => n + 1);
	};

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

	// Like the Library: where it comes from as tabs, the rest as popups.
	const scope = (
		<>
			<div className="tabs" role="tablist">
				{FROM_ORDER.map((f) => (
					<button key={f} type="button" role="tab" aria-selected={f === filters.from} className={`tab${f === filters.from ? " on" : ""}`} onClick={() => setFilters({ from: f, genre: null })}>
						{FROM_LABEL[f]}
					</button>
				))}
			</div>
			<div className="scope-right">
				<PopButton<string>
					value={group?.name ?? "All Media"}
					options={[...(isNew ? [] : ([{ value: "", label: "All Media", on: !gid }, "-"] as PopOption<string>[])), ...groups.map((g): PopOption<string> => ({ value: g.id, label: g.name, on: g.id === gid }))]}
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
					options={[{ value: "", label: "Any Year", on: !decade }, "-", ...DECADES.map((d): PopOption<string> => ({ value: d.id, label: d.label, on: d.id === decade?.id }))]}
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
	} else if (local.error) {
		body = <Empty title="Pick isn't available" text={message(local.error)} />;
	} else if (!local.data) {
		body = null;
	} else if (!local.data.pick) {
		body = <NoFit view={local.data} from={filters.from as PickFrom} />;
	} else {
		body = <LibraryPick view={local.data} from={filters.from as PickFrom} dim={local.isPlaceholderData} onAnother={another} />;
	}

	return (
		<>
			<PageChrome title="Pick" subtitle={[FROM_LABEL[filters.from], group?.name ?? "All Media"].join(" · ")} scope={scope} />
			{body}
		</>
	);
}

// --- a pick from your library ------------------------------------------------------------------

const POOL_NOUN: Record<PickFrom, string> = { backlog: "in your backlog", paused: "you paused", again: "of your favourites" };

function LibraryPick({ view, from, dim, onAnother }: { view: PickView; from: PickFrom; dim: boolean; onAnother: (entryId: string) => void }) {
	const { card, reasons, synopsis, length, genres } = view.pick!;
	const openWork = useOpenWork();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const [busy, setBusy] = useState(false);
	const [artFailed, setArtFailed] = useState(false);
	const open = () => void openWork(card.workId);

	// Starting it is the entry's ordinary change (or a reread, for a favourite); then its page opens.
	const start = async () => {
		if (busy) return;
		setBusy(true);
		try {
			const r = from === "again" ? await api.startReread({ entryId: card.entryId }) : await api.updateEntry({ entryId: card.entryId, patch: { status: "in_progress" } });
			if (!r.ok) return toast(r.error, "error");
			refresh();
			open();
		} catch (e) {
			toast(message(e), "error");
		} finally {
			setBusy(false);
		}
	};
	const startLabel = from === "again" ? `Start ${kindInfo(card.kind).again}` : from === "paused" ? "Pick It Back Up" : "Start Now";
	const count =
		view.fits === view.pool
			? `One of ${view.pool} ${POOL_NOUN[from]}.`
			: `One of ${view.fits} that ${view.fits === 1 ? "fits" : "fit"}, out of ${view.pool} ${POOL_NOUN[from]}.`;

	return (
		<>
			<section className="banner pick" style={{ ["--c" as string]: card.coverColor ?? placeholderColor(card.title, card.kind), opacity: dim ? 0.6 : 1 }}>
				<div className="banner-art" aria-hidden>
					{card.thumb && !artFailed && <img key={card.thumb} src={previewSrc(card.thumb)} alt="" decoding="async" draggable={false} onError={() => setArtFailed(true)} />}
				</div>
				<div className="banner-cover" onClick={open}>
					<Cover title={card.title} kind={card.kind} src={coverSrc(card, COVER)} width={COVER} creator={card.creator} vt={`cv-${card.workId}`} />
				</div>
				<PickText
					eyebrow={[kindYear(card.kind, card.year), length].filter(Boolean).join(" · ")}
					title={card.title}
					by={card.creator}
					reasons={reasons}
					genres={genres}
					synopsis={synopsis}
					onOpen={open}
				>
					<button type="button" className="btn-primary" disabled={busy} onClick={() => void start()}>
						{startLabel}
					</button>
					<button type="button" className="btn" disabled={view.fits < 2} title={view.fits < 2 ? "It's the only one that fits" : undefined} onClick={() => onAnother(card.entryId)}>
						Another
					</button>
					<button type="button" className="btn" onClick={open}>
						Open
					</button>
					<WhereToFind kind={card.kind} title={card.title} creator={card.creator} year={card.year} className="btn" />
				</PickText>
			</section>
			<div className="page">
				<p className="quiet">
					{count}
					{view.wrapped ? " You've seen them all, so it's starting over." : ""}
				</p>
			</div>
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
	const { toast } = useUiActions();
	const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
	const [chosen, setChosen] = useState<string | null>(null);
	const [added, setAdded] = useState<{ key: string; workId: string } | null>(null);
	const [busy, setBusy] = useState(false);

	const pages = results.data?.pages ?? [];
	const fresh = useMemo(() => pages.flatMap((p) => p.hits).filter((h) => !h.inLibrary), [pages]);
	const left = fresh.filter((h) => !seen.has(hitKey(h)));
	const hit = fresh.find((h) => hitKey(h) === chosen) ?? null;
	const lastError = pages.length ? pages[pages.length - 1]!.error : null;
	const { hasNextPage, isFetching, fetchNextPage } = results;

	// Draw one when there's none; when this page is used up, fetch the next and draw from that.
	useEffect(() => {
		if (hit || isFetching) return;
		if (left.length) setChosen(hitKey(left[Math.floor(Math.random() * left.length)]!));
		else if (hasNextPage && !lastError) void fetchNextPage();
	}, [hit, left, isFetching, hasNextPage, lastError, fetchNextPage]);

	const img = useQuery({ queryKey: ["img", hit?.thumbUrl ?? hit?.coverUrl], queryFn: () => api.cacheImage({ url: (hit!.thumbUrl ?? hit!.coverUrl)! }), enabled: Boolean(hit && (hit.thumbUrl ?? hit.coverUrl)), staleTime: Infinity });

	if (music && !genre) return <Empty title="Pick a genre" text="Music is found by tag: choose one above." />;
	if (results.error) return <Empty title="Couldn't load these" text={message(results.error)} retry={() => void results.refetch()} />;
	if (!hit) {
		if (isFetching || left.length) return null;
		if (lastError) return <Empty title={`${sourceName} didn't answer`} text={`${lastError} You may be offline.`} retry={() => void results.refetch()} />;
		return seen.size ? (
			<Empty title="That's all of them" text="Start over, or try another genre or year." retry={() => setSeen(new Set())} retryLabel="Start Over" />
		) : (
			<Empty title="Nothing new here" text="Everything this turned up is already in your library. Try another genre or year." />
		);
	}

	const key = hitKey(hit);
	const mine = added?.key === key ? added.workId : null;
	const open = () =>
		mine ? void openWork(mine) : void navigate({ to: "/c/$source/$kind/$sourceId", params: { source: hit.source, kind: hit.kind, sourceId: hit.sourceId }, viewTransition: true });
	const add = async () => {
		if (busy) return;
		setBusy(true);
		try {
			const r = await api.addFromHit({ source: hit.source, sourceId: hit.sourceId, kind: hit.kind, status: "backlog" });
			if (!r.ok) return toast(r.error, "error");
			setAdded({ key, workId: r.workId });
			refresh();
			toast(`Added ${hit.title} to Backlog.`);
		} catch (e) {
			toast(message(e), "error");
		} finally {
			setBusy(false);
		}
	};
	const next = () => {
		setSeen(new Set([...seen, key]));
		setChosen(null);
	};
	const creator = hit.creators[0]?.name ?? null;

	return (
		<>
			<section className="banner pick" style={{ ["--c" as string]: placeholderColor(hit.title, hit.kind) }}>
				<div className="banner-art" aria-hidden>
					{img.data?.src && <img key={img.data.src} src={previewSrc(img.data.src)} alt="" decoding="async" draggable={false} />}
				</div>
				<div className="banner-cover" onClick={open}>
					<HitCover title={hit.title} kind={hit.kind} url={hit.thumbUrl ?? hit.coverUrl} width={COVER} vt={mine ? `cv-${mine}` : hitVtName(hit.source, hit.sourceId)} />
				</div>
				<PickText eyebrow={hitSubline(hit)} title={hit.title} by={hit.kind === "album" ? null : creator} reasons={[`${NEW_SORT_PHRASE[sort]} ${sourceName}${genre ? `, in ${genre}` : ""}.`]} genres={[]} synopsis={null} onOpen={open}>
					{mine ? (
						<button type="button" className="btn-primary" onClick={open}>
							✓ In Backlog · Open
						</button>
					) : (
						<button type="button" className="btn-primary" disabled={busy} onClick={() => void add()}>
							Add to Backlog
						</button>
					)}
					<button type="button" className="btn" onClick={next}>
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
			<div className="page">
				<p className="quiet">Not in your library. Titles you already have are left out.</p>
			</div>
		</>
	);
}

// --- shared pieces -----------------------------------------------------------------------------

/** The pick's cover: a shelf card's size, like Home's banner. */
const COVER = 150;

/** The words beside the cover: what it is, why it was picked, a little of what it's about, and the buttons. */
function PickText({ eyebrow, title, by, reasons, genres, synopsis, onOpen, children }: { eyebrow: string; title: string; by: string | null; reasons: string[]; genres: string[]; synopsis: string | null; onOpen: () => void; children: ReactNode }) {
	const sub = [by, genres.slice(0, 3).join(", ")].filter(Boolean);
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
			{synopsis && <p className="banner-syn">{synopsis}</p>}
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
