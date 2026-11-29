import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { EntryCard, TierGroup, TierSection } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { CoverCard } from "../components/CoverCard";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { useEntryKeys } from "../lib/cardKeys";
import { dialogOpen, isTyping } from "../lib/keys";
import { isSquare } from "../lib/kinds";
import { contentEl, EASE, reducedMotion, useReflow, viewTransition } from "../lib/motion";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
import { bandRows, fitCoverHeight, type FitSpec, type Placed } from "../lib/tierFit";
import { Stars } from "../components/Stars";

type Item = EntryCard & { key: string };
type TiersData = { tiers: TierSection[]; unrated: TierGroup[] };

interface Section {
	id: string;
	rating: number | null;
	label: string;
	groups: { id: string; name: string; cards: Item[] }[];
	count: number;
}

/** Your order inside a tier row: put an entry just before another one (null: at the end). */
interface Move {
	entryId: string;
	beforeId: string | null;
}

/**
 * "glance": every tier is a band of small covers, sized so the whole list fits the window, and one
 * tier at a time opens to full size in place. "full": every tier at full size, one after another.
 */
type View = "glance" | "full";

/** The glance view's measurements (px). The page draws with these and the fit sums them, so they can't drift apart. */
const GLANCE = {
	/** The column a band's stars and label sit in. */
	label: 168,
	/** Between that column and the covers. */
	colGap: 14,
	/** Above and below a band's covers. */
	pad: 7,
};
/** A band's label is its stars and up to two lines of the tier's words: 58 px with its padding (.tband-h in theme.css). */
const LABEL_HEIGHT = 58;
const FIT: FitSpec = { gap: 5, groupGap: 14, rowGap: 5, bandChrome: 2 * GLANCE.pad + 1, bandMin: LABEL_HEIGHT - 2 * GLANCE.pad, min: 36, max: 150 };
/** Half the widest caption under a small cover. Nearer an edge of the covers' column than this, the caption lines up with its cover instead. */
const CAPTION_HALF = 110;

const remembered = { lovedOnly: false, group: null as string | null, view: "glance" as View, open: null as string | null, room: { w: 0, h: 0 } };

/**
 * Every rated work by tier, then completed-but-unrated: the RATINGS half of your COMPENDIUM. At a
 * glance by default; a tier opens to one row per medium group, where its covers can be reordered.
 */
