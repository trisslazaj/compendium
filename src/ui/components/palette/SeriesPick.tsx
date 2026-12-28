import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { HitRef, SeriesPickTitle } from "../../../shared/rpc";
import { STATUS_LABEL } from "../../lib/format";
import { countTitles, isSquare } from "../../lib/kinds";
import { useRefreshLibrary } from "../../lib/mutations";
import { api } from "../../rpc";
import { HitCover } from "../Cover";
import type { TitleRow } from "./rows";

// A row in the ⌘K bar is always one title. When that title is part of a series, a small pile with a
// number sits at the end of its row; clicking it (or →) opens the whole series in the same box, where
// you tick what you want and add it in one go. Nothing is listed as a bundle.

/** The title a row stands for, as a source knows it. Null for something no source has. */
export const rowRef = (row: TitleRow): HitRef | null =>
	row.type === "card" ? (row.card.ref ?? null) : { source: row.hit.source, sourceId: row.hit.sourceId, kind: row.hit.kind };

const refKey = (r: HitRef) => `${r.source}:${r.sourceId}`;
/** What's been answered since the window opened; 0 is "in no series". */
const known = new Map<string, number>();
let seq = 0;

/** How many titles are in each row's series. The rows show at once, and the numbers fill in as each source answers. */
export function useSeriesCounts(rows: TitleRow[]): (row: TitleRow) => number {
	const [, drawn] = useState(0);
	const refs = rows.map(rowRef).filter((r): r is HitRef => !!r);
	const latest = useRef(refs);
	latest.current = refs;
	/** What each request is for, so one is only dropped once none of its rows are left. */
	const asked = useRef(new Map<string, string[]>());
	const drop = (requestId: string) => {
		asked.current.delete(requestId);
		void api.cancel({ requestId }).catch(() => {});
	};
	useEffect(() => {
		const shown = new Set(latest.current.map(refKey));
		for (const [requestId, keys] of asked.current) if (!keys.some((k) => shown.has(k))) drop(requestId);
		// Typing on changes the rows: only ask once they've settled.
		const timer = setTimeout(() => {
			const pending = new Set([...asked.current.values()].flat());
			const wanted = latest.current.filter((r) => !known.has(refKey(r)) && !pending.has(refKey(r)));
			for (const source of new Set(wanted.map((r) => r.source))) {
				const hits = wanted.filter((r) => r.source === source);
				const requestId = `series-${++seq}`;
				asked.current.set(requestId, hits.map(refKey));
				api.seriesCounts({ hits, requestId }).then(
					(counts) => {
						for (const [key, n] of Object.entries(counts)) known.set(key, n);
						// One that failed stays asked, so it isn't tried again until the bar is next opened.
						if (Object.keys(counts).length) asked.current.delete(requestId);
						drawn((n) => n + 1);
					},
					() => {},
				);
			}
		}, 200);
		return () => clearTimeout(timer);
	}, [refs.map(refKey).join(" ")]);
	useEffect(() => () => [...asked.current.keys()].forEach(drop), []);
	return (row) => {
		const ref = rowRef(row);
		return (ref && known.get(refKey(ref))) || 0;
	};
}

export const PileIcon = () => (
	<svg viewBox="0 0 16 14" width="15" height="13" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
		<rect x="1" y="1" width="7.4" height="12" rx="1.2" />
		<path d="M10.4 2.2h.6a1 1 0 0 1 1 1v7.6a1 1 0 0 1-1 1h-.6M13.6 3.6h.2a.9.9 0 0 1 .9.9v5a.9.9 0 0 1-.9.9h-.2" />
	</svg>
);

/** The pile at the end of a row. Its room is kept, so a number arriving never moves the row. */
export function SeriesButton({ count, title, onOpen }: { count: number; title: string; onOpen: () => void }) {
	if (count < 2) return <span className="w-[46px]" />;
	return (
		<button
			type="button"
			tabIndex={-1}
			title="Pick from its series (→)"
			aria-label={`Pick from the ${count} in ${title}'s series`}
			className="flex h-[26px] w-[46px] items-center justify-end gap-1.5 rounded-md px-1.5 text-[12px] text-text-2 hover:bg-accent hover:text-white"
			onClick={(e) => {
				e.stopPropagation();
				onOpen();
			}}
		>
			<PileIcon />
			{count}
		</button>
	);
}

