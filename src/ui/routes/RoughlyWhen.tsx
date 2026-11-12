import { memo, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDate, isFuture, localDate, makeDate, MONTH_NAMES, monthOf, parseDateInput, yearOf } from "../../shared/dates";
import type { EntryCard } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { Cover } from "../components/Cover";
import { Menu, type MenuItem } from "../components/Dialog";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { kindYear } from "../lib/format";
import { isSquare, kindLabel } from "../lib/kinds";
import { useKeys } from "../lib/keys";
import { ENTRY_QUERY_KEYS } from "../lib/mutations";
import { useOpenWork } from "../lib/selection";

// "Roughly when?": gives the finished entries that have no finish date (most of an imported list)
// a year, or a year and a month, so Stats can place them. Reached from the Stats "undated" line and
// from Import after a commit; no sidebar item. One compact row per entry; the row you're on shows
// the picker, and picking a year moves you to the next row.
//
//   Mouse: click a year. The same year sits in the same spot on every row, so "same again" is a
//          click straight below the last one. A work older than the buttons reach gets one more,
//          set apart on the left, for the year it came out. Month refines it; Skip moves on.
//   Keys:  type a year ("2019", "19", "Mar 2019", "3/2019") and press ↩. The row starts with the
//          year you picked last, so ↩ alone repeats it. ← → change the year, ↑ ↓ move between rows.
//
// The list is read once per visit, so rows you date stay where they are, showing their date, until
// you leave. Each pick saves straight away through the normal entry update (history and all), and
// everything else that shows entries refreshes when you leave.

type Sort = "release" | "title" | "kind";
const SORT_LABEL: Record<Sort, string> = { release: "Release Year", title: "Title", kind: "Kind" };

// The sort survives leaving the page and coming back.
const remembered: { sort: Sort } = { sort: "release" };

/** How many recent years get a button. The year the work came out gets one too; anything else is typed. */
const YEARS_SHOWN = 10;

/** Past the last row: nothing is active. */
const END = "end";

/** The core already sorts newest release first; title and kind are re-sorted here. */
function sorted(items: EntryCard[], sort: Sort): EntryCard[] {
	if (sort === "release") return items;
	const byTitle = (a: EntryCard, b: EntryCard) => a.title.localeCompare(b.title, "en", { sensitivity: "base" });
	if (sort === "title") return [...items].sort(byTitle);
	return [...items].sort((a, b) => kindLabel(a.kind).localeCompare(kindLabel(b.kind)) || (b.year ?? 0) - (a.year ?? 0) || byTitle(a, b));
}

