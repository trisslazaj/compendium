import { Bookmark } from "../../components/Bookmark";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { placesFor } from "../../../shared/find";
import type { EntryView, Status, Tier, Unit, WorkView } from "../../../shared/rpc";
import { api } from "../../rpc";
import { takeRatingFocus, useUiActions } from "../../state";
import { ConfirmDialog, Menu, type MenuItem } from "../../components/Dialog";
import { RatingPicker } from "../../components/RatingPicker";
import { findJump, findPlacesQuery } from "../../components/WhereToFind";
import { useKeys } from "../../lib/keys";
import { useEntryActions, useRefreshLibrary } from "../../lib/mutations";
import { bump as bumpAnim, pop } from "../../lib/motion";
import { STATUS_LABEL, STATUS_ORDER, UNIT_LABEL } from "../../lib/format";
import { kindInfo } from "../../lib/kinds";
import { DateInput, JournalField } from "./Journal";
import { Chevron, Tag } from "./parts";
import { stepBack } from "./progress";
import { ProgressStepper } from "./ProgressStepper";

// The entry row (design doc, "Entry row"): status popup, progress stepper, rating and ♥ between two
// hairlines; dates and tags under it; then the journal fields. Owns the page's + key.
// "Keep the rating?" and "That was the last one" ask in the floating notice (SPEC, as Home, the
// Library and Quick Look do), so nothing appears above the row and moves what you're clicking.

export function EntryPanel({
	work,
	entry,
	tiers,
	onEdit,
	onFind,
	onSeries,
	inSeries,
}: {
	work: WorkView;
	entry: EntryView;
	tiers: Tier[];
	onEdit?: () => void;
	onFind: () => void;
	/** Opens the series dialog; `inSeries` says whether the work is in one already. */
	onSeries: () => void;
	inSeries: boolean;
}) {
	const navigate = useNavigate();
	const refresh = useRefreshLibrary();
	const qc = useQueryClient();
	const { toast, notify, clearNotice } = useUiActions();
	const rating = useRef<HTMLDivElement>(null);
	const heart = useRef<HTMLSpanElement>(null);
	const plus = useRef<HTMLButtonElement>(null);
	const [menu, setMenu] = useState<{ which: "status" | "more" | "where"; anchor: HTMLElement } | null>(null);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [showDates, setShowDates] = useState(false);
	const where = useFindPlaces(work);
	// When the notice asked something, the next step, step back or status change answers it: it goes.
	const asked = useRef(false);
	const ask = (text: string, action: { label: string; run: () => void }) => {
		asked.current = true;
		notify(text, { action: { label: action.label, run: () => ((asked.current = false), action.run()) } });
	};
	const settle = () => {
		if (asked.current) clearNotice();
		asked.current = false;
	};
	const actions = useEntryActions({
		onConfirmRating: () => ask(`Finished ${work.title}. Keep the rating?`, { label: "Change", run: () => rating.current?.focus() }),
		// Only on reaching the last one, not on every step past it (the source's count can be behind).
		onReachedEnd: (e) => (work.kind === "show" || !work.totalUnits || (e.progress.value ?? 0) <= work.totalUnits) && ask(`That was the last ${UNIT_LABEL[unitOf(entry, work)].toLowerCase()} we know of.`, { label: "Mark Completed", run: () => set({ status: "completed" }) }),
	});
	const set = (patch: Parameters<typeof actions.update>[1]) => actions.update(entry.id, patch);
	const label = entry.rating ? (tiers.find((t) => t.rating === entry.rating)?.label ?? null) : null;
	const unit: Unit = unitOf(entry, work);
	const tracksProgress = unit !== "none" || Boolean(entry.progress.text);

	// Added as Completed, or a notice's Change Rating: focus the stars once the page has moved in.
	// Kept in a ref so StrictMode's second effect run still knows what was asked for.
	const wanted = useRef<boolean | undefined>(undefined);
	useEffect(() => {
		if (wanted.current === undefined) wanted.current = takeRatingFocus();
		if (!wanted.current) return;
		const t = setTimeout(() => {
			wanted.current = false;
			rating.current?.focus();
		}, 380);
		return () => clearTimeout(t);
	}, []);

	const toggleLove = () => {
		pop(heart.current);
		set({ loved: !entry.loved });
	};
	const bump = () => {
		if (!tracksProgress || entry.progress.text) return toast(entry.progress.text ? "Progress is a note right now. Click it to set a number." : `${kindInfo(work.kind).pluralLabel} don't track progress.`);
		bumpAnim(plus.current);
		settle();
		actions.bump(entry.id);
	};
	const back = () => {
		const patch = stepBack(entry.progress, work.kind === "show", work.seasonEpisodes);
		if (patch === undefined) return toast(entry.progress.value === null ? "Nothing to undo." : "Click the progress to set it exactly.");
		settle();
		set({ progress: patch });
	};
	const setStatus = (s: Status) => {
		if (s === entry.status) return;
		settle();
		set({ status: s });
	};

	// + is the next chapter or episode, as on a cover (= is the same key).
	useKeys((e) => {
		if (e.key !== "+" && e.key !== "=") return;
		e.preventDefault();
		bump();
	});

	// Everything you don't need every day lives in the ⋯ menu.
	const moreItems: MenuItem[] = [
		...(entry.status === "completed" ? [{ label: `Start ${kindInfo(work.kind).again}`, value: "reread" }] : []),
		...(!entry.startedOn || !entry.finishedOn ? [{ label: "Set Dates…", value: "dates" }] : []),
		...(entry.rating !== null ? [{ label: "Rating Might Change", value: "provisional", on: entry.provisional }] : []),
		{ label: "I Own a Copy", value: "owned", on: entry.owned },
		"-",
		{ label: "Where to Find…", value: "where" },
		{ label: inSeries ? "Series…" : "Add to Series…", value: "series" },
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
		else if (v === "where" && menu) setMenu({ which: "where", anchor: menu.anchor });
		else if (v === "series") onSeries();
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
	if (entry.status === "in_progress" && entry.timesCompleted > 0) meta.push(<Tag key="r">{kindInfo(work.kind).again}</Tag>);
	if (entry.timesCompleted > 1) meta.push(<Tag key="x">×{entry.timesCompleted}</Tag>);
	if (entry.owned) meta.push(<Tag key="o">Owned</Tag>);
	// "Not started" next to something finished or not begun is noise.
	const showProgress =
		tracksProgress && !(entry.progress.value === null && !entry.progress.text && (entry.status === "completed" || entry.status === "backlog"));

	return (
		<section>
			<div className="mt-6 flex max-w-[720px] flex-wrap items-center gap-x-4 gap-y-3 border-y border-line py-3.5">
				<button
					type="button"
					className={`${popButton} ${menu?.which === "status" ? "bg-fill" : ""}`}
					onClick={(e) => (menu?.which === "status" ? setMenu(null) : setMenu({ which: "status", anchor: e.currentTarget }))}
				>
					{STATUS_LABEL[entry.status]}
					<Chevron />
				</button>
				{showProgress && <ProgressStepper work={work} entry={entry} plusRef={plus} onBump={bump} onBack={back} onSet={(p) => set({ progress: p })} />}
				{entry.status === "in_progress" && <Bookmark workId={work.id} kind={work.kind} position={!entry.progress.text && unit === (work.kind === "book" ? "chapter" : "episode") ? entry.progress.value : null} season={entry.progress.season} />}
				<RatingPicker
					ref={rating}
					value={entry.rating}
					provisional={entry.provisional}
					label={label}
					tiers={tiers}
					// Room for the stars and a short label; it takes the row's free space, so a long label
					// (or the one previewed under the pointer) never decides where the row wraps.
					className="min-w-0 grow basis-[150px]"
					onChange={(r) => {
						settle();
						set({ rating: r });
					}}
				/>
				<span className="ml-auto flex items-center gap-1">
					<button
						type="button"
						title="Love"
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
						className={`grid h-7 w-[30px] place-items-center rounded-[7px] text-text-2 hover:bg-fill hover:text-text ${menu && menu.which !== "status" ? "bg-fill-2" : ""}`}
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
			{meta.length > 0 && (
				<div className="mt-2.5 flex max-w-[720px] flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-text-3">
					{meta.map((m, i) => (
						<span key={i} className="flex items-center gap-1.5">
							{i > 0 && <span aria-hidden>·</span>}
							{m}
						</span>
					))}
				</div>
			)}

			{/* Asked at five stars; once there's an answer it stays, whatever the rating becomes. */}
			{(entry.rating === 10 || entry.why) && <JournalField id="why" label="What did it change?" why value={entry.why} onSave={(v) => set({ why: v })} />}
			{/* One line about the whole thing. The Notes section further down keeps as many notes as you like. */}
			<JournalField id="note" label="Your take…" value={entry.note} onSave={(v) => set({ note: v })} />

			{menu?.which === "status" && (
				<Menu
					anchor={menu.anchor}
					items={STATUS_ORDER.map((s) => ({ label: STATUS_LABEL[s], value: s, on: s === entry.status }))}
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
					onClose={() => setMenu((m) => (m?.which === "more" ? null : m))}
				/>
			)}
			{menu?.which === "where" && <Menu anchor={menu.anchor} align="right" items={where.items} onPick={where.pick} onClose={() => setMenu(null)} />}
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
						// The Library's lists first, so it lands already without the work (no reflow as it
						// arrives); the rest once this page has gone, or its last picture, the one the page
						// change fades out, would show the work as "not in your library".
						await qc.refetchQueries({ queryKey: ["library"] });
						toast(`Removed ${work.title}.`);
						await navigate({ to: "/library" });
						refresh();
					}}
				/>
			)}
		</section>
	);
}