/** Adds some of a series to the Backlog. The bar has usually closed by the time it's done, so it speaks through `say`. */
export function useAddSeries(say: (text: string, opts?: { tone?: "info" | "error"; action?: { label: string; run: () => void }; ms?: number }) => void) {
	const refresh = useRefreshLibrary();
	return async (of: HitRef, name: string, sourceIds: string[]) => {
		say(`Adding ${sourceIds.length === 1 ? "it" : sourceIds.length} from ${name}…`, { ms: 60_000 });
		const r = await api.addFromSeries({ of, sourceIds }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
		refresh();
		if (!r.ok) return say(r.error, { tone: "error" });
		const undo = async () => {
			for (const entryId of r.entryIds) await api.deleteEntry({ entryId });
			refresh();
			say("Undone.");
		};
		say(`Added ${r.entryIds.length} from ${name}${r.failed ? `. ${r.failed} didn't come through, so try those again` : ""}`, { action: { label: "Undo", run: () => void undo() } });
	};
}

type Item = { type: "set"; name: string; free: string[] } | { type: "title"; t: SeriesPickTitle; n: number };

const Box = ({ on, some }: { on: boolean; some?: boolean }) => (
	<span
		aria-hidden
		className={`grid h-[17px] w-[17px] shrink-0 place-items-center rounded-[5px] text-[11px] font-bold leading-none text-white ${on || some ? "bg-accent" : "shadow-[inset_0_0_0_1.25px_var(--color-text-3)]"}`}
	>
		{on ? "✓" : some ? "–" : ""}
	</span>
);

export function SeriesPick({ of, onBack, onClose, onAdd }: { of: HitRef; onBack: () => void; onClose: () => void; onAdd: (name: string, sourceIds: string[]) => void }) {
	const q = useQuery({ queryKey: ["seriesPick", of.source, of.sourceId], queryFn: () => api.openSeries(of), staleTime: 0, retry: false });
	const series = q.data?.ok ? q.data.series : null;
	const error = q.data && !q.data.ok ? q.data.error : q.error ? "Couldn't open that series." : null;
	const titles = series?.titles ?? [];
	const free = titles.filter((t) => !t.status).map((t) => t.sourceId);
	const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set([of.sourceId]));
	const chosen = free.filter((id) => picked.has(id));

	const items: Item[] = [];
	titles.forEach((t, i) => {
		if (t.set && t.set !== titles[i - 1]?.set) items.push({ type: "set", name: t.set, free: titles.filter((x) => x.set === t.set && !x.status).map((x) => x.sourceId) });
		items.push({ type: "title", t, n: i + 1 });
	});
	const [at, setAt] = useState(-1);
	const list = useRef<HTMLDivElement>(null);
	/** Starts on the title you came from, or the first you don't have when you have that one. */
	const from = items.findIndex((x) => x.type === "title" && x.t.sourceId === of.sourceId && !x.t.status);
	const here = at >= 0 ? at : Math.max(0, from >= 0 ? from : items.findIndex((x) => x.type === "title" && !x.t.status));

	const toggle = (item: Item | undefined) => {
		if (!item) return;
		const ids = item.type === "set" ? item.free : item.t.status ? [] : [item.t.sourceId];
		const all = ids.every((id) => picked.has(id));
		const next = new Set(picked);
		for (const id of ids) all ? next.delete(id) : next.add(id);
		setPicked(next);
	};
	const add = (ids: string[]) => series && ids.length && onAdd(series.name, ids);

	const keys = (e: KeyboardEvent) => {
		if (e.metaKey || e.ctrlKey) return;
		const act = {
			Escape: onBack,
			ArrowLeft: onBack,
			ArrowDown: () => setAt(Math.min(items.length - 1, here + 1)),
			ArrowUp: () => setAt(Math.max(0, here - 1)),
			" ": () => toggle(items[here]),
			Enter: () => add(chosen),
		}[e.key];
		e.stopPropagation();
		// Tab reaches the buttons, and a button with the keyboard keeps ↩ and Space for itself.
		if (!act || (["Enter", " "].includes(e.key) && (e.target as HTMLElement).closest?.("[data-own]"))) return;
		e.preventDefault();
		act();
	};
	const live = useRef(keys);
	live.current = keys;
	useEffect(() => {
		const on = (e: KeyboardEvent) => live.current(e);
		window.addEventListener("keydown", on, true);
		return () => window.removeEventListener("keydown", on, true);
	}, []);
	useLayoutEffect(() => {
		list.current?.focus({ preventScroll: true });
	}, []);
	useEffect(() => {
		list.current?.querySelector("[data-on]")?.scrollIntoView({ block: "nearest" });
	}, [here, items.length]);

	return (
		<div className="flex max-h-[min(560px,72vh)] flex-col">
			<header className="flex items-center gap-2 border-b border-line py-2.5 pl-2.5 pr-4">
				<button type="button" data-own aria-label="Back to the search" title="Back (esc)" className="grid h-7 w-7 place-items-center rounded-md text-[20px] leading-none text-text-2 hover:bg-fill-2" onClick={onBack}>
					‹
				</button>
				<b className="truncate font-serif text-[19px] font-medium">{series?.name ?? "Series"}</b>
				{series && <span className="shrink-0 pt-0.5 text-[12px] text-text-2">{countTitles(titles.map((t) => t.kind))}</span>}
			</header>
			<div ref={list} tabIndex={-1} role="group" aria-label={series?.name} className="min-h-[60px] flex-1 overflow-y-auto p-1.5" style={{ outline: "none" }}>
				{q.isPending && <p className="animate-pulse px-2.5 py-3 text-text-2">Looking up the series…</p>}
				{error && <p className="px-2.5 py-3 text-text-2">{error}</p>}
				{items.map((item, i) => {
					const on = i === here;
					const common = { "data-on": on || undefined, onMouseMove: () => i !== here && setAt(i), onClick: () => toggle(item) };
					if (item.type === "set") {
						const got = item.free.filter((id) => picked.has(id)).length;
						const all = got > 0 && got === item.free.length;
						return (
							<div key={`set-${i}`} role="checkbox" aria-checked={all ? true : got ? "mixed" : false} aria-disabled={!item.free.length} {...common} className={`mt-1 flex min-h-8 items-center gap-3 rounded-lg px-2.5 ${on ? "bg-fill-2" : ""}`}>
								{item.free.length ? <Box on={all} some={got > 0} /> : <span className="w-[17px] shrink-0" />}
								<b className="truncate text-[12.5px] font-semibold">{item.name}</b>
							</div>
						);
					}
					const { t, n } = item;
					const width = isSquare(t.kind) ? 28 : 23;
					return (
						<div key={t.sourceId} role="checkbox" aria-checked={!!t.status || picked.has(t.sourceId)} aria-disabled={!!t.status} {...common} className={`flex min-h-[44px] items-center gap-3 rounded-lg px-2.5 py-[3px] ${on ? "bg-fill-2" : ""}`}>
							{t.status ? <span className="w-[17px] shrink-0" /> : <Box on={picked.has(t.sourceId)} />}
							<span className="w-4 shrink-0 text-right text-[11.5px] tabular-nums text-text-3">{n}</span>
							<span className={`flex w-7 shrink-0 justify-center ${t.status ? "opacity-45" : ""}`}>
								<HitCover title={t.title} kind={t.kind} url={t.thumbUrl ?? t.coverUrl} width={width} />
							</span>
							<span className={`min-w-0 flex-1 truncate ${t.status ? "text-text-3" : ""}`}>
								<b className="font-medium">{t.title}</b> {t.year && <span className="text-[12px] text-text-3">{t.year}</span>}
							</span>
							{t.status && <span className="shrink-0 text-[11.5px] text-text-3">{t.status === "backlog" ? "In backlog" : STATUS_LABEL[t.status]}</span>}
						</div>
					);
				})}
			</div>
			{series && (
				<footer className="flex items-center justify-end gap-2 border-t border-line px-3.5 py-2.5">
					{free.length === 0 && <span className="mr-auto text-text-2">You have all of these.</span>}
					{free.length > 0 && (
						<button type="button" data-own className="btn" onClick={() => add(free)}>
							{free.length === titles.length ? `Add all ${free.length}` : free.length === 1 ? "Add the other one" : `Add the other ${free.length}`}
						</button>
					)}
					{free.length > 0 && (
						<button type="button" data-own className="btn btn-primary" disabled={!chosen.length} onClick={() => add(chosen)}>
							{chosen.length ? `Add ${chosen.length}` : "Add"}
						</button>
					)}
					{free.length === 0 && (
						<button type="button" data-own className="btn" onClick={onClose}>
							Done
						</button>
					)}
				</footer>
			)}
		</div>
	);
}
