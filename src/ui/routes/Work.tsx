import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useRouter } from "@tanstack/react-router";
import type { EntryView, HistoryEvent, Kind, Progress, Status, Tier, Unit, WorkView } from "../../shared/rpc";
import { api } from "../rpc";
import { takeWorkFocus, useUiActions } from "../state";
import { Cover } from "../components/Cover";
import { ConfirmDialog, Menu, type MenuItem } from "../components/Dialog";
import { FindOnSources } from "../components/FindOnSources";
import { RatingPicker } from "../components/RatingPicker";
import { WorkForm } from "../components/WorkForm";
import { useKeys } from "../lib/keys";
import { useEntryActions, useRefreshLibrary } from "../lib/mutations";
import { bump as bumpAnim, EASE, pop, reducedMotion } from "../lib/motion";
import { formatDate, ROLE_LABEL, shortDate, STATUS_LABEL, STATUS_ORDER, stars, UNIT_LABEL, UNIT_PLURAL } from "../lib/format";
import { isSquare, kindInfo, kindLabel, useKinds } from "../lib/kinds";
import { StarText, Stars } from "../components/Stars";

// The work page (/work/$workId). The layout pieces (DetailLayout, Hero, WorkSections) are shared
// with the catalogue page for hits that aren't in the library yet.

export function WorkPage() {
	const { workId } = useParams({ from: "/work/$workId" });
	const data = useQuery({ queryKey: ["work", workId], queryFn: () => api.getWork({ workId }) });
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const goBack = useBack();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const [editing, setEditing] = useState(false);
	const [finding, setFinding] = useState(false);

	useKeys((e) => {
		if (e.key !== "Escape") return;
		e.preventDefault();
		goBack();
	});

	if (data.isLoading) return <p className="px-7 py-6 text-text-3">Loading…</p>;
	if (!data.data) return <p className="px-7 py-6 text-text-2">This work isn't in your library any more.</p>;
	const { work, entry, history } = data.data;
	const findable = work.source === "manual" || !work.cover.full;
	// Sources sometimes file things oddly (TVmaze lists Vinland Saga as a show). Your pick sticks:
	// it's saved as a hand edit, so a refresh from the source won't undo it.
	const changeKind = async (k: Kind) => {
		if (k === work.kind) return;
		// Still counting in the old kind's default unit? Then switch to the new kind's.
		const [was, now] = [kindInfo(work.kind).unit, kindInfo(k).unit];
		const unit = work.unit === was && now !== work.unit ? { unit: now } : {};
		const r = await api.updateWork({ workId: work.id, patch: { kind: k, ...unit } });
		if (!r.ok) return toast(r.error, "error");
		refresh();
		toast(`${work.title} is now filed under ${kindLabel(k)}.`);
	};

	return (
		<DetailLayout
			work={work}
			vtName={`cv-${work.id}`}
			dashed={entry?.provisional}
			underCover={
				findable && (
					<div className="flex flex-col gap-1.5">
						<button type="button" className="btn w-full justify-center" onClick={() => setFinding(true)}>
							Find Cover &amp; Details
						</button>
						<p className="px-1 text-center text-[11.5px] leading-snug text-text-3">
							{work.source === "manual" ? "Added by hand. Match it to a source for a cover and details." : "No cover yet. Match it to a source for one."}
						</p>
					</div>
				)
			}
		>
			<Hero work={work} onKind={entry ? changeKind : undefined} />
			{entry ? (
				<EntryPanel
					key={entry.id}
					work={work}
					entry={entry}
					tiers={meta.data?.tiers ?? []}
					onEdit={work.editable ? () => setEditing(true) : undefined}
					onFind={() => setFinding(true)}
				/>
			) : (
				<div className="mt-6 max-w-[720px] border-y border-line py-3.5 text-text-2">Not in your library.</div>
			)}
			<WorkSections work={work} onFind={() => setFinding(true)} />
			{entry && history.length > 0 && <HistoryDiary events={history} work={work} />}
			{editing && <WorkForm work={work} onClose={() => setEditing(false)} />}
			{finding && <FindOnSources work={work} onClose={() => setFinding(false)} />}
		</DetailLayout>
	);
}

/** Esc and the back button: return to wherever you came from, or the library on a fresh window. */
export function useBack() {
	const router = useRouter();
	const navigate = useNavigate();
	return () => {
		if (router.history.canGoBack()) router.history.back();
		else navigate({ to: "/library" });
	};
}

// --- layout ------------------------------------------------------------------------------

