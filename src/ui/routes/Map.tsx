import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { GraphInsight, MediumGroup } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { PageChrome } from "../components/Shell";
import { quickLook } from "../components/QuickLook";
import { MapCanvas, type MapCanvasHandle } from "../components/map/MapCanvas";
import { DetailCard, WorthCard } from "../components/map/Cards";
import { Legend, ZoomControls } from "../components/map/Legend";
import { focusLayout } from "../components/map/focus";
import {
	buildModel,
	DEFAULT_TOGGLES,
	findWorks,
	litTogether,
	nearestInDirection,
	neighbourhood,
	toggleOf,
	visibility,
	type Dir,
	type EdgeToggle,
	type Filters,
} from "../components/map/model";
import { STATUS_LABEL, stars } from "../lib/format";
import { useKeys } from "../lib/keys";
import { setMorphTarget } from "../lib/motion";
import { useOpenWork } from "../lib/selection";
import "../components/map/map.css";

// The Map (docs/SPEC.md, "Map"): your library as a graph of works and what ties them (the backlog
// stays off it: the core leaves it out), laid out by the core so it looks the same every time you open it. Filters narrow it without moving
// anything; Focus pulls one work's neighbourhood into its own layout. Keys are the ones the app
// already has: arrows hop to the nearest work that way, ↩ opens, Space is Quick Look, Esc steps
// back out (Quick Look, then Focus, then the selection).

/** What stays as you left it while the app is open. */
const remembered = {
	groups: null as string[] | null,
	types: { ...DEFAULT_TOGGLES } as Record<EdgeToggle, boolean>,
	selected: null as string | null,
};

const DIRS: Record<string, Dir> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

/** Room an open card takes on the right (its 320 px and the gaps), kept free when the map fits itself. */
const CARD_INSET = 344;

/** Whether Worth a Look and the legend are open, remembered across launches. */
function useStoredFlag(key: string, fallback: boolean): [boolean, () => void] {
	const [on, setOn] = useState(() => {
		try {
			const v = localStorage.getItem(key);
			return v === null ? fallback : v === "1";
		} catch {
			return fallback;
		}
	});
	const toggle = useCallback(() => {
		setOn((cur) => {
			try {
				localStorage.setItem(key, cur ? "0" : "1");
			} catch {
				// Not stored: it still toggles for now.
			}
			return !cur;
		});
	}, [key]);
	return [on, toggle];
}

