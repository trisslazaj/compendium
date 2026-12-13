import { useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TierCard, TierChange, TierGroup, TierSection } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { CoverCard } from "../components/CoverCard";
import { PageChrome, PopButton } from "../components/Shell";
import { Stars } from "../components/Stars";
import { useEntryKeys } from "../lib/cardKeys";
import { dialogOpen, isTyping } from "../lib/keys";
import { libraryMetaQuery } from "../lib/kinds";
import { contentEl, EASE, reducedMotion, reflow } from "../lib/motion";
import { tierPeek } from "../lib/peek";
import { sharesOf } from "../lib/wave";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
import { useSaveSetting } from "./settings/parts";
import { TierDigest } from "./tiers/Digest";
import { COVER_GAP, COVER_MIN, coverWidth } from "./tiers/fit";
import { TierHeader, type TierFigures } from "./tiers/TierHeader";

type Item = TierCard & { key: string };
type TiersData = { tiers: TierSection[]; unrated: TierGroup[]; changes: TierChange[] };
type Sort = "My order" | "Title" | "Recently rated";

interface Move {
	entryId: string;
	beforeId: string | null;
}

interface Section {
	id: string;
	rating: number | null;
	label: string;
	groups: { id: string; name: string; cards: Item[] }[];
	count: number;
}