/** Big sticky cover on the left, the work's colour tinting the top of the page. */
export function DetailLayout({
	work,
	vtName,
	dashed,
	underCover,
	children,
}: {
	work: WorkView;
	vtName: string;
	dashed?: boolean;
	underCover?: ReactNode;
	children: ReactNode;
}) {
	const tint = work.coverColor ?? "#5b615f";
	const width = isSquare(work.kind) ? 300 : 260;
	return (
		<div
			className="relative min-h-full"
			style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${tint} 26%, var(--color-win)) 0, var(--color-win) 520px)` }}
		>
			<div className="grid max-w-[1120px] grid-cols-[auto_minmax(0,1fr)] gap-10 px-9 pb-14 pt-8">
				<div className="sticky top-8 flex flex-col gap-3.5 self-start" style={{ width }}>
					<Cover
						title={work.title}
						kind={work.kind}
						src={work.cover.full ?? work.cover.thumb}
						width={width}
						dashed={dashed}
						creator={work.creators[0]?.name}
						viewTransitionName={vtName}
						style={{ boxShadow: `0 2px 6px rgba(0,0,0,.3), 0 30px 60px -24px color-mix(in srgb, ${tint} 70%, var(--color-shadow))` }}
					/>
					{underCover}
				</div>
				<div className="min-w-0 pt-1">{children}</div>
			</div>
		</div>
	);
}

export function Hero({ work, onKind }: { work: WorkView; onKind?: (k: Kind) => void }) {
	const sourceName = useSourceName(work.source);
	const creator = work.creators[0]?.name;
	const alt = work.altTitles.find((t) => t !== work.title);
	const [kindMenu, setKindMenu] = useState<HTMLElement | null>(null);
	const kinds = useKinds();
	const rest = [work.year, work.releaseStatus && work.releaseStatus !== "finished" ? RELEASE_LABEL[work.releaseStatus] : null].filter(Boolean);
	return (
		<header>
			<div className="flex items-center text-[11.5px] font-semibold uppercase tracking-[0.04em] text-text-2">
				{onKind ? (
					<button
						type="button"
						title="Change which medium this is"
						className={`-ml-1.5 flex items-center gap-1 rounded-md px-1.5 py-0.5 uppercase tracking-[0.04em] hover:bg-fill hover:text-text ${kindMenu ? "bg-fill text-text" : ""}`}
						onClick={(e) => setKindMenu(kindMenu ? null : e.currentTarget)}
					>
						{kindLabel(work.kind)}
						<Chevron />
					</button>
				) : (
					kindLabel(work.kind)
				)}
				{rest.map((x) => (
					<span key={String(x)} className="whitespace-pre">
						{" · "}
						{x}
					</span>
				))}
			</div>
			{kindMenu && onKind && (
				<Menu
					anchor={kindMenu}
					items={kinds.all.map((k) => ({ label: k.label, value: k.id, on: k.id === work.kind }))}
					onPick={(v) => onKind(v as Kind)}
					onClose={() => setKindMenu(null)}
				/>
			)}
			<h1 className="serif mb-1 mt-1.5 text-[36px] font-semibold leading-[1.08] tracking-[-0.005em] text-text">{work.title}</h1>
			{(creator || alt) && (
				<div className="text-[14px] text-text-2">
					{creator}
					{alt && <span className={creator ? "ml-2 text-text-3" : "text-text-3"}>{alt}</span>}
				</div>
			)}
			{work.genres.length > 0 && (
				<div className="my-3.5 flex flex-wrap gap-1.5">
					{work.genres.map((g) => (
						<span key={g} className="chip">
							{g}
						</span>
					))}
				</div>
			)}
			{work.synopsis ? (
				<Synopsis text={work.synopsis} />
			) : (
				<p className={`max-w-[640px] text-[13.5px] text-text-3 ${work.genres.length ? "" : "mt-3"}`}>No synopsis{work.source === "manual" ? " yet." : " from the source."}</p>
			)}
			<SourceLine source={work.source} sourceName={sourceName} url={work.sourceUrl} workId={editableWorkId(work)} />
		</header>
	);
}

const RELEASE_LABEL = { releasing: "Releasing", finished: "Finished", hiatus: "On hiatus", cancelled: "Cancelled", upcoming: "Upcoming" } as const;

function Synopsis({ text }: { text: string }) {
	const [open, setOpen] = useState(false);
	const [clipped, setClipped] = useState(false);
	const p = useRef<HTMLParagraphElement>(null);
	useLayoutEffect(() => {
		const el = p.current;
		if (el && !open) setClipped(el.scrollHeight > el.clientHeight + 1);
	}, [text, open]);
	return (
		<div className="max-w-[640px]">
			<p
				ref={p}
				className="whitespace-pre-line text-[13.5px] leading-[1.5] text-text/85 [user-select:text]"
				style={open ? undefined : { display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}
			>
				{text}
			</p>
			{(clipped || open) && (
				<button type="button" className="mt-1 text-[12px] font-medium text-text-2 hover:text-text" onClick={() => setOpen(!open)}>
					{open ? "Less" : "More"}
				</button>
			)}
		</div>
	);
}

/** Where the details came from, with a link back (TVmaze's licence and MangaUpdates' policy ask for one). */
function SourceLine({ source, sourceName, url, workId }: { source: string; sourceName: string; url: string | null; workId?: string }) {
	const { toast } = useUiActions();
	if (source === "manual") return <div className="mt-2.5 text-[12px] text-text-3">Added by hand</div>;
	if (url && workId)
		return (
			<div className="mt-2.5 flex items-baseline gap-3 text-[12px]">
				<span className="text-text-3">Data from {sourceName}</span>
				<button
					type="button"
					title={url}
					className="text-accent hover:underline"
					onClick={async () => {
						const r = await api.openSourcePage({ workId });
						if (!r.ok) toast(r.error);
					}}
				>
					View on {sourceName} ↗
				</button>
			</div>
		);
	return (
		<div className="mt-2.5 flex items-baseline gap-3 text-[12px]">
			<span className="text-text-3">From {sourceName}</span>
			{url && (
				<button
					type="button"
					title={url}
					className="text-accent hover:underline"
					onClick={() => {
						const copied = navigator.clipboard?.writeText(url);
						if (!copied) return toast(url);
						copied.then(
							() => toast(`Copied the ${sourceName} link.`),
							() => toast(url),
						);
					}}
				>
					Copy {sourceName} link
				</button>
			)}
		</div>
	);
}

/** Works in the library have a real id; catalogue previews (not stored yet) don't, so they keep the copy link. */
const editableWorkId = (work: { id: string; createdAt?: string }) => (work.id && !work.id.includes(":") ? work.id : undefined);

/** Display name for a source id, from the source catalog (cached; Settings uses the same query). */
export function useSourceName(id: string): string {
	const sources = useQuery({ queryKey: ["sources"], queryFn: () => api.getSources({}), staleTime: 60_000 });
	return sources.data?.find((s) => s.id === id)?.name ?? id.charAt(0).toUpperCase() + id.slice(1);
}

// --- the entry row -----------------------------------------------------------------------

function EntryPanel({
	work,
	entry,
	tiers,
	onEdit,
	onFind,
}: {
	work: WorkView;
	entry: EntryView;
	tiers: Tier[];
	onEdit?: () => void;
	onFind: () => void;
}) {
	const navigate = useNavigate();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const rating = useRef<HTMLDivElement>(null);
	const noteRef = useRef<HTMLTextAreaElement>(null);
	const heart = useRef<HTMLSpanElement>(null);
	const plus = useRef<HTMLButtonElement>(null);
	const [prompt, setPrompt] = useState<"rating" | "end" | null>(null);
	const [menu, setMenu] = useState<{ which: "status" | "more"; anchor: HTMLElement } | null>(null);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [showDates, setShowDates] = useState(false);
	const actions = useEntryActions({ onConfirmRating: () => setPrompt("rating"), onReachedEnd: () => setPrompt("end") });
	const set = (patch: Parameters<typeof actions.update>[1]) => actions.update(entry.id, patch);
	const label = entry.rating ? (tiers.find((t) => t.rating === entry.rating)?.label ?? null) : null;
	const unit: Unit = entry.progress.unit ?? work.unit;
	const tracksProgress = unit !== "none" || Boolean(entry.progress.text);

	// Opened with "c" from the palette, or r / e on a card: focus that field once the page has moved in.
	// Kept in a ref so StrictMode's second effect run still knows what was asked for.
	const wanted = useRef<"rating" | "note" | null | undefined>(undefined);
	useEffect(() => {
		if (wanted.current === undefined) wanted.current = takeWorkFocus();
		const field = wanted.current;
		if (!field) return;
		const t = setTimeout(() => {
			wanted.current = null;
			(field === "rating" ? rating.current : noteRef.current)?.focus();
		}, 380);
		return () => clearTimeout(t);
	}, []);

	const toggleLove = () => {
		pop(heart.current);
		set({ loved: !entry.loved });
	};
	const bump = (d: 1 | 0.5) => {
		if (!tracksProgress || entry.progress.text) return toast(entry.progress.text ? "Progress is a note right now. Click it to set a number." : `${kindInfo(work.kind).pluralLabel} don't track progress.`);
		if (d === 0.5 && unit !== "chapter" && unit !== "volume") return toast("Half steps are for chapters and volumes.");
		bumpAnim(plus.current);
		actions.bump(entry.id, d);
	};
	const back = () => {
		const patch = stepBack(entry.progress, work.kind === "show", work.seasonEpisodes);
		if (patch === undefined) return toast(entry.progress.value === null ? "Nothing to undo." : "Click the progress to set it exactly.");
		set({ progress: patch });
	};
	const setStatus = (s: Status) => s !== entry.status && set({ status: s });

	useKeys((e) => {
		const map: Record<string, () => void> = {
			r: () => rating.current?.focus(),
			l: toggleLove,
			p: () => (entry.rating === null ? toast("Rate it first: provisional only applies to a rating.") : set({ provisional: !entry.provisional })),
			b: () => setStatus("backlog"),
			s: () => setStatus("in_progress"),
			c: () => setStatus("completed"),
			e: () => noteRef.current?.focus(),
			"=": () => bump(1),
			"+": () => bump(1),
			".": () => bump(0.5),
			"-": back,
			"−": back,
		};
		const fn = map[e.key];
		if (fn) {
			e.preventDefault();
			fn();
		}
	});

	// Everything you don't need every day lives in the ⋯ menu.
	const moreItems: MenuItem[] = [
		...(entry.status === "completed" ? [{ label: `Start ${kindInfo(work.kind).again}`, value: "reread" }] : []),
		...(!entry.startedOn || !entry.finishedOn ? [{ label: "Set Dates…", value: "dates" }] : []),
		...(entry.rating !== null ? [{ label: "Rating Might Change", value: "provisional", on: entry.provisional, hint: "p" }] : []),
		{ label: "I Own a Copy", value: "owned", on: entry.owned },
		"-",
		...(onEdit ? [{ label: "Edit Details…", value: "edit" }] : []),
		{ label: "Find on Sources…", value: "find" },
		"-",
		{ label: "Remove from Library…", value: "delete", danger: true },
	];
	const pickMore = (v: string) => {
		if (v === "reread") actions.reread(entry.id);
		else if (v === "dates") setShowDates(true);
		else if (v === "provisional") set({ provisional: !entry.provisional });
		else if (v === "owned") set({ owned: !entry.owned });
		else if (v === "edit") onEdit?.();
		else if (v === "find") onFind();
		else if (v === "delete") setConfirmDelete(true);
	};
	// Only dates you've set are shown; Set Dates… in the menu brings up the empty ones.
	const meta: ReactNode[] = [];
	if (entry.startedOn || showDates)
		meta.push(
			<span key="s" className="flex items-center gap-1.5">
				Started <DateInput value={entry.startedOn} onChange={(v) => set({ startedOn: v })} />
			</span>,
		);
	if (entry.finishedOn || showDates)
		meta.push(
			<span key="f" className="flex items-center gap-1.5">
				Finished <DateInput value={entry.finishedOn} onChange={(v) => set({ finishedOn: v })} />
			</span>,
		);
	meta.push(<span key="a">Added {formatDate(localDay(new Date(entry.createdAt)))}</span>);
	if (entry.status === "in_progress" && entry.timesCompleted > 0) meta.push(<Tag key="r">{kindInfo(work.kind).again}</Tag>);
	if (entry.timesCompleted > 1) meta.push(<Tag key="x">×{entry.timesCompleted}</Tag>);
	if (entry.owned) meta.push(<Tag key="o">Owned</Tag>);
	// "Not started" next to something finished or not begun is noise.
	const showProgress =
		tracksProgress && !(entry.progress.value === null && !entry.progress.text && (entry.status === "completed" || entry.status === "backlog"));

	return (
		<section>
			{prompt === "rating" && (
				<Banner>
					Finished. Keep {entry.rating ? <Stars className="text-accent" rating={entry.rating} /> : "the rating"}, or change it?
					<button type="button" className="btn ml-auto !h-6 !px-2.5 !text-[12px]" onClick={() => setPrompt(null)}>
						Keep
					</button>
					<button type="button" className="btn !h-6 !px-2.5 !text-[12px]" onClick={() => (setPrompt(null), rating.current?.focus())}>
						Change
					</button>
				</Banner>
			)}
			{prompt === "end" && (
				<Banner>
					That was the last {UNIT_LABEL[unit].toLowerCase()} we know of.
					<button type="button" className="btn-primary ml-auto !h-6 !px-2.5 !text-[12px]" onClick={() => (setPrompt(null), set({ status: "completed" }))}>
						Mark Completed
					</button>
					<button type="button" className="btn !h-6 !px-2.5 !text-[12px]" onClick={() => setPrompt(null)}>
						Not Yet
					</button>
				</Banner>
			)}

			<div className="mt-6 flex max-w-[720px] flex-wrap items-center gap-x-4 gap-y-3 border-y border-line py-3.5">
				<button
					type="button"
					className={`${popButton} ${menu?.which === "status" ? "bg-fill" : ""}`}
					onClick={(e) => (menu?.which === "status" ? setMenu(null) : setMenu({ which: "status", anchor: e.currentTarget }))}
				>
					{STATUS_LABEL[entry.status]}
					<Chevron />
				</button>
				{showProgress && <ProgressStepper work={work} entry={entry} plusRef={plus} onBump={() => bump(1)} onBack={back} onSet={(p) => set({ progress: p })} />}
				<RatingPicker ref={rating} value={entry.rating} provisional={entry.provisional} label={label} tiers={tiers} onChange={(r) => set({ rating: r })} />
				<span className="ml-auto flex items-center gap-1">
					<button
						type="button"
						title="Love (l)"
						aria-pressed={entry.loved}
						onClick={toggleLove}
						className={`grid h-7 w-8 place-items-center rounded-[7px] bg-fill-2 text-[16px] shadow-[inset_0_0_0_0.5px_var(--color-line)] transition-colors duration-150 ${entry.loved ? "text-accent" : "text-text-2 hover:text-text"}`}
					>
						<span ref={heart} className="inline-block">
							{entry.loved ? "♥" : "♡"}
						</span>
					</button>
					<button
						type="button"
						title="More"
						aria-label="More"
						className={`grid h-7 w-[30px] place-items-center rounded-[7px] text-text-2 hover:bg-fill hover:text-text ${menu?.which === "more" ? "bg-fill-2" : ""}`}
						onClick={(e) => (menu?.which === "more" ? setMenu(null) : setMenu({ which: "more", anchor: e.currentTarget }))}
					>
						<svg viewBox="0 0 16 16" fill="currentColor" className="h-4 w-4">
							<circle cx="3.5" cy="8" r="1.3" />
							<circle cx="8" cy="8" r="1.3" />
							<circle cx="12.5" cy="8" r="1.3" />
						</svg>
					</button>
				</span>
			</div>
			{entry.rating === 9 && <p className="serif mt-2.5 text-[13.5px] italic text-text-2">Would you hand this to someone who doesn't like the genre?</p>}

			<div className="mt-2.5 flex max-w-[720px] flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-text-3">
				{meta.map((m, i) => (
					<span key={i} className="flex items-center gap-1.5">
						{i > 0 && <span aria-hidden>·</span>}
						{m}
					</span>
				))}
			</div>

			{entry.rating === 10 && (
				<JournalField
					id="why"
					label="What did it change?"
					why
					value={entry.why}
					placeholder="Optional"
					onSave={(v) => set({ why: v })}
				/>
			)}
			<JournalField id="note" ref={noteRef} label="Notes" value={entry.note} placeholder="Anything you want to remember (e)" onSave={(v) => set({ note: v })} />

			{menu?.which === "status" && (
				<Menu
					anchor={menu.anchor}
					items={STATUS_ORDER.map((s) => ({ label: STATUS_LABEL[s], value: s, on: s === entry.status, hint: STATUS_KEY[s] }))}
					onPick={(v) => setStatus(v as Status)}
					onClose={() => setMenu(null)}
				/>
			)}
			{menu?.which === "more" && (
				<Menu
					anchor={menu.anchor}
					align="right"
					items={moreItems}
					onPick={pickMore}
					onClose={() => setMenu(null)}
				/>
			)}
			{confirmDelete && (
				<ConfirmDialog
					title="Remove from Library?"
					body={
						<>
							<span className="text-text">{work.title}</span> and its whole history will be removed. This can't be undone.
						</>
					}
					confirm="Remove"
					onClose={() => setConfirmDelete(false)}
					onConfirm={async () => {
						const r = await api.deleteEntry({ entryId: entry.id });
						if (!r.ok) return toast(r.error, "error");
						refresh();
						toast(`Removed ${work.title}.`);
						navigate({ to: "/library" });
					}}
				/>
			)}
		</section>
	);
}