export function TiersPage() {
	const openWork = useOpenWork();
	const entryKeys = useEntryKeys();
	const qc = useQueryClient();
	const { toast } = useUiActions();
	const [lovedOnly, setLovedOnly] = useState(remembered.lovedOnly);
	const [group, setGroup] = useState(remembered.group);
	const [view, setView] = useState(remembered.view);
	const [openId, setOpenId] = useState(remembered.open);
	useEffect(() => {
		Object.assign(remembered, { lovedOnly, group, view, open: openId });
	}, [lovedOnly, group, view, openId]);

	const data = useQuery({ queryKey: ["tiers", lovedOnly], queryFn: () => api.tiers({ lovedOnly }), placeholderData: (p) => p });
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });

	// A move shows at once. It stays applied on top of the data (where, once the server has it, it
	// changes nothing) until every move has been saved and the tiers fetched again.
	const [moves, setMoves] = useState<Move[]>([]);
	const saving = useRef(0);
	const tiersData = useMemo(() => (data.data ? applyMoves(data.data, moves) : undefined), [data.data, moves]);

	const sections = useMemo<Section[]>(() => {
		if (!tiersData) return [];
		const rows = (groups: TierGroup[]) =>
			groups
				.filter((g) => !group || g.id === group)
				.map((g) => ({ id: g.id, name: g.name, cards: g.cards.map((c) => ({ ...c, key: c.workId })) }))
				.filter((g) => g.cards.length);
		const out: Section[] = tiersData.tiers.map((t) => ({ id: String(t.rating), rating: t.rating, label: t.label, groups: rows(t.groups), count: 0 }));
		out.push({ id: "unrated", rating: null, label: "Unrated", groups: rows(tiersData.unrated), count: 0 });
		for (const s of out) s.count = s.groups.reduce((n, g) => n + g.cards.length, 0);
		return out.filter((s) => s.count > 0);
	}, [tiersData, group]);

	// The whole layout slides when the ♥ filter, the media filter, a rating or the order changes.
	// A drop is the exception: the covers are already where they belong, so it applies at once.
	const signature = `${lovedOnly}|${group}|${sections.map((s) => `${s.id}:${s.groups.map((g) => g.cards.map((c) => c.key).join(",")).join("/")}`).join("|")}`;
	const dropping = useRef(false);
	const shownSections = useReflow(sections, signature, !dropping.current);
	const shown = useMemo(() => shownSections.flatMap((s) => s.groups.flatMap((g) => g.cards)), [shownSections]);

	const sel = useGridSelection(shown, { onOpen: (c) => void openWork(c.workId), onKey: entryKeys.onKey });
	const rated = sections.filter((s) => s.rating !== null).reduce((n, s) => n + s.count, 0);

	// A drop: rendered right now, so the drag code can tidy up in the same frame.
	const move = useCallback(
		(m: Move) => {
			dropping.current = true;
			flushSync(() => setMoves((ms) => [...ms, m]));
			dropping.current = false;
			saving.current++;
			void api
				.moveInTier(m)
				.then(
					(r) => {
						if (!r.ok) toast(r.error, "error");
					},
					(e) => toast(String(e), "error"),
				)
				.finally(async () => {
					if (--saving.current > 0) return;
					await qc.invalidateQueries({ queryKey: ["tiers"] });
					if (saving.current === 0) setMoves([]);
				});
		},
		[qc, toast],
	);

	// The glance view: how tall a cover can be with every band still in the window, and each band's rows at that height.
	const page = useRef<HTMLDivElement>(null);
	const bands = useRef<HTMLDivElement>(null);
	const room = useRoom(page, bands, view === "glance");
	const glance = useMemo(() => {
		if (view !== "glance" || !room.w) return null;
		const width = Math.max(60, room.w - GLANCE.label - GLANCE.colGap);
		const items = shownSections.map((s) => s.groups.flatMap((g) => g.cards.map((c, i) => ({ aspect: isSquare(c.kind) ? 1 : 2 / 3, groupStart: i === 0 }))));
		const height = fitCoverHeight(items, width, room.h, FIT);
		return { width, rows: items.map((band) => bandRows(band, width, height, FIT)) };
	}, [view, room, shownSections]);

	// Opening a tier is the zoom: its covers grow out of the band into full-size rows, and back.
	const live = useRef({ openId, sections: shownSections });
	live.current = { openId, sections: shownSections };
	const select = sel.select;
	const toggle = useCallback(
		(id: string) => {
			const opening = live.current.openId !== id;
			const first = opening ? live.current.sections.find((s) => s.id === id)?.groups[0]?.cards[0] : undefined;
			void viewTransition(() => {
				flushSync(() => {
					setOpenId(opening ? id : null);
					// The selection goes into the tier being opened: the arrows start there, and no small
					// cover in another band is left with its caption up.
					if (first) select(first.key);
				});
				if (opening) bringIntoView(id);
			}, "reflow");
		},
		[select],
	);
	const pickView = (v: View) => {
		if (v === view) return;
		void viewTransition(() => {
			flushSync(() => setView(v));
			const content = contentEl();
			if (content) content.scrollTop = 0;
		}, "reflow");
	};
	// Esc closes the open tier, once Quick Look and any drag have had their turn with the key.
	const openShown = view === "glance" && sections.some((s) => s.id === openId) ? openId : null;
	const quickLookOpen = sel.quickLookOpen;
	useEffect(() => {
		if (!openShown) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented || quickLookOpen || dialogOpen() || isTyping(e.target)) return;
			e.preventDefault();
			toggle(openShown);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [openShown, quickLookOpen, toggle]);

	const groups = meta.data?.groups ?? [];
	const mediaOptions: PopOption<string>[] = [
		{ value: "", label: "All Media", on: !group },
		"-",
		...groups.map((g) => ({ value: g.id, label: g.name, on: group === g.id })),
	];
	const viewButton = (v: View, title: string) => (
		<button type="button" title={title} aria-label={title} aria-pressed={view === v} onClick={() => pickView(v)}>
			{ICONS[v]}
		</button>
	);

	return (
		<>
			<PageChrome
				title="Tiers"
				subtitle={data.data ? `${rated} rated` : undefined}
				tools={
					<div className="seg">
						{viewButton("glance", "At a Glance")}
						{viewButton("full", "Full Size")}
					</div>
				}
				scope={
					<>
						<button type="button" className={`toggle${lovedOnly ? " on" : ""}`} aria-pressed={lovedOnly} onClick={() => setLovedOnly(!lovedOnly)}>
							<b>♥</b> Only
						</button>
						<div className="scope-right">
							<PopButton value={groups.find((g) => g.id === group)?.name ?? "All Media"} options={mediaOptions} onPick={(v) => setGroup(v || null)} />
						</div>
					</>
				}
			/>
			<div className="page" ref={page}>
				{data.data && shownSections.length === 0 && (
					<div className="empty">
						<b>Nothing here</b>
						{lovedOnly || group ? "No rated works match these filters." : "Rate something and it lands in its tier here."}
					</div>
				)}
				{view === "glance" ? (
					<div
						ref={bands}
						className="tbands"
						style={{ "--tb-label": `${GLANCE.label}px`, "--tb-gap": `${GLANCE.colGap}px`, "--tb-pad": `${GLANCE.pad}px` } as CSSProperties}
					>
						{glance &&
							shownSections.map((s, i) => (
								<Band
									key={s.id}
									section={s}
									rows={glance.rows[i] ?? []}
									width={glance.width}
									open={s.id === openId}
									onToggle={toggle}
									sel={sel}
									onMove={move}
								/>
							))}
					</div>
				) : (
					shownSections.map((s) => (
						<section key={s.id} className="tier">
							<h2 className="sh">
								{s.rating !== null ? (
									<>
										<Stars className="stars-t" rating={s.rating} />
										<em>{s.label}</em>
									</>
								) : (
									"Unrated"
								)}
								<span>{s.rating === null ? `${s.count} finished, not rated` : s.count}</span>
							</h2>
							<TierRows section={s} sel={sel} onMove={move} />
						</section>
					))
				)}
			</div>
		</>
	);
}

