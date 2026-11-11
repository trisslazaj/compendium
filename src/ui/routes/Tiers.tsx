import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { EntryCard, TierGroup, TierSection } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { CoverCard } from "../components/CoverCard";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { useEntryKeys } from "../lib/cardKeys";
import { dialogOpen, isTyping } from "../lib/keys";
import { contentEl, EASE, reducedMotion, useReflow } from "../lib/motion";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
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

const remembered = { lovedOnly: false, group: null as string | null };

/** One section per tier, one row per medium group, then completed-but-unrated. The RATINGS half of your COMPENDIUM. */
export function TiersPage() {
	const openWork = useOpenWork();
	const entryKeys = useEntryKeys();
	const qc = useQueryClient();
	const { toast, notify } = useUiActions();
	const [lovedOnly, setLovedOnly] = useState(remembered.lovedOnly);
	const [group, setGroup] = useState(remembered.group);
	useEffect(() => {
		Object.assign(remembered, { lovedOnly, group });
	}, [lovedOnly, group]);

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

	const move = useCallback(
		(m: Move, dropped = false) => {
			const add = () => setMoves((ms) => [...ms, m]);
			if (dropped) {
				// Rendered right now, so the drag code can tidy up in the same frame.
				dropping.current = true;
				flushSync(add);
				dropping.current = false;
			} else add();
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

	// ⌥← and ⌥→ move the selected cover one place within its row. They read the latest order (with
	// moves still sliding into place), so quick repeats each move one more place.
	const live = useRef({ sections, selectedKey: sel.selectedKey });
	live.current = { sections, selectedKey: sel.selectedKey };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
			if (e.defaultPrevented || isTyping(e.target) || dialogOpen()) return;
			const { sections, selectedKey } = live.current;
			const section = sections.find((s) => s.groups.some((g) => g.cards.some((c) => c.key === selectedKey)));
			const row = section?.groups.find((g) => g.cards.some((c) => c.key === selectedKey));
			if (!section || !row) return;
			e.preventDefault();
			if (section.rating === null) return notify("Unrated covers stay in title order. Rate one to place it.");
			const i = row.cards.findIndex((c) => c.key === selectedKey);
			const left = e.key === "ArrowLeft";
			if (left ? i === 0 : i === row.cards.length - 1) return;
			// Left: just before its left neighbour. Right: just before the cover after its right neighbour.
			move({ entryId: row.cards[i]!.entryId, beforeId: left ? row.cards[i - 1]!.entryId : (row.cards[i + 2]?.entryId ?? null) });
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [move, notify]);

	const groups = meta.data?.groups ?? [];
	const mediaOptions: PopOption<string>[] = [
		{ value: "", label: "All Media", on: !group },
		"-",
		...groups.map((g) => ({ value: g.id, label: g.name, on: group === g.id })),
	];

	return (
		<>
			<PageChrome
				title="Tiers"
				subtitle={data.data ? `${rated} rated` : undefined}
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
			<div className="page">
				{data.data && shownSections.length === 0 && (
					<div className="empty">
						<b>Nothing here</b>
						{lovedOnly || group ? "No rated works match these filters." : "Rate something and it lands in its tier here."}
					</div>
				)}
				{shownSections.map((s) => (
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
						{s.groups.map((g) => (
							<div key={g.id} className="trow">
								<div className="tl">{g.name}</div>
								<Covers
									cards={g.cards}
									bind={sel.bind}
									onPick={sel.select}
									// The rating decides the tier, so only rated rows can be reordered, and only within themselves.
									onMove={s.rating !== null && g.cards.length > 1 ? (card, beforeId) => move({ entryId: card.entryId, beforeId }, true) : undefined}
								/>
							</div>
						))}
					</section>
				))}
			</div>
		</>
	);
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