const STATUS_KEY: Partial<Record<Status, string>> = { backlog: "b", in_progress: "s", completed: "c" };

const popButton =
	"flex h-6 items-center gap-1.5 rounded-md bg-fill-2 pl-2.5 pr-2 text-[12.5px] shadow-[inset_0_0_0_0.5px_var(--color-line),0_1px_1px_rgba(0,0,0,0.15)] hover:bg-fill";

const Chevron = () => (
	<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-[9px] w-[9px] text-text-2">
		<path d="m2 3.5 3 3 3-3" />
	</svg>
);

const Tag = ({ children }: { children: ReactNode }) => (
	<span className="rounded bg-fill-2 px-1.5 py-px text-[10px] font-semibold text-text-2">{children}</span>
);

function Banner({ children }: { children: ReactNode }) {
	return <div className="mt-5 flex max-w-[720px] items-center gap-2 rounded-lg bg-accent/10 px-3.5 py-2 text-[12.5px] text-text shadow-[inset_0_0_0_0.5px_var(--color-line)]">{children}</div>;
}

// --- progress ----------------------------------------------------------------------------

/** −1 on the stepper: steps back a season boundary on shows; undefined when there's nothing sensible to do. */
export function stepBack(p: Progress, isShow: boolean, seasons: number[] | null): Partial<Progress> | undefined {
	if (p.value === null || p.text) return undefined;
	const v = Math.round((p.value - 1) * 2) / 2;
	if (v > 0) return { value: v };
	if (isShow && p.season !== null && p.season > 1) {
		const last = seasons?.[p.season - 2];
		return last ? { season: p.season - 1, value: last } : undefined;
	}
	return isShow ? { value: null, season: null } : { value: null };
}