const popButton =
	"flex h-6 items-center gap-1.5 rounded-md bg-fill-2 pl-2.5 pr-2 text-[12.5px] shadow-[inset_0_0_0_0.5px_var(--color-line),0_1px_1px_rgba(0,0,0,0.15)] hover:bg-fill";

const unitOf = (entry: EntryView, work: WorkView): Unit => entry.progress.unit ?? work.unit;

/**
 * Where to Find, from the ⋯ menu: the places that might have this work (Settings → Where to Find),
 * each opening its own search for the title in the browser (as components/WhereToFind.tsx).
 */
function useFindPlaces(work: WorkView) {
	const places = useQuery(findPlacesQuery);
	const navigate = useNavigate();
	const { toast } = useUiActions();
	const offered = placesFor(places.data?.places ?? [], work.kind);
	const items: MenuItem[] = [...offered.map((p) => ({ label: p.name, value: p.name })), ...(offered.length ? (["-"] as const) : []), { label: "Edit Places…", value: EDIT_PLACES }];
	const pick = async (value: string) => {
		if (value === EDIT_PLACES) {
			findJump.pending = true;
			return void navigate({ to: "/settings" });
		}
		try {
			const r = await api.openFindPlace({ place: value, title: work.title, creator: work.creators[0]?.name ?? null, year: work.year ?? null });
			if (!r.ok) toast(r.error, "error");
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), "error");
		}
	};
	return { items, pick: (v: string) => void pick(v) };
}

const EDIT_PLACES = "\u0000edit";