/**
 * The room the glance view has: how wide its bands are, and how far it is from the top of the first
 * band to the bottom of the window. Read again whenever the window or the page changes size.
 */
function useRoom(page: RefObject<HTMLDivElement | null>, bands: RefObject<HTMLDivElement | null>, on: boolean) {
	const [room, setRoom] = useState(remembered.room);
	useLayoutEffect(() => {
		const content = contentEl();
		const p = page.current;
		const b = bands.current;
		if (!on || !content || !p || !b) return;
		const read = () => {
			if (!b.clientWidth) return;
			const top = b.getBoundingClientRect().top - content.getBoundingClientRect().top + content.scrollTop;
			const below = parseFloat(getComputedStyle(p).paddingBottom) || 0;
			const next = { w: b.clientWidth, h: Math.floor(content.clientHeight - top - below) };
			remembered.room = next;
			setRoom((r) => (r.w === next.w && r.h === next.h ? r : next));
		};
		read();
		const ro = new ResizeObserver(read);
		ro.observe(content);
		ro.observe(b);
		return () => ro.disconnect();
	}, [on, page, bands]);
	return room;
}

/** After a tier opens: scroll just enough to show all of it, or to its heading when it's taller than the window. */
function bringIntoView(id: string) {
	const content = contentEl();
	const el = document.querySelector<HTMLElement>(`.tband.open[data-tier="${id}"]`);
	if (!content || !el) return;
	const c = content.getBoundingClientRect();
	const r = el.getBoundingClientRect();
	if (r.top < c.top || r.height > c.height) content.scrollTop += r.top - c.top;
	else if (r.bottom > c.bottom) content.scrollTop += r.bottom - c.bottom;
}