export function MapPage() {
	// Keyed under "clips" so entry and note changes refresh it (lib/mutations.ts, lib/clips.ts).
	const graph = useQuery({ queryKey: ["clips", "graph"], queryFn: () => api.getGraph({}) });
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const { setPaletteOpen } = useUiActions();
	const openWork = useOpenWork();
	const navigate = useNavigate();
	const canvas = useRef<MapCanvasHandle>(null);

	const [groups, setGroups] = useState<Set<string> | null>(() => (remembered.groups ? new Set(remembered.groups) : null));
	const [types, setTypes] = useState(remembered.types);
	const [selectedId, setSelectedId] = useState<string | null>(remembered.selected);
	const [selectedEdge, setSelectedEdge] = useState(-1);
	const [focusId, setFocusId] = useState<string | null>(null);
	const [insight, setInsight] = useState<GraphInsight | null>(null);
	const [qlOpen, setQlOpen] = useState(false);
	const [worthOpen, toggleWorth] = useStoredFlag("compendium.map.worthOpen", false);
	const [legendOpen, toggleLegend] = useStoredFlag("compendium.map.legendOpen", true);
	const stage = useRef<HTMLDivElement>(null);
	const detail = useRef<HTMLElement>(null);
	useEffect(() => {
		Object.assign(remembered, { groups: groups ? [...groups] : null, types, selected: selectedId });
	}, [groups, types, selectedId]);

	const model = useMemo(() => (graph.data ? buildModel(graph.data) : null), [graph.data]);
	const mediumGroups: MediumGroup[] = meta.data?.groups ?? [];
	const groupOf = useCallback((kind: string) => mediumGroups.find((g) => g.kinds.includes(kind))?.id ?? `kind:${kind}`, [mediumGroups]);

	const filters: Filters = useMemo(() => ({ groups, types, only: null }), [groups, types]);
	const vis = useMemo(() => (model ? visibility(model, filters, groupOf) : null), [model, filters, groupOf]);

	const selected = model && selectedId ? (model.byId.get(selectedId) ?? -1) : -1;
	const focusIndex = model && focusId ? (model.byId.get(focusId) ?? -1) : -1;
	const focus = useMemo(() => (model && vis && focusIndex >= 0 && vis.node[focusIndex] ? focusLayout(model, vis, focusIndex) : null), [model, vis, focusIndex]);
	const lit = useMemo(() => (model && vis && insight ? litTogether(model, vis, insight.nodeIds) : null), [model, vis, insight]);

	// A selection the filters hid goes away; so does a focus.
	useEffect(() => {
		if (!vis) return;
		if (selected >= 0 && !vis.node[selected]) setSelectedId(null);
		if (focusId && !focus) setFocusId(null);
		if (selectedEdge >= 0 && !vis.drawn[selectedEdge]) setSelectedEdge(-1);
	}, [vis, selected, focusId, focus, selectedEdge]);

	const select = useCallback(
		(i: number) => {
			setSelectedEdge(-1);
			setInsight(null);
			setSelectedId(i >= 0 && model ? model.nodes[i]!.id : null);
		},
		[model],
	);

	const open = useCallback(
		(i: number) => {
			if (!model || i < 0) return;
			const n = model.nodes[i]!;
			if (n.type !== "work") {
				select(i);
				return;
			}
			quickLook.set(null);
			setQlOpen(false);
			// The panel's cover morphs into the work page's.
			setMorphTarget(document.querySelector(`.map-panel [data-vt="cv-${CSS.escape(n.id)}"]`));
			void openWork(n.id);
		},
		[model, openWork, select],
	);

	const pickInsight = useCallback(
		(it: GraphInsight) => {
			if (!model) return;
			if (insight?.id === it.id) {
				setInsight(null);
				return;
			}
			setSelectedId(null);
			setSelectedEdge(-1);
			setInsight(it);
			const nodes = it.nodeIds.map((id) => model.byId.get(id)).filter((i): i is number => i !== undefined && !!vis?.node[i]);
			canvas.current?.flyTo(nodes, { maxK: 1.5 });
		},
		[model, insight, vis],
	);

	// The selection's card floats over the map: keep the selected work in view and out from under it.
	useLayoutEffect(() => {
		if (selected < 0) return;
		const card = detail.current?.getBoundingClientRect();
		const box = stage.current?.getBoundingClientRect();
		const avoid = card && box ? { left: card.left - box.left, top: card.top - box.top, right: card.right - box.left, bottom: card.bottom - box.top } : null;
		canvas.current?.reveal(selected, avoid);
	}, [selected]);
	const clearSelection = useCallback(() => {
		setSelectedId(null);
		setSelectedEdge(-1);
	}, []);

	// --- Quick Look follows the selection while it's open ---
	const quickLookItem = useCallback(
		(i: number) => {
			const n = model?.nodes[i];
			if (!n || n.type !== "work") return null;
			const label = n.rating ? meta.data?.tiers.find((t) => t.rating === n.rating)?.label : null;
			return {
				key: n.id,
				title: n.label,
				kind: n.kind!,
				year: n.year,
				creator: null,
				thumb: n.thumb,
				coverColor: n.coverColor,
				workId: n.id,
				loved: n.loved,
				provisional: n.provisional,
				facts: [
					{ label: "Status", value: n.status ? STATUS_LABEL[n.status] : "Not in your library" },
					{ label: "Rating", value: n.rating ? `${n.provisional ? "~" : ""}${stars(n.rating)}${label ? ` ${label}` : ""}` : "Unrated" },
				],
			};
		},
		[model, meta.data],
	);
	useEffect(() => {
		if (!qlOpen) return;
		const item = selected >= 0 ? quickLookItem(selected) : null;
		if (!item) {
			quickLook.set(null);
			setQlOpen(false);
			return;
		}
		quickLook.set({
			item,
			onOpen: () => open(selected),
			onClose: () => {
				quickLook.set(null);
				setQlOpen(false);
			},
		});
	}, [qlOpen, selected, quickLookItem, open]);
	useEffect(() => () => quickLook.set(null), []);

	// --- keys ---
	useKeys((e) => {
		if (!model || !vis) return;
		const dir = DIRS[e.key];
		if (dir) {
			e.preventDefault();
			const pos = canvas.current?.positions();
			if (!pos) return;
			let from = selected;
			if (from < 0) {
				// Nothing picked yet: start from the best-rated work on screen.
				from = model.nodes.reduce((best, n, i) => (vis.node[i] && n.type === "work" && (best < 0 || (n.rating ?? 0) > (model.nodes[best]!.rating ?? 0)) ? i : best), -1);
				if (from >= 0) {
					select(from);
					canvas.current?.reveal(from);
				}
				return;
			}
			const shown = focus ? Uint8Array.from(vis.node, (v, i) => (v && focus.x.has(i) ? 1 : 0)) : vis.node;
			const next = nearestInDirection(pos.x, pos.y, shown, from, dir, neighbourhood(model, vis, from).nodes);
			if (next >= 0) {
				select(next);
				canvas.current?.reveal(next);
			}
			return;
		}
		if (e.key === "Enter" && selected >= 0) {
			e.preventDefault();
			open(selected);
			return;
		}
		if (e.key === " ") {
			e.preventDefault();
			if (qlOpen) {
				quickLook.set(null);
				setQlOpen(false);
			} else if (selected >= 0 && model.nodes[selected]!.type === "work") setQlOpen(true);
			return;
		}
		if (e.key === "Escape") {
			if (qlOpen) {
				quickLook.set(null);
				setQlOpen(false);
			} else if (focusId) setFocusId(null);
			else if (selectedId || selectedEdge >= 0 || insight) {
				setSelectedId(null);
				setSelectedEdge(-1);
				setInsight(null);
			} else return;
			e.preventDefault();
		}
	});

	// --- the scope bar: medium groups, rated or everything ---
	const groupCounts = useMemo(() => {
		const counts = new Map<string, number>();
		if (!model) return counts;
		for (const n of model.nodes) if (n.type === "work") counts.set(groupOf(n.kind ?? ""), (counts.get(groupOf(n.kind ?? "")) ?? 0) + 1);
		return counts;
	}, [model, groupOf]);
	const shownGroups = mediumGroups.filter((g) => groupCounts.get(g.id));
	const toggleGroup = (id: string) => {
		setGroups((cur) => {
			if (!cur) return new Set([id]);
			const next = new Set(cur);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next.size === 0 || next.size === shownGroups.length ? null : next;
		});
	};

	const tieCounts = useMemo(() => {
		const c: Record<EdgeToggle, number> = { note: 0, story: 0, creator: 0, similar: 0, publisher: 0 };
		if (model) for (const e of model.edges) c[toggleOf(e)]++;
		return c;
	}, [model]);

	if (graph.isLoading || !model || !vis) return <PageChrome title="Map" />;

	if (model.view.counts.works === 0) {
		return (
			<>
				<PageChrome title="Map" />
				<div className="empty">
					<b>Nothing on your map yet</b>
					It draws what ties together what you've read, watched and played. Your backlog stays off it until you start something.
					<div className="actions">
						<button type="button" className="btn btn-primary" onClick={() => setPaletteOpen(true)}>
							Search or Add
						</button>
					</div>
				</div>
			</>
		);
	}

	const ties = tieCounts.story + tieCounts.creator + tieCounts.note + tieCounts.similar;
	const hasDetail = selected >= 0 || selectedEdge >= 0;
	const rightInset = hasDetail || (worthOpen && model.view.insights.length) ? CARD_INSET : 0;
	const hint =
		ties === 0
			? "Nothing ties together yet. Works tie up when they share people, a story or rare themes, or when a note mentions both."
			: model.view.counts.works < 8
				? "A small map so far. It fills in as your library grows."
				: null;

	return (
		<>
			<PageChrome
				title="Map"
				subtitle={model.view.counts.works === 1 ? "1 work" : `${model.view.counts.works} works`}
				tools={<FindField model={model} vis={vis} onFind={(i) => (select(i), canvas.current?.flyTo([i], { maxK: 1.6, minK: 1.3 }))} />}
				scope={
					<>
						<div className="tabs">
							<button type="button" className={`tab${groups === null ? " on" : ""}`} onClick={() => setGroups(null)}>
								All
							</button>
							{shownGroups.map((g) => (
								<button key={g.id} type="button" className={`tab${groups?.has(g.id) ? " on" : ""}`} aria-pressed={groups?.has(g.id) ?? false} onClick={() => toggleGroup(g.id)}>
									{g.name}
									<span>{groupCounts.get(g.id)}</span>
								</button>
							))}
						</div>
					</>
				}
			/>
			<div className="map-page" ref={stage}>
				<MapCanvas
					ref={canvas}
					model={model}
					vis={vis}
					selected={selected}
					selectedEdge={selectedEdge}
					lit={lit}
					focus={focus}
					cameraKey={`${model.view.counts.works}:${model.nodes.length}`}
					rightInset={rightInset}
					onSelect={select}
					onSelectEdge={(ei) => {
						setSelectedId(null);
						setInsight(null);
						setSelectedEdge(ei);
					}}
					onOpen={(i) => {
						select(i);
						open(i);
					}}
				/>
				<div className="map-corner-tl">
					{focus ? (
						<div className="map-focus">
							<span>
								Focused on <b>{model.nodes[focusIndex]!.label}</b>
							</span>
							<button type="button" onClick={() => setFocusId(null)}>
								Show Everything
							</button>
						</div>
					) : hint ? (
						<p className="map-hint">{hint}</p>
					) : null}
				</div>
				<div className="map-corner-tr">
					{hasDetail ? (
						<DetailCard
							ref={detail}
							model={model}
							vis={vis}
							selected={selected}
							selectedEdge={selectedEdge}
							focused={focusId !== null && focusId === selectedId}
							tiers={meta.data?.tiers ?? []}
							onPick={select}
							onOpen={(i) => {
								select(i);
								open(i);
							}}
							onFocus={() => setFocusId((cur) => (cur && cur === selectedId ? null : selectedId))}
							onOpenNotes={() => void navigate({ to: "/commonplace" })}
							onClose={clearSelection}
						/>
					) : (
						<WorthCard model={model} vis={vis} open={worthOpen} onToggle={toggleWorth} active={insight?.id ?? null} onInsight={pickInsight} />
					)}
				</div>
				<Legend counts={tieCounts} on={types} onToggle={(t) => setTypes((cur) => ({ ...cur, [t]: !cur[t] }))} open={legendOpen} onOpenChange={toggleLegend} />
				<ZoomControls onZoom={(f) => canvas.current?.zoomBy(f)} onFit={() => canvas.current?.fit()} />
			</div>
		</>
	);
}

