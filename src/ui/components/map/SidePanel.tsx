import type { GraphInsight, GraphNode, Tier } from "../../../shared/rpc";
import { STATUS_LABEL } from "../../lib/format";
import { kindLabel } from "../../lib/kinds";
import { Cover } from "../Cover";
import { Stars } from "../Stars";
import { tiesOf, type MapModel, type TieGroup, type Visibility } from "./model";

// The Map's side panel. Nothing picked: a few connections worth a look, written as sentences, and
// one plain line about the map. A work picked: its cover and where you are with it, Open and Focus,
// then everything tied to it, grouped by why, each a click away. A hub picked: its works. A tie
// picked: why, and for a note, the note.

interface Props {
	model: MapModel;
	vis: Visibility;
	selected: number;
	selectedEdge: number;
	focused: boolean;
	tiers: Tier[];
	activeInsight: string | null;
	onPick: (node: number) => void;
	onInsight: (insight: GraphInsight) => void;
	onOpen: (node: number) => void;
	onFocus: () => void;
	onOpenNotes: () => void;
	/** A short line under the panel's heading when the library is still tiny. */
	hint: string | null;
}

export function SidePanel(p: Props) {
	return (
		<aside className="map-panel" aria-label="Map details">
			{p.selected >= 0 ? (
				p.model.nodes[p.selected]!.type === "work" ? (
					<WorkPanel {...p} />
				) : (
					<HubPanel {...p} />
				)
			) : p.selectedEdge >= 0 ? (
				<TiePanel {...p} />
			) : (
				<Overview {...p} />
			)}
		</aside>
	);
}