export function RoughlyWhenPage() {
	const qc = useQueryClient();
	const { toast } = useUiActions();
	const openWork = useOpenWork();
	const list = useQuery({
		queryKey: ["roughlyWhen"],
		queryFn: () => api.listRoughlyWhen({}),
		staleTime: Infinity,
		gcTime: 0,
		refetchOnWindowFocus: false,
	});
	// The rows are the list as this visit first read it, so a row you date stays where it is. A later
	// refetch (covers that landed in the background) only refreshes the rows already here.
	const [rows, setRows] = useState<EntryCard[] | null>(null);
	useEffect(() => {
		const fresh = list.data?.items;
		if (!fresh) return;
		setRows((prev) => {
			if (!prev) return fresh;
			const byId = new Map(fresh.map((c) => [c.entryId, c]));
			return prev.map((c) => byId.get(c.entryId) ?? c);
		});
	}, [list.data]);
	const [sort, setSort] = useState<Sort>(remembered.sort);
	// The dates picked on this visit (null: cleared again).
	const [dated, setDated] = useState<ReadonlyMap<string, string | null>>(new Map());
	const [activeId, setActiveId] = useState<string | null>(null);
	const [last, setLast] = useState<string | null>(null);
	// The active row's field, so ↩ pressed outside it can put the cursor back there.
	const field = useRef<HTMLInputElement>(null);

	const items = useMemo(() => sorted(rows ?? [], sort), [rows, sort]);
	const index = activeId === null ? 0 : items.findIndex((c) => c.entryId === activeId);
	const today = localDate();
	const left = items.filter((c) => !dated.get(c.entryId)).length;

	// Everything that shows entries refreshes once, when you leave, rather than after every pick.
	const changed = useRef(false);
	useEffect(
		() => () => {
			if (changed.current) for (const key of ENTRY_QUERY_KEYS) qc.invalidateQueries({ queryKey: [key] });
		},
		[qc],
	);

	const goTo = (i: number) => setActiveId(items[Math.max(0, Math.min(items.length - 1, i))]?.entryId ?? null);
	const after = (item: EntryCard) => items[items.indexOf(item) + 1]?.entryId ?? END;

	const save = async (item: EntryCard, value: string | null) => {
		const before = dated.get(item.entryId) ?? null;
		setDated((m) => new Map(m).set(item.entryId, value));
		if (value) setLast(value);
		setActiveId(after(item));
		changed.current = true;
		const r = await api.setRoughDate({ entryId: item.entryId, finishedOn: value }).catch((e: unknown) => ({ ok: false as const, error: String(e) }));
		if (!r.ok) {
			setDated((m) => new Map(m).set(item.entryId, before));
			toast(`${item.title}: ${r.error}`, "error");
		}
	};

	// With the cursor outside the field (after Esc or a click elsewhere): ↑ ↓ still move, and ↩ goes
	// back to the field.
	useKeys((e) => {
		if (!items.length) return;
		if (e.key === "ArrowDown") goTo(index < 0 ? items.length - 1 : index + 1);
		else if (e.key === "ArrowUp") goTo(index < 0 ? items.length - 1 : index - 1);
		else if (e.key === "Enter" && field.current) {
			field.current.focus();
			field.current.select();
		} else return;
		e.preventDefault();
	});

	const sortOptions: PopOption<Sort>[] = (Object.keys(SORT_LABEL) as Sort[]).map((s) => ({ value: s, label: SORT_LABEL[s], on: s === sort }));

	return (
		<>
			<PageChrome
				title="Roughly When?"
				subtitle={items.length ? (left ? `${left} left` : "All dated") : undefined}
				scope={
					items.length > 1 ? (
						<div className="scope-right">
							<PopButton
								label="Sort:"
								value={SORT_LABEL[sort]}
								options={sortOptions}
								onPick={(s) => {
									remembered.sort = s;
									setSort(s);
								}}
							/>
						</div>
					) : undefined
				}
			/>
			<div className="page">
				{list.error && <p className="text-danger">{String(list.error)}</p>}
				{rows && items.length === 0 && (
					<div className="empty">
						<b>Every finish has a date</b>
						Nothing to do here.
						<div className="actions">
							<Link to="/stats" className="btn">
								Open Stats
							</Link>
						</div>
					</div>
				)}
				{items.length > 0 && (
					<div className="max-w-[980px]">
						<p className="serif m-0 max-w-[640px] text-[17px] leading-[1.5] text-text-2">
							When did you finish these? A year is enough, and a month if you remember it.
						</p>
						<p className="quiet mb-5 mt-1.5">Click a year (the one set apart is when it came out), or type one (2019, Mar 2019) and press ↩ · ← → change the year · ↑ ↓ move</p>
						<div>
							{items.map((item, i) => (
								<Row
									key={item.entryId}
									item={item}
									value={dated.get(item.entryId) ?? null}
									active={i === index}
									onActivate={setActiveId}
									onOpen={openWork}
								>
									{i === index && (
										<Picker
											key={item.entryId}
											item={item}
											value={dated.get(item.entryId) ?? null}
											suggestion={suggest(item, last)}
											today={today}
											field={field}
											onSave={(v) => void save(item, v)}
											onMove={(d) => goTo(i + d)}
										/>
									)}
								</Row>
							))}
						</div>
						{(index < 0 || left === 0) && (
							<p className="quiet mt-4">
								{index < 0 ? "That's the last one. " : ""}
								{left === 0 ? "Every one has a date now, so Stats can place them." : ""}
							</p>
						)}
					</div>
				)}
			</div>
		</>
	);
}