const remembered = { lovedOnly: false, group: "", open: null as string | null, sort: "My order" as Sort };
const byTitle = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function TiersPage() {
	const qc = useQueryClient();
	const { toast } = useUiActions();
	const target = useRouterState({ select: (s) => new URLSearchParams(s.location.searchStr).get("rating") });
	const tier = target && /^(?:[2-9]|10)$/.test(target) ? target : null;
	const [lovedOnly, setLovedOnly] = useState(tier ? false : remembered.lovedOnly);
	const [group, setGroup] = useState(tier ? "" : remembered.group);
	const [open, setOpen] = useState(tier ?? remembered.open);
	const [sort, setSort] = useState<Sort>(remembered.sort);
	useEffect(() => { Object.assign(remembered, { lovedOnly, group, open, sort }); }, [lovedOnly, group, open, sort]);
	// The other answer to "Loved only" keeps the scale on screen until it's here, rather than blanking it.
	const data = useQuery({ queryKey: ["tiers", lovedOnly], queryFn: () => api.tiers({ lovedOnly }), placeholderData: keepPreviousData });
	const meta = useQuery(libraryMetaQuery);
	const save = useSaveSetting();
	const [moves, setMoves] = useState<Move[]>([]);
	const saving = useRef(0);
	const move = useCallback((m: Move) => {
		flushSync(() => setMoves((previous) => [...previous, m]));
		saving.current++;
		void api.moveInTier(m).then(
			(r) => { if (!r.ok) toast(r.error, "error"); },
			(e) => toast(String(e), "error"),
		).finally(async () => {
			if (--saving.current > 0) return;
			await Promise.all(["tiers", "library"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
			if (saving.current === 0) setMoves([]);
		});
	}, [qc, toast]);

	const sections = useMemo(() => {
		if (!data.data) return [];
		const { tiers, unrated } = applyMoves(data.data, moves);
		const section = (rating: number | null, label: string, rows: TierGroup[]): Section => {
			const groups = rows.filter((g) => (!group || g.id === group) && g.cards.length).map((g) => {
				const cards = g.cards.map((c) => ({ ...c, key: c.workId }));
				if (sort === "Title" || (sort === "Recently rated" && rating !== null)) {
					cards.sort((a, b) => (sort === "Recently rated" ? (b.ratedAt ?? "").localeCompare(a.ratedAt ?? "") : 0) || byTitle.compare(a.title, b.title));
				}
				return { ...g, cards };
			});
			return { id: String(rating ?? "unrated"), label, rating, groups, count: groups.reduce((n, g) => n + g.cards.length, 0) };
		};
		return [...tiers.map((t) => section(t.rating, t.label, t.groups)), section(null, "Unrated", unrated)];
	}, [data.data, group, moves, sort]);
	const counts = useMemo(() => sections.filter((s) => s.rating !== null).map((s) => s.count), [sections]);
	// Everything rated that the filters leave: what the header's wave and the columns under the scale are about.
	const rated = useMemo(() => sections.filter((s) => s.rating !== null).flatMap((s) => s.groups.flatMap((g) => g.cards)), [sections]);
	// The header's wave (lib/wave.ts) for the whole scale and for each tier.
	const figures = useMemo<TierFigures>(
		() => ({ all: sharesOf(rated), by: Object.fromEntries(sections.map((s) => [s.id, sharesOf(s.groups.flatMap((g) => g.cards))])) }),
		[sections, rated],
	);
	const changes = useMemo(() => (data.data?.changes ?? []).filter((c) => !group || c.card.groupId === group), [data.data, group]);
	useEffect(() => () => tierPeek.set(null), []);
	// The scale is set in two columns, read down the first and then the second. Each column is its
	// own stack, so an open tier's contents stay inside its column and only that column moves down.
	useEffect(() => {
		if (!tier || !sections.length) return;
		const frame = requestAnimationFrame(() => document.getElementById("tier-heading-" + tier)?.scrollIntoView({block: "start"}));
		return () => cancelAnimationFrame(frame);
	}, [tier, sections.length]);
	const half = Math.ceil(sections.length / 2);
	const columns = [sections.slice(0, half), sections.slice(half)].filter((col) => col.length > 0);
	const groups = meta.data?.groups ?? [];
	const toggle = (id: string) => {
		reflow(() => {
			const next = open === id ? null : id;
			setOpen(next);
			requestAnimationFrame(() => {
				const heading = document.getElementById(`tier-heading-${id}`);
				heading?.scrollIntoView({ block: "nearest" });
			});
		});
	};
	const relabel = (rating: number, label: string) => save(async () => {
		const { tiers } = await api.getLibraryMeta({});
		return api.saveTiers({ tiers: tiers.map((t) => t.rating === rating ? { ...t, label } : t) });
	});
	return (
		<>
			<PageChrome title="Tiers" />
			<article className="tier-folio" onKeyDown={(e) => {
				// A focused control owns its activation keys. The grid handles them on the reading surface.
				if ((e.target as Element).closest("button, select, input") && ["Enter", " "].includes(e.key)) e.stopPropagation();
			}}>
				<TierHeader counts={counts} figures={figures} open={open} />
				<div className="tier-index">
					<div className="tier-filters">
						<h2>Rating scale</h2>
						<div className="tier-filter-actions">
							<button className="tier-loved" type="button" aria-pressed={lovedOnly} onClick={() => setLovedOnly(!lovedOnly)}><span aria-hidden="true">♥</span> Loved only</button>
							<PopButton value={groups.find((g) => g.id === group)?.name ?? "All media"} options={[{ value: "", label: "All media", on: !group }, ...groups.map((g) => ({ value: g.id, label: g.name, on: group === g.id }))]} onPick={setGroup} />
						</div>
					</div>
					{data.isPending && <p role="status" className="tier-empty">Loading your scale…</p>}
					{data.isError && <p role="alert" className="tier-empty">Couldn’t load your scale. <button className="btn" onClick={() => void data.refetch()}>Retry</button></p>}
					<div className="tier-leaves" onPointerLeave={() => tierPeek.set(null)}>
					{columns.map((column) => <div className="tier-col" key={column[0]!.id}>
						{column.map((s) => {
							const expanded = open === s.id;
							return <section key={s.id} className="tier-leaf" data-open={expanded} data-unrated={s.rating === null}>
								<h3>
									<button type="button" className="tier-line" id={`tier-heading-${s.id}`} aria-expanded={expanded}
										aria-controls={expanded ? `tier-content-${s.id}` : undefined}
										onClick={() => toggle(s.id)} data-vt={`tier-heading-${s.id}`}
										onPointerEnter={() => tierPeek.set(s.id)} onFocus={() => tierPeek.set(s.id)} onBlur={() => tierPeek.set(null)}>
										<span className="tier-sentence">{s.label}</span>
										<span className="tier-stars" aria-label={s.rating ? `${s.rating / 2} ${s.rating === 2 ? "star" : "stars"}` : undefined}><span aria-hidden="true"><Stars rating={s.rating} /></span></span>
										<span className="tier-total">{s.count}<span className="tier-count-unit"> {s.count === 1 ? "work" : "works"}</span></span>
										<span className="tier-cross" aria-hidden="true" />
									</button>
								</h3>
								{expanded && <TierContents section={s} sort={sort} onSort={(value) => reflow(() => setSort(value))} onMove={move} onSave={relabel}
									filtered={!!group || lovedOnly} onClose={() => { document.getElementById(`tier-heading-${s.id}`)?.focus(); toggle(s.id); }} />}
							</section>;
						})}
					</div>)}
					</div>
					<TierDigest cards={rated} changes={changes} />
				</div>
			</article>
		</>
	);
}

function TierContents({ section, sort, onSort, onMove, onSave, filtered, onClose }: {
	section: Section; sort: Sort; onSort: (s: Sort) => void; onMove: (m: Move) => void;
	onSave: (rating: number, label: string) => Promise<string | null>; filtered: boolean; onClose: () => void;
}) {
	const openWork = useOpenWork();
	const entryKeys = useEntryKeys();
	const items = useMemo(() => section.groups.flatMap((g) => g.cards), [section]);
	const sel = useGridSelection(items, { onOpen: (c) => void openWork(c.workId), onKey: entryKeys.onKey });
	const selected = items.find((c) => c.key === sel.selectedKey);
	const block = useRef<HTMLDivElement>(null);
	const width = useCoverWidth(block);
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState(section.label);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const editButton = useRef<HTMLButtonElement>(null);
	const finishEdit = () => {
		setEditing(false);
		requestAnimationFrame(() => editButton.current?.focus());
	};
	useEffect(() => {
		const key = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || editing || e.defaultPrevented || sel.quickLookOpen || isTyping(e.target) || dialogOpen()) return;
			e.preventDefault();
			onClose();
		};
		window.addEventListener("keydown", key);
		return () => window.removeEventListener("keydown", key);
	}, [onClose, sel.quickLookOpen, editing]);
	const unrated = section.rating === null;
	const hasNotes = section.rating === 10 && items.some((c) => c.why);
	return <div className="tier-inside" id={`tier-content-${section.id}`} role="region" aria-labelledby={`tier-heading-${section.id}`}>
		<div className="tier-actions">
			{!unrated && !editing && <button type="button" className="tier-edit" ref={editButton} onClick={() => { setDraft(section.label); setError(null); setEditing(true); }}>Edit definition</button>}
			{editing && <form className="tier-editor" onSubmit={async (e) => {
				e.preventDefault();
				if (busy || section.rating === null) return;
				setBusy(true);
				const message = await onSave(section.rating, draft.trim());
				setBusy(false);
				setError(message);
				if (!message) finishEdit();
			}}>
				<input autoFocus className="field" aria-label="Tier definition" value={draft} required maxLength={80} disabled={busy}
					onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); finishEdit(); } }} />
				<button className="btn-primary" disabled={busy || !draft.trim()}>Save</button>
				<button className="btn" type="button" disabled={busy} onClick={finishEdit}>Cancel</button>
				{error && <span role="alert">{error}</span>}
			</form>}
			{!unrated && section.count > 1 && <label className="tier-sort">Sort by <select value={sort} onChange={(e) => onSort(e.target.value as Sort)}>
				<option>My order</option><option>Title</option><option>Recently rated</option>
			</select></label>}
		</div>
		{!section.count && <p className="tier-empty">{filtered ? "No works match these filters." : unrated ? "Every finished work has a rating." : "No works at this rating yet."}</p>}
		{/* Every medium's covers in one block, in the page's order of media, with a hairline where one medium ends and the next begins. */}
		{section.count > 0 && <div className="tier-block" ref={block} style={{ ["--gap" as string]: `${COVER_GAP}px` }}>
			{section.groups.map((g) => (
				<Covers key={g.id} name={g.name} cards={g.cards} width={width} bind={sel.bind} onPick={sel.select} onMove={!unrated && sort === "My order" && g.cards.length > 1 ? (c, beforeId) => onMove({ entryId: c.entryId, beforeId }) : undefined} />
			))}
		</div>}
		{hasNotes && selected?.why && <figure className="tier-note" key={selected.key}><blockquote>{selected.why}</blockquote><figcaption>{selected.title}</figcaption></figure>}
	</div>;
}
/** Applies moves to the tiers data the way the core does, so a move shows before the server answers. */
function applyMoves(data: TiersData, moves: Move[]): TiersData {
	if (!moves.length) return data;
	const tiers = data.tiers.map((t) => ({ ...t, groups: t.groups.map((g) => ({ ...g, cards: [...g.cards] })) }));
	for (const m of moves) {
		for (const g of tiers.flatMap((t) => t.groups)) {
			const from = g.cards.findIndex((c) => c.entryId === m.entryId);
			if (from < 0) continue;
			const [card] = g.cards.splice(from, 1);
			const at = m.beforeId === null ? g.cards.length : g.cards.findIndex((c) => c.entryId === m.beforeId);
			g.cards.splice(at < 0 ? from : at, 0, card!); // the other cover left the row meanwhile: stay put
		}
	}
	return { ...data, tiers };
}

