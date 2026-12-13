import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type Ref } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import type { EntryCard, Kind, Status, Tier } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { relDay, STATUS_LABEL, STATUS_ORDER, shortDate } from "../lib/format";
import { dialogOpen } from "../lib/keys";
import { isSquare, kindLabel } from "../lib/kinds";
import { pop } from "../lib/motion";
import { useEntryActions } from "../lib/mutations";
import { Cover, HitCover } from "./Cover";
import { Menu } from "./Dialog";
import { WorkIntent } from "./Intent";
import { RatingPicker } from "./RatingPicker";
import { StarText } from "./Stars";

// Quick Look (Space): a frosted preview of the selected work that opens only when asked. The grid
// that owns the selection drives it (lib/selection.ts): arrows keep moving the selection and the
// panel follows, ↩ opens, Space or Esc closes. The Shell renders the host once.
//
// For a work in your library it has one row of controls, the work page's own: status, the stars
// and ♥. They save through the same entry update as the work page (history included) and the card
// behind updates while the panel stays open. Nothing else is editable here.

/** Your entry, as Quick Look edits it. */
export interface QuickLookEntry {
	id: string;
	status: Status;
	rating: number | null;
	provisional: boolean;
	loved: boolean;
	/** Five stars and no "What did it change?" yet. */
	needsWhy: boolean;
}

export interface QuickLookItem {
	key: string;
	title: string;
	kind: Kind;
	year: number | null;
	creator: string | null;
	/** A local (appdata://) image, or a remote URL the core caches first. */
	thumb?: string | null;
	remoteUrl?: string | null;
	coverColor?: string | null;
	/** In your library: Quick Look fetches genres and the synopsis from the work. */
	workId?: string | null;
	/** Your entry, when the card has one; otherwise Quick Look finds it from the work, if there is one. */
	entry?: QuickLookEntry | null;
	loved?: boolean;
	provisional?: boolean;
	facts: { label: string; value: string }[];
	/** The grid cover's view-transition name, so the cover morphs into the panel. */
	vt?: string;
}

interface QuickLookState {
	item: QuickLookItem;
	onOpen: () => void;
	onClose: () => void;
	/** The page it was opened on: it's gone the moment the page changes (so its cover can morph into the work page). */
	path?: string;
}

// A tiny external store, so opening Quick Look re-renders only the panel.
let state: QuickLookState | null = null;
const listeners = new Set<() => void>();
export const quickLook = {
	get: () => state,
	set(next: QuickLookState | null) {
		state = next;
		listeners.forEach((l) => l());
	},
	subscribe(l: () => void) {
		listeners.add(l);
		return () => listeners.delete(l);
	},
};

/** Quick Look facts for a library card. Status and rating are the edit row, not facts. */
export function cardQuickLook(card: EntryCard): QuickLookItem {
	const facts = [...(card.progressLabel ? [{ label: "Progress", value: card.progressLabel }] : []), { label: "Updated", value: relDay(card.updatedAt) }];
	return {
		key: card.workId,
		title: card.title,
		kind: card.kind,
		year: card.year,
		creator: card.creator,
		thumb: card.thumb,
		coverColor: card.coverColor,
		workId: card.workId,
		entry: { id: card.entryId, status: card.status, rating: card.rating, provisional: card.provisional, loved: card.loved, needsWhy: card.needsWhy },
		loved: card.loved,
		provisional: card.provisional,
		facts,
	};
}

/**
 * Best-effort Quick Look for any grid item: library cards, or anything shaped like a source hit
 * ({ title, kind, year, thumbUrl/coverUrl, creators, inLibrary }). Returns null if it can't tell.
 */
export function autoQuickLook(item: { key: string } & Record<string, unknown>): QuickLookItem | null {
	if (typeof item.entryId === "string" && typeof item.workId === "string") return { ...cardQuickLook(item as unknown as EntryCard), key: item.key };
	const hit = (item.hit && typeof item.hit === "object" ? item.hit : item) as Record<string, unknown>;
	if (typeof hit.title !== "string" || typeof hit.kind !== "string") return null;
	const creators = Array.isArray(hit.creators) ? (hit.creators as { name: string }[]) : [];
	const inLib = hit.inLibrary as { workId: string } | null | undefined;
	const facts = [{ label: "Library", value: inLib ? "In your library" : "Not in your library" }];
	if (typeof hit.subtitle === "string" && hit.subtitle) facts.push({ label: "Details", value: hit.subtitle });
	return {
		key: item.key,
		title: hit.title,
		kind: hit.kind as Kind,
		year: typeof hit.year === "number" ? hit.year : null,
		creator: creators[0]?.name ?? null,
		remoteUrl: (hit.thumbUrl as string | null) ?? (hit.coverUrl as string | null) ?? null,
		workId: inLib?.workId ?? null,
		facts,
	};
}