/** One tier in the glance view: its stars and label on the left (click to open or close it), its covers small on the right. */
function Band({
	section,
	rows,
	width,
	open,
	onToggle,
	sel,
	onMove,
}: {
	section: Section;
	/** The covers' rows, by index into the section's cards in group order (lib/tierFit.ts). */
	rows: Placed[][];
	/** How wide the covers' column is. */
	width: number;
	open: boolean;
	onToggle: (id: string) => void;
	sel: GridSelection;
	onMove: (m: Move) => void;
}) {
	const cards = useMemo(() => section.groups.flatMap((g) => g.cards), [section]);
	return (
		<section className={`tband${open ? " open" : ""}`} data-tier={section.id}>
			<button type="button" className="tband-h" aria-expanded={open} title={open ? "Close (esc)" : "Open this tier"} onClick={() => onToggle(section.id)}>
				<svg className="tband-chev" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<path d="M2.5 1 5.5 4 2.5 7" />
				</svg>
				{section.rating !== null ? (
					<>
						<span className="tband-top">
							<Stars className="stars-t" rating={section.rating} />
							<span className="tband-n">{section.count}</span>
						</span>
						<em>{section.label}</em>
					</>
				) : (
					<>
						<span className="tband-top">
							<span className="tband-un">Unrated</span>
						</span>
						<span className="tband-n">{section.count} finished, not rated</span>
					</>
				)}
			</button>
			{open ? (
				<TierRows section={section} sel={sel} onMove={onMove} />
			) : (
				<div className="tband-c">
					{rows.map((row, i) => (
						<div key={i} className="tband-r" style={{ marginTop: i ? FIT.rowGap : 0 }}>
							{row.map((p) => {
								const c = cards[p.index];
								if (!c) return null;
								return (
									<div key={c.key} className="tmini" data-edge={edge(p, width)} style={{ marginLeft: p.gapBefore }}>
										<CoverCard card={c} width={p.width} variant="wall" bind={sel.bind(c.key)} />
									</div>
								);
							})}
						</div>
					))}
				</div>
			)}
		</section>
	);
}

/** Which way a small cover's caption has to lean so it stays over the covers: off the labels, inside the page. */
function edge(p: Placed, width: number): "start" | "end" | undefined {
	const centre = p.x + p.width / 2;
	if (centre < CAPTION_HALF) return "start";
	return centre > width - CAPTION_HALF ? "end" : undefined;
}

/** A tier at full size: one row of covers per medium group, each in your own order. */
function TierRows({ section, sel, onMove }: { section: Section; sel: GridSelection; onMove: (m: Move) => void }) {
	return (
		<>
			{section.groups.map((g) => (
				<div key={g.id} className="trow">
					<div className="tl">{g.name}</div>
					<Covers
						cards={g.cards}
						bind={sel.bind}
						onPick={sel.select}
						// The rating decides the tier, so only rated rows can be reordered, and only within themselves.
						onMove={section.rating !== null && g.cards.length > 1 ? (card, beforeId) => onMove({ entryId: card.entryId, beforeId }) : undefined}
					/>
				</div>
			))}
		</>
	);
}

const ICONS: Record<View, ReactNode> = {
	// Three bands, each a label and a run of small covers; then two covers with their titles.
	glance: (
		<svg viewBox="0 0 16 16" fill="currentColor">
			{[2.25, 6.75, 11.25].map((y) => (
				<g key={y}>
					<rect x="1.5" y={y + 0.5} width="2.5" height="1.5" rx="0.75" opacity="0.55" />
					{[5.75, 9, 12.25].map((x) => (
						<rect key={x} x={x} y={y} width="2.25" height="2.5" rx="0.6" />
					))}
				</g>
			))}
		</svg>
	),
	full: (
		<svg viewBox="0 0 16 16" fill="currentColor">
			<rect x="2" y="1.5" width="5" height="8.5" rx="1" />
			<rect x="9" y="1.5" width="5" height="8.5" rx="1" />
			<rect x="2" y="12" width="5" height="1.5" rx="0.75" />
			<rect x="9" y="12" width="5" height="1.5" rx="0.75" />
		</svg>
	),
};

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

function Covers({
	cards,
	bind,
	onPick,
	onMove,
}: {
	cards: Item[];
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
		// No native drag of the cover images: it would cancel the pointer drag.
		<div ref={box} className="tcovers" onPointerDown={onPointerDown} onDragStart={(e) => e.preventDefault()}>
			{cards.map((c) => (
				<CoverCard key={c.key} card={c} width={100} variant="tier" bind={bind(c.key)} />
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
	// Each place in the row, relative to the row (so scrolling mid-drag changes nothing), measured before anything moves.
	const b0 = box.getBoundingClientRect();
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
		const b = box.getBoundingClientRect();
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