/** How far along, 0–1, or null when the total isn't known. Shows count episodes across seasons. */
export function progressFraction(p: Progress, work: Pick<WorkView, "kind" | "totalUnits" | "seasonEpisodes">): number | null {
	if (p.text) return null;
	const seasons = work.kind === "show" ? work.seasonEpisodes : null;
	if (seasons?.length) {
		const total = seasons.reduce((a, b) => a + b, 0);
		if (!total) return null;
		if (p.value === null) return 0;
		const season = Math.min(Math.max(1, p.season ?? 1), seasons.length);
		const before = seasons.slice(0, season - 1).reduce((a, b) => a + b, 0);
		return Math.min(1, (before + p.value) / total);
	}
	if (!work.totalUnits) return null;
	return p.value === null ? 0 : Math.min(1, p.value / work.totalUnits);
}

/** "Ch. 42 of 120", "S2 E4 of 10", the free-text note, or "Not started". */
export function progressText(entry: Pick<EntryView, "progress" | "progressLabel">, work: Pick<WorkView, "kind" | "totalUnits" | "seasonEpisodes">): string {
	const p = entry.progress;
	if (p.text) return p.text;
	if (p.value === null || !entry.progressLabel) return "Not started";
	if (work.kind === "show" && work.seasonEpisodes?.length && p.season !== null) {
		const inSeason = work.seasonEpisodes[p.season - 1];
		return inSeason ? `${entry.progressLabel} of ${inSeason}` : entry.progressLabel;
	}
	return work.totalUnits && work.kind !== "show" ? `${entry.progressLabel} of ${work.totalUnits}` : entry.progressLabel;
}

