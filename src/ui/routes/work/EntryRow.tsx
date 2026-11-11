import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { EntryView, Status, Tier, Unit, WorkView } from "../../../shared/rpc";
import { api } from "../../rpc";
import { takeWorkFocus, useUiActions } from "../../state";
import { ConfirmDialog, Menu, type MenuItem } from "../../components/Dialog";
import { RatingPicker } from "../../components/RatingPicker";
import { Stars } from "../../components/Stars";
import { useKeys } from "../../lib/keys";
import { useEntryActions, useRefreshLibrary } from "../../lib/mutations";
import { bump as bumpAnim, pop } from "../../lib/motion";
import { formatDate, STATUS_LABEL, STATUS_ORDER, UNIT_LABEL } from "../../lib/format";
import { kindInfo } from "../../lib/kinds";
import { DateInput, JournalField } from "./Journal";
import { Chevron, localDay, Tag } from "./parts";
import { stepBack } from "./progress";
import { ProgressStepper } from "./ProgressStepper";

// The entry row (design doc, "Entry row"): status popup, progress stepper, rating and ♥ between two
// hairlines; dates and tags under it; then the journal fields. Owns the page's single-letter keys.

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

function Banner({ children }: { children: ReactNode }) {
	return <div className="mt-5 flex max-w-[720px] items-center gap-2 rounded-lg bg-accent/10 px-3.5 py-2 text-[12.5px] text-text shadow-[inset_0_0_0_0.5px_var(--color-line)]">{children}</div>;
}