function Overview({ model, vis, activeInsight, onInsight, onPick, hint }: Props) {
	const { counts, insights } = model.view;
	const ties = counts.ties.story + counts.ties.creator + counts.ties.note + counts.ties.similar;
	const shown = vis.works;
	return (
		<div className="mp-body">
			<h2 className="mp-h">Worth a Look</h2>
			{hint && <p className="mp-hint">{hint}</p>}
			{insights.length ? (
				<ul className="mp-insights">
					{insights.map((it) => (
						<li key={it.id}>
							<button type="button" className={activeInsight === it.id ? "on" : ""} aria-pressed={activeInsight === it.id} onClick={() => onInsight(it)}>
								{it.parts.map((part, i) =>
									part.nodeId ? (
										<b
											key={i}
											onDoubleClick={(e) => {
												const n = model.byId.get(part.nodeId!);
												if (n === undefined) return;
												e.stopPropagation();
												onPick(n);
											}}
										>
											{part.text}
										</b>
									) : (
										<span key={i}>{part.text}</span>
									),
								)}
							</button>
						</li>
					))}
				</ul>
			) : (
				!hint && <p className="mp-quiet">Nothing stands out yet. As more of your library ties together, connections worth a look show up here.</p>
			)}
			<p className="mp-summary">
				{counts.works === shown ? `${plural(counts.works, "work")}` : `${shown} of ${plural(counts.works, "work")}`}, {plural(ties, "tie")}
				{counts.clusters ? ` in ${plural(counts.clusters, "group")}` : ""}.
				{counts.alone ? ` ${counts.alone === 1 ? "One isn't" : `${counts.alone} aren't`} tied to anything yet.` : ""}
			</p>
		</div>
	);
}

function WorkPanel(p: Props) {
	const { model, vis, selected, focused, tiers, onOpen, onFocus } = p;
	const n = model.nodes[selected]!;
	const label = n.rating ? tiers.find((t) => t.rating === n.rating)?.label : null;
	const sections = tiesOf(model, vis, selected);
	return (
		<div className="mp-body">
			<div className="mp-head">
				<Cover title={n.label} kind={n.kind!} src={n.thumb} width={64} dashed={n.provisional} vt={`cv-${n.id}`} className="mp-cover" />
				<div className="min-w-0">
					<h2 className="mp-title">{n.label}</h2>
					<div className="mp-meta">{n.year ? `${kindLabel(n.kind!)} · ${n.year}` : kindLabel(n.kind!)}</div>
					<div className="mp-meta">
						{n.status ? STATUS_LABEL[n.status] : "Not in your library"}
						{n.loved && <span className="love ml-1.5">♥</span>}
					</div>
					{n.rating ? (
						<div className="mp-rating">
							<Stars rating={n.rating} provisional={n.provisional} className="text-accent" />
							{label && <em>{label}</em>}
						</div>
					) : null}
				</div>
			</div>
			<div className="mp-actions">
				<button type="button" className="btn" onClick={() => onOpen(selected)}>
					Open
				</button>
				<button type="button" className="btn" aria-pressed={focused} onClick={onFocus}>
					{focused ? "Leave Focus" : "Focus"}
				</button>
			</div>
			{sections.length ? (
				sections.map((s) => (
					<section key={s.type} className="mp-sec">
						<h3 className={`mp-sh t-${s.type}`}>
							<i aria-hidden="true" />
							{s.title}
						</h3>
						{s.groups.map((g, gi) => (
							<Group key={gi} group={g} {...p} />
						))}
					</section>
				))
			) : (
				<p className="mp-quiet">Nothing on the map ties to this yet{vis.works < model.view.counts.works ? " with these filters" : ""}.</p>
			)}
		</div>
	);
}

function Group({ group, model, onPick, onOpen }: { group: TieGroup } & Props) {
	return (
		<div className="mp-group">
			{group.heading && group.hub !== null && (
				<button type="button" className="mp-hub" onClick={() => onPick(group.hub!)}>
					{group.heading}
				</button>
			)}
			{group.rows.map((r) => (
				<Row key={`${r.node}:${r.edge}`} n={model.nodes[r.node]!} reason={group.heading ? null : r.reason} onClick={() => onPick(r.node)} onDoubleClick={() => onOpen(r.node)} />
			))}
		</div>
	);
}

function Row({ n, reason, onClick, onDoubleClick }: { n: GraphNode; reason: string | null; onClick: () => void; onDoubleClick?: () => void }) {
	return (
		<button type="button" className="mp-row" onClick={onClick} onDoubleClick={onDoubleClick}>
			{n.type === "work" ? <Cover title={n.label} kind={n.kind!} src={n.thumb} width={22} className="flat" /> : <span className={`mp-dot t-${n.type}`} />}
			<span className="mp-row-text">
				<span className="mp-row-title">
					{n.label}
					{n.loved && <span className="love ml-1">♥</span>}
				</span>
				{reason && <span className="mp-row-why">{reason}</span>}
			</span>
			{n.rating ? <Stars rating={n.rating} className="mp-row-stars" /> : null}
		</button>
	);
}

const ROLE_NAME: Record<string, string> = {
	director: "Director",
	author: "Author",
	writer: "Writer",
	artist: "Artist",
	developer: "Developer",
	studio: "Studio",
	creator: "Creator",
	publisher: "Publisher",
	musician: "Musician",
};

function HubPanel({ model, vis, selected, focused, onPick, onOpen, onFocus }: Props) {
	const n = model.nodes[selected]!;
	const rows = model.adj[selected]!.filter((ei) => vis.edge[ei]).map((ei) => {
		const e = model.edges[ei]!;
		return { node: e.a === selected ? e.b : e.a, edge: ei };
	});
	rows.sort((a, b) => (model.nodes[b.node]!.rating ?? 0) - (model.nodes[a.node]!.rating ?? 0) || model.nodes[a.node]!.label.localeCompare(model.nodes[b.node]!.label));
	const what = n.type === "creator" ? (ROLE_NAME[n.role ?? ""] ?? (n.role ? n.role[0]!.toUpperCase() + n.role.slice(1) : "Creator")) : n.type === "story" ? "Series" : "Note";
	return (
		<div className="mp-body">
			<div className="mp-head hub">
				<span className={`mp-dot big t-${n.type}`} />
				<div className="min-w-0">
					<h2 className="mp-title">{n.label}</h2>
					<div className="mp-meta">
						{what} · {plural(rows.length, "work")}
					</div>
				</div>
			</div>
			<div className="mp-actions">
				<button type="button" className="btn" aria-pressed={focused} onClick={onFocus}>
					{focused ? "Leave Focus" : "Focus"}
				</button>
			</div>
			<section className="mp-sec">
				{rows.map((r) => (
					<Row key={r.edge} n={model.nodes[r.node]!} reason={null} onClick={() => onPick(r.node)} onDoubleClick={() => onOpen(r.node)} />
				))}
			</section>
		</div>
	);
}

function TiePanel({ model, selectedEdge, onPick, onOpen, onOpenNotes }: Props) {
	const e = model.edges[selectedEdge]!;
	const note = e.noteId ? model.view.notes.find((x) => x.id === e.noteId) : null;
	return (
		<div className="mp-body">
			<h3 className={`mp-sh t-${e.weak ? "publisher" : e.type}`}>
				<i aria-hidden="true" />
				{e.type === "note" ? "Tied in a Note" : "Why These Tie"}
			</h3>
			{note ? <blockquote className="mp-note">{note.text}</blockquote> : <p className="mp-why">{e.reason}</p>}
			<section className="mp-sec">
				{[e.a, e.b].map((i) => (
					<Row key={i} n={model.nodes[i]!} reason={null} onClick={() => onPick(i)} onDoubleClick={() => onOpen(i)} />
				))}
			</section>
			{note && (
				<button type="button" className="mp-link" onClick={onOpenNotes}>
					Open the Commonplace
				</button>
			)}
		</div>
	);
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