/** "Find on map": type a title, pick it, the map flies there. */
function FindField({ model, vis, onFind }: { model: NonNullable<ReturnType<typeof buildModel>>; vis: ReturnType<typeof visibility>; onFind: (i: number) => void }) {
	const [q, setQ] = useState("");
	const [hot, setHot] = useState(0);
	const [open, setOpen] = useState(false);
	const field = useRef<HTMLLabelElement>(null);
	const hits = useMemo(() => findWorks(model, vis, q), [model, vis, q]);
	// The list floats over the page (a portal), since the toolbar can't draw over the scope bar.
	const at = open && field.current ? field.current.getBoundingClientRect() : null;
	const pick = (i: number | undefined) => {
		if (i === undefined) return;
		onFind(i);
		setOpen(false);
	};
	return (
		<div className="map-find">
			<label className="search" ref={field}>
				<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
					<circle cx="7" cy="7" r="4.8" />
					<path d="m10.6 10.6 3.4 3.4" strokeLinecap="round" />
				</svg>
				<input
					value={q}
					onChange={(e) => {
						setQ(e.target.value);
						setHot(0);
						setOpen(true);
					}}
					onFocus={() => setOpen(true)}
					onBlur={() => setTimeout(() => setOpen(false), 120)}
					onKeyDown={(e) => {
						if (e.key === "ArrowDown" || e.key === "ArrowUp") {
							e.preventDefault();
							setHot((h) => Math.max(0, Math.min(hits.length - 1, h + (e.key === "ArrowDown" ? 1 : -1))));
						} else if (e.key === "Enter") {
							e.preventDefault();
							pick(hits[hot]);
						} else if (e.key === "Escape") {
							e.preventDefault();
							if (q) setQ("");
							else e.currentTarget.blur();
						}
					}}
					placeholder="Find on Map"
					autoComplete="off"
					spellCheck={false}
				/>
			</label>
			{open &&
				q.trim() &&
				at &&
				createPortal(
				<div className="map-find-list menu" role="listbox" style={{ left: at.left, top: at.bottom + 4, width: at.width }}>
					{hits.length ? (
						hits.map((i, k) => (
							<button key={i} type="button" role="option" aria-selected={k === hot} className={k === hot ? "hot" : ""} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)} onMouseEnter={() => setHot(k)}>
								{model.nodes[i]!.label}
							</button>
						))
					) : (
						<div className="map-find-none">Nothing on the map by that name.</div>
					)}
				</div>,
				document.body,
			)}
		</div>
	);
}