/** The width of a cover in the block `ref` points at (tiers/fit.ts), kept right as the column changes width. */
function useCoverWidth(ref: RefObject<HTMLElement | null>): number {
	const [width, setWidth] = useState(COVER_MIN);
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const fit = () => setWidth(coverWidth(el.getBoundingClientRect().width));
		fit();
		const resized = new ResizeObserver(fit);
		resized.observe(el);
		return () => resized.disconnect();
	}, [ref]);
	return width;
}

function Covers({
	name,
	cards,
	width,
	bind,
	onPick,
	onMove,
}: {
	/** The medium these covers are, for a screen reader: the block itself only draws a line between media. */
	name: string;
	cards: Item[];
	width: number;
	bind: GridSelection["bind"];
	onPick: (key: string) => void;
	/** Set for rows that can be reordered: a cover dropped just before another (null: at the end). */
	onMove?: (card: Item, beforeId: string | null) => void;
}) {
	const box = useRef<HTMLDivElement>(null);
	const live = useRef({ cards, onMove });
	live.current = { cards, onMove };

	const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		// Plain left button only: ⌃-click is the context menu on a Mac, and modifier clicks stay clicks.
		if (!onMove || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !box.current) return;
		const el = (e.target as HTMLElement).closest<HTMLElement>("[data-sel-key]");
		if (!el || el.parentElement !== box.current) return;
		dragCover(box.current, el, e.nativeEvent, {
			start: () => onPick(el.dataset.selKey!),
			drop: (keys, from, to) => {
				const order = keys.filter((_, i) => i !== from);
				order.splice(to, 0, keys[from]!);
				const { cards, onMove } = live.current;
				const card = cards.find((c) => c.key === keys[from]);
				const before = cards.find((c) => c.key === order[to + 1]);
				if (card && onMove) onMove(card, before?.entryId ?? null);
			},
		});
	};

	return (
		// No native drag of the cover images: it would cancel the pointer drag. The element has no box
		// of its own (display: contents), so its covers sit in the tier's one block beside the next medium's.
		<div ref={box} className="tcovers" role="group" aria-label={name} title={onMove ? `Drag to rank within ${name}` : undefined} onPointerDown={onPointerDown} onDragStart={(e) => e.preventDefault()}>
			{cards.map((c) => (
				<CoverCard key={c.key} card={c} width={width} variant="tier" bind={bind(c.key)} />
			))}
		</div>
	);
}