export function QuickLookHost() {
	const s = useSyncExternalStore(quickLook.subscribe, quickLook.get, quickLook.get);
	// The page as last drawn: the router moves it inside its page-change transition, after the first
	// picture is taken, so that picture still has the panel and its cover can morph into the page's.
	const path = useRouterState({ select: (r) => (r.resolvedLocation ?? r.location).pathname });
	const panel = useRef<HTMLDivElement>(null);
	const open = Boolean(s) && (!s?.path || s.path === path);

	// Tab stays inside the panel while it's open (status, stars, ♥), and focus goes back where it was.
	useEffect(() => {
		if (!open) return;
		const before = document.activeElement as HTMLElement | null;
		const onKey = (e: globalThis.KeyboardEvent) => {
			if (e.key !== "Tab" || dialogOpen()) return;
			const stops = [...(panel.current?.querySelectorAll<HTMLElement>('button:not([tabindex="-1"]), textarea, [tabindex="0"]') ?? [])];
			if (!stops.length) return;
			const at = stops.indexOf(document.activeElement as HTMLElement);
			const next = at < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
			e.preventDefault();
			stops[next]!.focus();
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("keydown", onKey);
			const lost = !document.activeElement || document.activeElement === document.body || panel.current?.contains(document.activeElement);
			if (lost && before?.isConnected && before !== document.body) before.focus({ preventScroll: true });
		};
	}, [open]);

	if (!s || !open) return null;
	return (
		<div className="ql" data-quicklook onMouseDown={(e) => e.target === e.currentTarget && s.onClose()}>
			<Panel ref={panel} item={s.item} onOpen={s.onOpen} />
		</div>
	);
}

function Panel({ item, onOpen, ref }: { item: QuickLookItem; onOpen: () => void; ref: Ref<HTMLDivElement> }) {
	const work = useQuery({
		queryKey: ["work", item.workId],
		queryFn: () => api.getWork({ workId: item.workId! }),
		enabled: Boolean(item.workId),
	});
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const w = work.data?.work;
	const e = work.data?.entry;
	// The card's entry is current from the start; the work's, once fetched here, is current too.
	const fetched = work.isFetchedAfterMount && e ? { id: e.id, status: e.status, rating: e.rating, provisional: e.provisional, loved: e.loved, needsWhy: e.rating === 10 && !e.why } : null;
	const entry = fetched ?? item.entry ?? null;
	// With the edit row there, status, rating and "in your library" aren't facts any more; progress
	// and "updated" come from the fetched entry when there is one (its card may have left the page).
	const facts = item.facts
		.filter((f) => !entry || !["Status", "Rating", "Library"].includes(f.label))
		.map((f) => (fetched && f.label === "Updated" ? { ...f, value: relDay(e!.updatedAt) } : fetched && f.label === "Progress" ? { ...f, value: e!.progressLabel ?? f.value } : f));
	if (w?.genres.length) facts.push({ label: "Genres", value: w.genres.slice(0, 4).join(", ") });
	if (e?.finishedOn) facts.push({ label: "Finished", value: shortDate(e.finishedOn) });
	const loved = entry ? entry.loved : item.loved;
	const size = isSquare(item.kind) ? 260 : 220;
	// data-vt marks the name as taken while the panel shows it (lib/motion.ts never gives it to a second cover).
	const cover = { title: item.title, kind: item.kind, width: size, viewTransitionName: item.vt, vt: item.vt, className: "flat" };
	// A focused button keeps Space and ↩ for itself; the grid's keys (lib/selection.ts) would close or open.
	const ownKeys = (ev: KeyboardEvent<HTMLDivElement>) => {
		if ((ev.key === " " || ev.key === "Enter") && (ev.target as HTMLElement).tagName === "BUTTON") ev.stopPropagation();
	};
	return (
		<div
			ref={ref}
			className="qlp"
			style={{ ["--c" as string]: item.coverColor ?? undefined }}
			onDoubleClick={(e) => {
				if (!(e.target as Element).closest("button,textarea,input")) onOpen();
			}}
			onKeyDown={ownKeys}
		>
			<div>
				{item.thumb || !item.remoteUrl ? (
					<Cover {...cover} src={item.thumb ?? null} dashed={entry ? entry.provisional && entry.rating !== null : item.provisional} creator={item.creator} />
				) : (
					<HitCover {...cover} url={item.remoteUrl} />
				)}
			</div>
			<div className="min-w-0">
				<div className="eyebrow">{item.year ? `${kindLabel(item.kind)} · ${item.year}` : kindLabel(item.kind)}</div>
				<h2 className="ql-title">
					{item.title}
					{loved && !entry && <span className="love ml-2 text-[18px]">♥</span>}
				</h2>
				{item.creator && <div className="ql-by">{item.creator}</div>}
				{item.workId && entry?.status === "backlog" && <WorkIntent key={item.workId} workId={item.workId} compact />}
				{entry && <EditRow entry={entry} title={item.title} tiers={meta.data?.tiers ?? []} onOpen={onOpen} />}
				<div className="meta3">{entry?.status !== "backlog" && facts.map((f) => <Fact key={f.label} {...f} />)}</div>
				{entry?.status !== "backlog" && w?.synopsis && <p className="ql-syn">{w.synopsis}</p>}
			</div>
		</div>
	);
}