function ProgressStepper({
	work,
	entry,
	plusRef,
	onBump,
	onBack,
	onSet,
}: {
	work: WorkView;
	entry: EntryView;
	plusRef: Ref<HTMLButtonElement>;
	onBump: () => void;
	onBack: () => void;
	onSet: (p: Partial<Progress> | null) => void;
}) {
	const [editing, setEditing] = useState(false);
	const frac = progressFraction(entry.progress, work);
	return (
		<span className="relative flex items-center gap-3">
			<span className="inline-flex h-6 items-center rounded-md bg-fill-2 shadow-[inset_0_0_0_0.5px_var(--color-line)]">
				<button type="button" title="−1 (−)" aria-label="Progress −1" onClick={onBack} className="h-6 w-[26px] text-[15px] text-text-2 hover:text-text active:bg-fill">
					−
				</button>
				<button
					type="button"
					title="Set progress"
					onClick={() => setEditing(!editing)}
					className="h-6 min-w-[86px] max-w-[240px] truncate border-x border-line px-1.5 text-center font-medium leading-6 hover:bg-fill"
				>
					<Odometer text={progressText(entry, work)} />
				</button>
				<button ref={plusRef} type="button" title="+1 (= or +)" aria-label="Progress +1" onClick={onBump} className="h-6 w-[26px] text-[15px] text-text-2 hover:text-text active:bg-fill">
					+
				</button>
			</span>
			{frac !== null && (
				<span className="h-1 w-[110px] overflow-hidden rounded-full bg-fill-2">
					<i className="block h-full rounded-full bg-accent transition-[width] duration-300 ease-mac" style={{ width: `${Math.round(frac * 100)}%` }} />
				</span>
			)}
			{editing && <ProgressEditor work={work} entry={entry} onSet={onSet} onClose={() => setEditing(false)} />}
		</span>
	);
}