// --- dragging a cover within its row ---------------------------------------------------------
// Pointer events, not HTML5 drag and drop, which is unreliable in WKWebView. Nothing is reordered
// in the DOM while dragging: the cover follows the pointer and the others slide aside (by transform)
// to show where it would land. On release, React reorders the row for real in the same frame, every
// transform is cleared, and each cover animates from where it was on screen to its new place (FLIP),
// so the dropped cover glides into its slot. Escape, or letting go where it started, puts it back.

/** Movement (px) before a press becomes a drag, so a click still just selects. */
const DRAG_THRESHOLD = 5;
/** The others making way: as quick as a cover's hover lift. */
const MAKE_WAY_MS = 280;
/** Settling after the drop: the reflow's own duration (view-transition groups in theme.css). */
const SETTLE_MS = 420;

function dragCover(
	box: HTMLElement,
	el: HTMLElement,
	down: PointerEvent,
	cb: { start: () => void; drop: (keys: string[], from: number, to: number) => void },
) {
	const els = [...box.children] as HTMLElement[];
	const keys = els.map((x) => x.dataset.selKey!);
	const from = els.indexOf(el);
	// A cover still settling from the last drop would be measured mid-flight: land it first.
	for (const x of els) for (const a of x.getAnimations()) a.finish();
	// Each place in the row, relative to the block the row sits in (so scrolling mid-drag changes
	// nothing), measured before anything moves. The row itself has no box to measure from.
	const frame = box.parentElement ?? box;
	const b0 = frame.getBoundingClientRect();
	const slots = els.map((x) => {
		const r = x.getBoundingClientRect();
		return { x: r.left - b0.left, y: r.top - b0.top, cx: r.left - b0.left + r.width / 2, cy: r.top - b0.top + r.height / 2 };
	});
	const grab = { x: down.clientX - b0.left, y: down.clientY - b0.top };
	let pointer = { x: down.clientX, y: down.clientY };
	let dragging = false;
	let to = from;
	const motion = !reducedMotion();

	/** Slides the other covers to where they'd sit with the dragged one moved from `from` to `to`. */
	const makeWay = () => {
		els.forEach((x, i) => {
			if (i === from) return;
			const j = from < to ? (i > from && i <= to ? i - 1 : i) : i >= to && i < from ? i + 1 : i;
			x.style.transform = j === i ? "" : `translate(${slots[j]!.x - slots[i]!.x}px, ${slots[j]!.y - slots[i]!.y}px)`;
		});
	};

	const update = () => {
		const b = frame.getBoundingClientRect();
		const dx = pointer.x - b.left - grab.x;
		const dy = pointer.y - b.top - grab.y;
		if (!dragging) {
			if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
			dragging = true;
			try {
				el.setPointerCapture(down.pointerId); // keep the drag if the pointer leaves the window
			} catch {}
			el.style.zIndex = "5";
			for (const x of els) if (x !== el) x.style.transition = motion ? `transform ${MAKE_WAY_MS}ms ${EASE}` : "";
			cb.start();
		}
		el.style.transform = `translate(${dx}px, ${dy}px)`;
		// The place whose centre is nearest the dragged cover's centre.
		const cx = slots[from]!.cx + dx;
		const cy = slots[from]!.cy + dy;
		let nearest = from;
		slots.forEach((s, i) => {
			if (Math.hypot(s.cx - cx, s.cy - cy) < Math.hypot(slots[nearest]!.cx - cx, slots[nearest]!.cy - cy)) nearest = i;
		});
		if (nearest !== to) {
			to = nearest;
			makeWay();
		}
	};

	const onMove = (e: PointerEvent) => {
		if (e.pointerId !== down.pointerId) return;
		// The button came up somewhere we didn't hear about (outside the window): put the cover back.
		if (e.buttons === 0) return end(false);
		pointer = { x: e.clientX, y: e.clientY };
		update();
	};
	const onScroll = () => {
		if (dragging) update();
	};
	const onUp = (e: PointerEvent) => {
		if (e.pointerId === down.pointerId) end(true);
	};
	const onCancel = (e: PointerEvent) => {
		if (e.pointerId === down.pointerId) end(false);
	};
	const onKey = (e: KeyboardEvent) => {
		if (e.key !== "Escape" || !dragging) return;
		e.preventDefault();
		e.stopPropagation();
		end(false);
	};

	const end = (commit: boolean) => {
		window.removeEventListener("pointermove", onMove);
		window.removeEventListener("pointerup", onUp);
		window.removeEventListener("pointercancel", onCancel);
		window.removeEventListener("keydown", onKey, true);
		contentEl()?.removeEventListener("scroll", onScroll);
		if (!dragging) return;
		try {
			el.releasePointerCapture(down.pointerId);
		} catch {}
		// FLIP: where every cover is on screen now, then the real order, then animate each from there.
		const was = els.map((x) => x.getBoundingClientRect());
		if (commit && to !== from) cb.drop(keys, from, to); // re-renders the row synchronously
		for (const x of els) {
			x.style.transition = "";
			x.style.transform = "";
		}
		// The dragged cover stays on top until it has landed.
		const settled = () => (el.style.zIndex = "");
		if (!motion) return settled();
		let landing = false;
		els.forEach((x, i) => {
			const now = x.getBoundingClientRect();
			const dx = was[i]!.left - now.left;
			const dy = was[i]!.top - now.top;
			if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
			const a = x.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: SETTLE_MS, easing: EASE });
			if (x === el) {
				landing = true;
				a.finished.then(settled, settled);
			}
		});
		if (!landing) settled();
	};

	window.addEventListener("pointermove", onMove);
	window.addEventListener("pointerup", onUp);
	window.addEventListener("pointercancel", onCancel);
	window.addEventListener("keydown", onKey, true);
	contentEl()?.addEventListener("scroll", onScroll, { passive: true });
}