/**
 * Status, stars and ♥ in one row, as on the work page (work/EntryRow.tsx) and through the same
 * update. Finishing something with a provisional rating asks, in a notice, whether to keep it
 * (Change puts the focus on these stars); five stars with nothing said yet points to the work page,
 * where "What did it change?" lives.
 */
function EditRow({ entry, title, tiers, onOpen }: { entry: QuickLookEntry; title: string; tiers: Tier[]; onOpen: () => void }) {
	const { notify } = useUiActions();
	const rating = useRef<HTMLDivElement>(null);
	const heart = useRef<HTMLSpanElement>(null);
	const [menu, setMenu] = useState<HTMLElement | null>(null);
	const actions = useEntryActions({
		onConfirmRating: () =>
			notify(`Finished ${title}. Keep the rating?`, { action: { label: "Change", run: () => rating.current?.focus() } }),
	});
	const set = (patch: Parameters<typeof actions.update>[1]) => actions.update(entry.id, patch);
	const label = entry.rating ? (tiers.find((t) => t.rating === entry.rating)?.label ?? null) : null;
	return (
		<>
			<div className="ql-edit">
				<button type="button" className={`ql-status${menu ? " on" : ""}`} aria-haspopup="menu" onClick={(e) => setMenu(menu ? null : e.currentTarget)}>
					{STATUS_LABEL[entry.status]}
					<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
						<path d="m2.5 4 2.5 2.5L7.5 4" />
					</svg>
				</button>
				<RatingPicker ref={rating} value={entry.rating} provisional={entry.provisional} label={label} tiers={tiers} onChange={(r) => set({ rating: r })} />
				<button
					type="button"
					className={`ql-love${entry.loved ? " on" : ""}`}
					title={entry.loved ? "Loved" : "Love"}
					aria-label="Love"
					aria-pressed={entry.loved}
					onClick={() => {
						pop(heart.current);
						set({ loved: !entry.loved });
					}}
				>
					<span ref={heart}>{entry.loved ? "♥" : "♡"}</span>
				</button>
			</div>
			{entry.needsWhy && (
				<button type="button" className="ql-why" tabIndex={-1} onClick={onOpen}>
					What did it change? <span>Say it on its page</span>
				</button>
			)}
			{/* Fixed-position menus can't live inside the panel's blur and scale, so it goes to the body. */}
			{menu &&
				createPortal(
					<Menu
						anchor={menu}
						items={STATUS_ORDER.map((s) => ({ label: STATUS_LABEL[s], value: s, on: s === entry.status }))}
						onPick={(v) => v !== entry.status && set({ status: v as Status })}
						onClose={() => setMenu(null)}
					/>,
					document.body,
				)}
		</>
	);
}

function Fact({ label, value }: { label: string; value: string }) {
	// Ratings read "~★★★★½ changed something in me": stars in the accent, the tier label in italic serif.
	const m = /^(~?[★½]+) ?(.*)$/.exec(value);
	return (
		<>
			<span>{label}</span>
			{m ? (
				<span>
					<span className="text-accent">
						<StarText text={m[1]!} />
					</span>
					{m[2] && <span className="tlabel ml-2">{m[2]}</span>}
				</span>
			) : (
				<span>{value}</span>
			)}
		</>
	);
}