/** The exact-value popover under the stepper: season and value, the unit, or a free-text note. */
function ProgressEditor({ work, entry, onSet, onClose }: { work: WorkView; entry: EntryView; onSet: (p: Partial<Progress> | null) => void; onClose: () => void }) {
	const isShow = work.kind === "show";
	const p = entry.progress;
	const [season, setSeason] = useState(p.season?.toString() ?? (isShow ? "1" : ""));
	const [value, setValue] = useState(p.value?.toString() ?? "");
	const [unit, setUnit] = useState<Unit>(p.unit ?? work.unit);
	const [text, setText] = useState(p.text ?? "");
	const [bad, setBad] = useState<string | null>(null);
	const box = useRef<HTMLFormElement>(null);

	useLayoutEffect(() => {
		box.current?.querySelector<HTMLInputElement>("input")?.select();
		if (!reducedMotion()) box.current?.animate([{ opacity: 0, transform: "scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 120, easing: EASE });
	}, []);
	useEffect(() => {
		// The stepper itself toggles the editor, so a click there isn't "outside".
		const onDown = (e: MouseEvent) => !box.current?.parentElement?.contains(e.target as Node) && onClose();
		window.addEventListener("mousedown", onDown, true);
		return () => window.removeEventListener("mousedown", onDown, true);
	}, [onClose]);

	const save = () => {
		if (text.trim()) {
			onSet({ text: text.trim() });
			return onClose();
		}
		const num = (s: string) => (s.trim() === "" ? null : Number(s));
		const v = num(value);
		const s = isShow ? num(season) : null;
		if ((v !== null && (Number.isNaN(v) || v < 0 || (v * 2) % 1 !== 0)) || (s !== null && (!Number.isInteger(s) || s < 1)))
			return setBad("Use whole numbers (or .5 for chapters and volumes).");
		onSet(isShow ? { season: v === null ? null : s, value: v, text: null } : { value: v, unit, text: null });
		onClose();
	};

	return (
		<form
			ref={box}
			data-dialog
			className="frosted absolute left-0 top-8 z-30 flex w-[300px] flex-col gap-2.5 rounded-[10px] p-3 text-[12.5px] shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),inset_0_0_0_0.5px_rgba(255,255,255,0.1),0_12px_32px_rgba(0,0,0,0.45)]"
			onSubmit={(e) => {
				e.preventDefault();
				save();
			}}
			onKeyDown={(e) => {
				if (e.key === "Escape") {
					e.preventDefault();
					e.stopPropagation();
					onClose();
				}
			}}
		>
			<div className="flex items-center gap-2">
				{isShow ? (
					<>
						<label className="flex items-center gap-1.5 text-text-2">
							Season <input className="field w-14 !py-1 text-center" inputMode="numeric" value={season} onChange={(e) => setSeason(e.target.value)} />
						</label>
						<label className="flex items-center gap-1.5 text-text-2">
							Episode <input className="field w-16 !py-1 text-center" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
						</label>
					</>
				) : (
					<>
						<input className="field w-20 !py-1 text-center" inputMode="decimal" value={value} placeholder="0" onChange={(e) => setValue(e.target.value)} />
						<select className="field !py-1" value={unit} onChange={(e) => setUnit(e.target.value as Unit)} title="Count this one in…">
							{(["chapter", "episode", "volume", "page", "track"] as Unit[]).map((u) => (
								<option key={u} value={u}>
									{UNIT_PLURAL[u].charAt(0).toUpperCase() + UNIT_PLURAL[u].slice(1)}
								</option>
							))}
						</select>
						{work.totalUnits ? <span className="text-text-3">of {work.totalUnits}</span> : null}
					</>
				)}
			</div>
			<input className="field !py-1" value={text} placeholder="Or a note, like: progress on Stremio" onChange={(e) => setText(e.target.value)} />
			{bad && <p className="text-danger">{bad}</p>}
			<div className="flex items-center gap-2">
				<button
					type="button"
					className="btn-ghost -ml-2 !text-[12px]"
					onClick={() => {
						onSet(isShow ? { value: null, season: null, text: null } : { value: null, text: null });
						onClose();
					}}
				>
					Clear
				</button>
				<button type="button" className="btn ml-auto !h-6 !px-2.5 !text-[12px]" onClick={onClose}>
					Cancel
				</button>
				<button type="submit" className="btn-primary !h-6 !px-2.5 !text-[12px]">
					Set
				</button>
			</div>
		</form>
	);
}

/** The progress number rolls like an odometer (260 ms): the old text slides up and out, the new one in. */
function Odometer({ text }: { text: string }) {
	const [state, setState] = useState({ old: null as string | null, cur: text, n: 0 });
	if (text !== state.cur) setState({ old: state.cur, cur: text, n: state.n + 1 });
	const oldEl = useRef<HTMLSpanElement>(null);
	const newEl = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		if (state.old === null) return;
		if (reducedMotion()) return setState((s) => ({ ...s, old: null }));
		const opts = { duration: 260, easing: EASE };
		oldEl.current?.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-100%)", opacity: 0 }], { ...opts, fill: "forwards" });
		newEl.current?.animate([{ transform: "translateY(100%)", opacity: 0 }, { transform: "none", opacity: 1 }], opts);
		const n = state.n;
		const t = setTimeout(() => setState((s) => (s.n === n ? { ...s, old: null } : s)), 280);
		return () => clearTimeout(t);
	}, [state.n]);
	return (
		<span className="inline-grid overflow-hidden align-bottom">
			{state.old !== null && (
				<span ref={oldEl} style={{ gridArea: "1 / 1" }}>
					{state.old}
				</span>
			)}
			<span ref={newEl} key={state.n} style={{ gridArea: "1 / 1" }}>
				{state.cur}
			</span>
		</span>
	);
}

// --- journal and dates -------------------------------------------------------------------

/** Borderless text that saves when you leave it. "What did it change?" sits behind a 2 px accent rule. */
function JournalField({
	id,
	ref,
	label,
	value,
	placeholder,
	why,
	onSave,
}: {
	id: string;
	ref?: Ref<HTMLTextAreaElement>;
	label: string;
	value: string | null;
	placeholder: string;
	why?: boolean;
	onSave: (v: string | null) => void;
}) {
	const [draft, setDraft] = useState(value ?? "");
	// A saved value coming back never overwrites what you're still typing.
	const focused = useRef(false);
	useEffect(() => {
		if (!focused.current) setDraft(value ?? "");
	}, [value]);
	const lines = Math.max(1, draft.split("\n").length + Math.floor(draft.length / 90));
	return (
		<div className="mt-6 max-w-[720px]">
			<label htmlFor={id} className="mb-1.5 block text-[12px] font-semibold text-text-2">
				{label}
			</label>
			<textarea
				id={id}
				ref={ref}
				value={draft}
				placeholder={placeholder}
				rows={Math.min(14, lines)}
				spellCheck
				onChange={(e) => setDraft(e.target.value)}
				onFocus={() => (focused.current = true)}
				onBlur={() => {
					focused.current = false;
					const next = draft.trim() ? draft : null;
					if (next !== value) onSave(next);
				}}
				onKeyDown={(e) => {
					// Esc leaves the field (saving it); ⌘↩ does too.
					if (e.key === "Escape" || (e.key === "Enter" && e.metaKey)) {
						e.preventDefault();
						e.stopPropagation();
						e.currentTarget.blur();
					}
				}}
				style={{ fieldSizing: "content" }}
				className={`block min-h-[1.6em] w-full resize-none border-0 bg-transparent py-0.5 outline-none placeholder:text-text-3 ${
					why ? "serif border-l-2 border-solid border-accent pl-3.5 text-[16px] italic leading-[1.5]" : "text-[13.5px] leading-[1.55]"
				}`}
			/>
		</div>
	);
}