/** "Same as previous": the year you picked last, when this work could have been finished then. */
function suggest(item: EntryCard, last: string | null): string {
	if (!last) return "";
	const year = yearOf(last);
	return item.year !== null && year < item.year ? "" : String(year);
}

/** One entry: small cover, title, kind and release year; then its picker (the active row) or the date it got. */
const Row = memo(function Row({
	item,
	value,
	active,
	onActivate,
	onOpen,
	children,
}: {
	item: EntryCard;
	value: string | null;
	active: boolean;
	onActivate: (entryId: string) => void;
	onOpen: (workId: string) => void;
	children?: ReactNode;
}) {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (active) ref.current?.scrollIntoView({ block: "nearest" });
	}, [active]);
	return (
		<div
			ref={ref}
			className={`-mx-2 grid min-h-[40px] scroll-my-12 grid-cols-[26px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-[7px] px-2 py-1 transition-colors duration-150 ${active ? "bg-fill" : "hover:bg-fill"}`}
			onMouseDown={(e) => {
				// A click on the row itself (not a button or the field) keeps the cursor in a field, so
				// the browser's default focus change doesn't steal it from the row that just opened.
				if ((e.target as HTMLElement).closest("button, input")) return;
				e.preventDefault();
				if (!active) onActivate(item.entryId);
			}}
		>
			<span className="flex justify-center" onDoubleClick={() => onOpen(item.workId)}>
				<Cover title={item.title} kind={item.kind} src={item.thumb} width={isSquare(item.kind) ? 26 : 20} creator={item.creator} className="flat" />
			</span>
			<span className="flex min-w-0 items-baseline gap-2" onDoubleClick={() => onOpen(item.workId)} title={item.title}>
				<b className="min-w-0 truncate font-medium">{item.title}</b>
				<span className="flex-none text-[11.5px] text-text-3">{kindYear(item.kind, item.year)}</span>
			</span>
			{active ? children : <span className="pr-1 text-[12.5px] text-text">{formatDate(value)}</span>}
		</div>
	);
});