/** Plain text, not <input type="date">: WebKit draws today's date inside an empty date field, which looks set. */
function DateInput({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
	const [draft, setDraft] = useState(value ?? "");
	const [bad, setBad] = useState(false);
	useEffect(() => setDraft(value ?? ""), [value]);
	const commit = () => {
		const v = draft.trim();
		if (v === (value ?? "")) return setBad(false);
		if (v === "") return onChange(null);
		const ok = /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T12:00:00`).getTime());
		setBad(!ok);
		if (ok) onChange(v);
	};
	return (
		<input
			value={draft}
			placeholder="—"
			size={10}
			onChange={(e) => setDraft(e.target.value)}
			onBlur={commit}
			onKeyDown={(e) => {
				if (e.key === "Enter" || e.key === "Escape") {
					if (e.key === "Escape") setDraft(value ?? "");
					e.preventDefault();
					e.stopPropagation();
					e.currentTarget.blur();
				}
			}}
			title={bad ? "Use YYYY-MM-DD, like 2026-11-06" : "YYYY-MM-DD"}
			className={`w-[78px] rounded bg-transparent px-1 py-px text-[12px] tabular-nums outline-none placeholder:text-text-3 hover:bg-fill focus:bg-fill-2 ${bad ? "text-danger" : "text-text-2"}`}
		/>
	);
}

// --- sections ----------------------------------------------------------------------------

export function WorkSections({ work, onFind }: { work: WorkView; onFind?: () => void }) {
	const d = work.details;
	const byRole = new Map<string, string[]>();
	for (const c of work.creators) byRole.set(c.role, [...(byRole.get(c.role) ?? []), c.name]);

	const units =
		work.kind === "show" && work.seasonEpisodes?.length
			? `${work.seasonEpisodes.length} season${work.seasonEpisodes.length === 1 ? "" : "s"} · ${work.seasonEpisodes.reduce((a, b) => a + b, 0)} episodes`
			: work.totalUnits && work.unit !== "none"
				? `${work.totalUnits} ${UNIT_PLURAL[work.unit]}`
				: null;
	const facts: [string, ReactNode][] = [];
	if (work.releaseDate) facts.push(["Released", formatDate(work.releaseDate)]);
	if (work.releaseStatus) facts.push(["Status", RELEASE_LABEL[work.releaseStatus]]);
	if (units) facts.push(["Length", units]);
	if (d.runtime_minutes) facts.push(["Runtime", d.runtime_minutes >= 60 ? `${Math.floor(d.runtime_minutes / 60)} h ${d.runtime_minutes % 60} min` : `${d.runtime_minutes} min`]);
	if (d.network) facts.push(["Network", d.network]);
	if (d.platforms?.length) facts.push(["Platforms", d.platforms.join(", ")]);
	if (d.pages) facts.push(["Pages", d.pages]);
	if (d.magazine) facts.push(["Serialised in", d.magazine]);
	if (work.country) facts.push(["Country", work.country]);
	if (work.tags.length) facts.push(["Tags", work.tags.slice(0, 12).join(", ")]);

	return (
		<>
			{(byRole.size > 0 || work.editable) && <Section title="Who Made It">
				{byRole.size ? (
					<Rows rows={[...byRole].map(([role, names]) => [ROLE_LABEL[role] ?? role.charAt(0).toUpperCase() + role.slice(1), names.join(", ")])} />
				) : (
					<p className="text-[12.5px] text-text-3">
						{work.editable ? "Nobody added yet. " : "No credits from the source."}
						{work.editable && onFind && (
							<button type="button" className="text-accent hover:underline" onClick={onFind}>
								Find on sources
							</button>
						)}
					</p>
				)}
			</Section>}
			{d.cast?.length ? <Cast cast={d.cast} title={work.kind === "anime" ? "Voice Cast" : "Cast"} /> : null}
			{work.kind === "show" && work.seasonEpisodes?.length ? (
				<Section title="Seasons" count={work.seasonEpisodes.length}>
					<div className="flex flex-wrap gap-1.5">
						{work.seasonEpisodes.map((n, i) => (
							<span key={i} className="chip">
								<span className="text-text">S{i + 1}</span> · {n} ep
							</span>
						))}
					</div>
				</Section>
			) : null}
			{facts.length > 0 && (
				<Section title="Details">
					<Rows rows={facts} />
				</Section>
			)}
			{d.tracks?.length ? (
				<Section title="Tracklist" count={d.tracks.length}>
					<ol className="max-w-[640px]">
						{d.tracks.map((t) => (
							<li key={t.n} className="flex gap-3 border-line py-1.5 text-[12.5px] [&+&]:border-t">
								<span className="w-6 shrink-0 text-right text-text-3">{t.n}</span>
								<span className="min-w-0 flex-1 truncate">{t.title}</span>
								{t.seconds ? (
									<span className="text-text-3">
										{Math.floor(t.seconds / 60)}:{String(t.seconds % 60).padStart(2, "0")}
									</span>
								) : null}
							</li>
						))}
					</ol>
				</Section>
			) : null}
		</>
	);
}

function Cast({ cast, title }: { cast: { name: string; character?: string }[]; title: string }) {
	const [all, setAll] = useState(false);
	const shown = all ? cast : cast.slice(0, 12);
	return (
		<Section title={title} count={cast.length}>
			<div className="grid max-w-[720px] grid-cols-2 gap-x-8 gap-y-1.5 text-[12.5px] xl:grid-cols-3">
				{shown.map((c, i) => (
					<div key={`${c.name}-${i}`} className="truncate">
						{c.name}
						{c.character && <span className="text-text-2"> as {c.character}</span>}
					</div>
				))}
			</div>
			{cast.length > 12 && <LinkButton onClick={() => setAll(!all)}>{all ? "Show Less" : "Show All"}</LinkButton>}
		</Section>
	);
}

export function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
	return (
		<section className="mt-[34px]">
			<h2 className="serif mb-3 flex items-baseline gap-2 text-[18px] font-semibold leading-tight">
				{title}
				{count !== undefined && <span className="font-sans text-[12px] font-normal text-text-3">{count}</span>}
			</h2>
			{children}
		</section>
	);
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
	return (
		<div className="max-w-[640px]">
			{rows.map(([k, v]) => (
				<div key={k} className="flex gap-4 border-line py-[7px] text-[12.5px] [&+&]:border-t">
					<span className="w-[110px] shrink-0 text-text-3">{k}</span>
					<span className="min-w-0 flex-1 [user-select:text]">{v}</span>
				</div>
			))}
		</div>
	);
}

const LinkButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
	<button type="button" className="mt-1.5 text-[12px] text-accent hover:underline" onClick={onClick}>
		{children}
	</button>
);

// --- history as a diary ------------------------------------------------------------------

export interface DiaryRow {
	day: string; // YYYY-MM-DD, local
	label: string;
	text: string;
}

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "Ch. 42", "S2 E4", "Vol. 8.5": the same shapes the core uses for progress labels. */
function progressShort(p: Progress, unit: Unit): string | null {
	if (p.value === null) return null;
	switch (p.unit ?? unit) {
		case "chapter":
			return `Ch. ${p.value}`;
		case "episode":
			return p.season !== null ? `S${p.season} E${p.value}` : `Ep. ${p.value}`;
		case "volume":
			return `Vol. ${p.value}`;
		case "page":
			return `p. ${p.value}`;
		case "track":
			return `Track ${p.value}`;
		default:
			return null;
	}
}

const quote = (v: unknown) => {
	const s = String(v ?? "").replace(/\s+/g, " ").trim();
	return `“${s.length > 60 ? `${s.slice(0, 57)}…` : s}”`;
};

/** One history event in a few words: "Read Ch. 42", "Rated ★★★★½", "Finished". */
export function phrase(e: HistoryEvent, kind: Kind, unit: Unit): string {
	switch (e.type) {
		case "created": {
			const s = (e.to as { status?: Status } | null)?.status;
			return s ? `Added as ${STATUS_LABEL[s]}` : "Added to your library";
		}
		case "status": {
			const to = e.to as Status;
			if (to === "completed") return "Finished";
			if (to === "in_progress") return "Started";
			if (to === "dropped") return "Dropped";
			if (to === "caught_up") return "Caught up";
			return `Moved to ${STATUS_LABEL[to] ?? String(to)}`;
		}
		case "progress": {
			const p = e.to as Progress | null;
			if (!p) return "Progress cleared";
			if (p.text) return `Progress: ${quote(p.text)}`;
			const short = progressShort(p, unit);
			return short ? `${kindInfo(kind).verb} ${short}` : "Progress cleared";
		}
		case "rating":
			return e.to === null ? "Cleared the rating" : `Rated ${stars(e.to as number)}`;
		case "provisional":
			return e.to ? "Rating marked provisional" : "Rating made final";
		case "loved":
			return e.to ? "Loved" : "Removed ♥";
		case "owned":
			return e.to ? "Marked owned" : "Marked not owned";
		case "note":
			return e.to ? `Note: ${quote(e.to)}` : "Cleared the note";
		case "why":
			return e.to ? `What it changed: ${quote(e.to)}` : "Cleared what it changed";
		case "dates":
			return "Changed the dates";
		case "reread": {
			const pass = (e.to as { pass?: number } | null)?.pass;
			return pass ? `Started a reread (pass ${pass})` : "Started a reread";
		}
		default:
			return e.type;
	}
}

/** Kinds where only the day's last event matters ("Read Ch. 40, 41, 42" is just "Read Ch. 42"). */
const LAST_WINS = new Set(["progress", "rating", "provisional", "loved", "owned", "note", "why", "dates"]);

/**
 * The entry's history as diary lines, newest day first. Same-day events merge into one line,
 * in the order they happened; repeated edits of the same thing keep only the last.
 */
export function historyDiary(events: HistoryEvent[], kind: Kind, unit: Unit, now: Date = new Date()): DiaryRow[] {
	const today = localDay(now);
	const yesterday = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
	const byDay = new Map<string, HistoryEvent[]>();
	const chronological = [...events].sort((a, b) => a.at.localeCompare(b.at));
	for (const e of chronological) {
		const day = localDay(new Date(e.at));
		byDay.set(day, [...(byDay.get(day) ?? []), e]);
	}
	const rows: DiaryRow[] = [];
	for (const [day, evs] of byDay) {
		const kept = evs.filter((e, i) => !LAST_WINS.has(e.type) || !evs.slice(i + 1).some((later) => later.type === e.type));
		const label = day === today ? "Today" : day === yesterday ? "Yesterday" : shortDate(day, now);
		rows.push({ day, label, text: kept.map((e) => phrase(e, kind, unit)).join(" · ") });
	}
	return rows.reverse();
}

function HistoryDiary({ events, work }: { events: HistoryEvent[]; work: WorkView }) {
	const [all, setAll] = useState(false);
	const rows = historyDiary(events, work.kind, work.unit);
	const shown = all ? rows : rows.slice(0, 4);
	return (
		<Section title="History" count={events.length}>
			<div className="max-w-[640px]">
				{shown.map((r) => (
					<div key={r.day} className="flex gap-4 border-line py-2 text-[12.5px] [&+&]:border-t">
						<span className="w-[110px] shrink-0 text-text-3">{r.label}</span>
						<span className="min-w-0 flex-1"><StarText text={r.text} starClass="text-accent" /></span>
					</div>
				))}
			</div>
			{rows.length > 4 && <LinkButton onClick={() => setAll(!all)}>{all ? "Show Less" : "Show All"}</LinkButton>}
		</Section>
	);
}