/** The active row's controls: the recent years as buttons, a field for typing, Month and Skip. */
function Picker({
	item,
	value,
	suggestion,
	today,
	field,
	onSave,
	onMove,
}: {
	item: EntryCard;
	value: string | null;
	suggestion: string;
	today: string;
	field: RefObject<HTMLInputElement | null>;
	onSave: (value: string | null) => void;
	onMove: (delta: number) => void;
}) {
	const thisYear = yearOf(today);
	const released = item.year;
	const [draft, setDraft] = useState(value ? formatDate(value) : suggestion);
	const [error, setError] = useState<string | null>(null);
	const [monthMenu, setMonthMenu] = useState<HTMLElement | null>(null);
	const { toast } = useUiActions();

	// The cursor lands in the field when the row becomes active, with the suggestion selected so typing replaces it.
	useEffect(() => {
		field.current?.focus({ preventScroll: true });
		field.current?.select();
	}, [field]);

	const refuse = (message: string) => {
		setError(message);
		toast(message, "error");
	};

	const parsed = draft.trim() ? parseDateInput(draft, today) : null;
	const draftYear = parsed?.ok ? yearOf(parsed.value) : null;
	const years = Array.from({ length: YEARS_SHOWN }, (_, i) => thisYear - YEARS_SHOWN + 1 + i);

	const commit = (text: string) => {
		const t = text.trim();
		// An empty field clears a date you gave it on this visit; otherwise it just moves on.
		if (!t) return value ? onSave(null) : onMove(1);
		const r = parseDateInput(t, today);
		if (!r.ok) return refuse(r.error);
		if (released !== null && yearOf(r.value) < released) return refuse(`${item.title} came out in ${released}.`);
		onSave(r.value);
	};

	// ← → step the year, but only while the field holds a plain year: in "Mar 2019" they move the caret.
	const step = (delta: number) => {
		const y = draftYear === null ? thisYear : Math.min(thisYear, Math.max(released ?? 0, draftYear + delta));
		setDraft(String(y));
		setError(null);
	};

	const months: MenuItem[] =
		draftYear === null
			? []
			: MONTH_NAMES.flatMap((name, i) => {
					const v = makeDate(draftYear, i + 1)!;
					return isFuture(v, today) ? [] : [{ label: `${name} ${draftYear}`, value: v, on: parsed?.ok === true && monthOf(parsed.value) === i + 1 }];
				});

	// The year it came out, when that's earlier than the buttons reach: often the year you saw it,
	// so it gets a button of its own rather than having to be typed.
	const releaseApart = released !== null && released < years[0]! ? released : null;

	return (
		<span className="flex items-center gap-2">
			{releaseApart !== null && (
				<span className="seg" role="group" aria-label="The year it came out">
					<button type="button" className={releaseApart === draftYear ? "on" : "hover:text-text"} title={`${item.title} came out in ${releaseApart}`} onClick={() => commit(String(releaseApart))}>
						{releaseApart}
					</button>
				</span>
			)}
			<span className="seg" role="group" aria-label="Year">
				{years.map((y, i) => (
					<button
						key={y}
						type="button"
						// In a narrow window the four oldest years give way to the title; they can still be typed.
						className={`${y === draftYear ? "on" : "enabled:hover:text-text disabled:opacity-30"}${i < 4 ? " max-[1060px]:hidden" : ""}`}
						disabled={released !== null && y < released}
						onClick={() => commit(String(y))}
					>
						{y}
					</button>
				))}
			</span>
			<input
				ref={field}
				value={draft}
				placeholder="Year"
				aria-label={`When you finished ${item.title}`}
				title={error ?? "2019, Mar 2019 or 3/2019. ↩ saves; empty skips."}
				onChange={(e) => {
					setDraft(e.target.value);
					setError(null);
				}}
				onKeyDown={(e) => {
					const plain = /^\d{0,4}$/.test(draft.trim());
					if (e.key === "Enter") commit(draft);
					else if (e.key === "ArrowDown") onMove(1);
					else if (e.key === "ArrowUp") onMove(-1);
					else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && plain && !e.shiftKey) step(e.key === "ArrowLeft" ? -1 : 1);
					else if (e.key === "Escape") e.currentTarget.blur();
					else return;
					e.preventDefault();
					e.stopPropagation();
				}}
				className={`field w-[92px] !py-[3px] text-[12.5px] tabular-nums ${error ? "text-danger" : ""}`}
			/>
			<button
				type="button"
				className="pop disabled:bg-transparent disabled:opacity-40"
				aria-expanded={Boolean(monthMenu)}
				disabled={!months.length}
				title={draftYear === null ? "Pick a year first" : `A month in ${draftYear}`}
				onClick={(e) => setMonthMenu(monthMenu ? null : e.currentTarget)}
			>
				Month
				<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<path d="m2 3.5 3 3 3-3" />
				</svg>
			</button>
			<button type="button" className="btn-ghost !px-1.5 !py-0.5 !text-[12.5px]" onClick={() => onMove(1)}>
				Skip
			</button>
			{monthMenu && <Menu anchor={monthMenu} align="right" items={months} onPick={(v) => commit(v)} onClose={() => setMonthMenu(null)} />}
		</span>
	);
}

/**
 * After an import is committed: how many finished entries have no finish date, with a way to give
 * them one. Shows nothing when there are none. Keyed under "library", so it follows entry changes.
 */
export function RoughDatesHint() {
	const count = useQuery({ queryKey: ["library", "roughlyWhen"], queryFn: () => api.listRoughlyWhen({}), select: (d) => d.items.length });
	if (!count.data) return null;
	return (
		<p className="mt-2 text-[12.5px] text-text-2">
			{count.data === 1 ? "1 finished entry has no finish date. " : `${count.data} finished entries have no finish date. `}
			<Link to="/roughly-when" className="text-accent hover:underline">
				Roughly when?
			</Link>
		</p>
	);
}
