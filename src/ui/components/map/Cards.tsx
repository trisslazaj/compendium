import { forwardRef, type ReactNode } from "react";
import type { GraphInsight, GraphNode, Tier } from "../../../shared/rpc";
import { STATUS_LABEL } from "../../lib/format";
import { kindLabel } from "../../lib/kinds";
import { Cover } from "../Cover";
import { Stars } from "../Stars";
import { tiesOf, type MapModel, type TieGroup, type Visibility } from "./model";

// The Map's floating cards, in the legend's material, over the canvas (which always has the whole
// page). Worth a Look sits collapsed in the top-right corner until you open it; a selection (a
// work, a hub, a tie) shows its own card in the same corner, compact, with a close button. Long
// lists scroll inside the card.

/** "Worth a Look": a small control showing its title and count, opening into a card of sentences. */
export function WorthCard({
	model,
	vis,
	open,
	onToggle,
	active,
	onInsight,
}: {
	model: MapModel;
	vis: Visibility;
	open: boolean;
	onToggle: () => void;
	active: string | null;
	onInsight: (insight: GraphInsight) => void;
}) {
	const { counts, insights } = model.view;
	if (!insights.length) return null;
	if (!open) {
		return (
			<button type="button" className="map-pill map-worth-pill" aria-expanded={false} onClick={onToggle} title="Show connections worth a look">
				Worth a Look
				<span className="map-pill-n">{insights.length}</span>
				<Chevron down />
			</button>
		);
	}
	const ties = counts.ties.story + counts.ties.creator + counts.ties.note + counts.ties.similar;
	return (
		<section className="map-card map-worth" aria-label="Worth a look">
			<header className="mc-head">
				<h2>Worth a Look</h2>
				<button type="button" className="mc-icon" aria-expanded onClick={onToggle} title="Collapse">
					<Chevron />
				</button>
			</header>
			<div className="mc-scroll">
				<ul className="mc-insights">
					{insights.map((it) => (
						<li key={it.id}>
							<button type="button" className={active === it.id ? "on" : ""} aria-pressed={active === it.id} onClick={() => onInsight(it)}>
								{it.parts.map((part, i) => (part.nodeId ? <b key={i}>{part.text}</b> : <span key={i}>{part.text}</span>))}
							</button>
						</li>
					))}
				</ul>
				<p className="mc-summary">
					{vis.works === counts.works ? plural(counts.works, "work") : `${vis.works} of ${plural(counts.works, "work")}`}, {plural(ties, "tie")}
					{counts.clusters ? ` in ${plural(counts.clusters, "group")}` : ""}.
					{counts.alone ? ` ${counts.alone === 1 ? "One is" : `${counts.alone} are`} unlike anything else here yet.` : ""}
				</p>
			</div>
		</section>
	);
}

interface DetailProps {
	model: MapModel;
	vis: Visibility;
	selected: number;
	selectedEdge: number;
	focused: boolean;
	tiers: Tier[];
	onPick: (node: number) => void;
	onOpen: (node: number) => void;
	onFocus: () => void;
	onOpenNotes: () => void;
	onClose: () => void;
}

/** The selection's card: a work, a hub or a tie. */
export const DetailCard = forwardRef<HTMLElement, DetailProps>(function DetailCard(p, ref) {
	const body = p.selected >= 0 ? p.model.nodes[p.selected]!.type === "work" ? <WorkDetail {...p} /> : <HubDetail {...p} /> : p.selectedEdge >= 0 ? <TieDetail {...p} /> : null;
	if (!body) return null;
	return (
		<section ref={ref} className="map-card map-detail" aria-label="Selection">
			<button type="button" className="mc-icon mc-close" onClick={p.onClose} title="Close (Esc)">
				<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
					<path d="m4.5 4.5 7 7m0-7-7 7" />
				</svg>
			</button>
			{body}
		</section>
	);
});

function WorkDetail({ model, vis, selected, focused, tiers, onOpen, onFocus, onPick }: DetailProps) {
	const n = model.nodes[selected]!;
	const label = n.rating ? tiers.find((t) => t.rating === n.rating)?.label : null;
	const sections = tiesOf(model, vis, selected);
	const region = n.cluster >= 0 ? model.view.clusters[n.cluster]?.label : null;
	return (
		<>
			<div className="mc-work">
				<Cover title={n.label} kind={n.kind!} src={n.thumb} width={48} dashed={n.provisional} vt={`cv-${n.id}`} className="mc-cover" />
				<div className="min-w-0">
					<h2 className="mc-title">{n.label}</h2>
					<div className="mc-meta">
						{[kindLabel(n.kind!), n.year, n.status ? STATUS_LABEL[n.status] : null].filter(Boolean).join(" · ")}
						{n.loved && <span className="love ml-1.5">♥</span>}
					</div>
					{n.rating ? (
						<div className="mc-rating">
							<Stars rating={n.rating} provisional={n.provisional} className="text-accent" />
							{label && <em>{label}</em>}
						</div>
					) : null}
				</div>
			</div>
			<Actions>
				<button type="button" className="btn" onClick={() => onOpen(selected)}>
					Open
				</button>
				<button type="button" className="btn" aria-pressed={focused} onClick={onFocus}>
					{focused ? "Leave Focus" : "Focus"}
				</button>
			</Actions>
			<div className="mc-scroll">
				{sections.length ? (
					sections.map((s) => (
						<section key={s.type} className="mc-sec">
							<h3 className={`mc-sh t-${s.type}`}>
								<i aria-hidden="true" />
								{s.title}
							</h3>
							{s.groups.map((g, gi) => (
								<Group key={gi} group={g} model={model} onPick={onPick} onOpen={onOpen} />
							))}
						</section>
					))
				) : (
					<p className="mc-quiet">
						Nothing on the map ties to this yet{vis.works < model.view.counts.works ? " with these filters" : ""}.{region ? ` It sits with “${region}”, works like it.` : ""}
					</p>
				)}
			</div>
		</>
	);
}

function Group({ group, model, onPick, onOpen }: { group: TieGroup; model: MapModel; onPick: (n: number) => void; onOpen: (n: number) => void }) {
	return (
		<div className="mc-group">
			{group.heading && group.hub !== null && (
				<button type="button" className="mc-hub" onClick={() => onPick(group.hub!)}>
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
		<button type="button" className="mc-row" onClick={onClick} onDoubleClick={onDoubleClick}>
			{n.type === "work" ? <Cover title={n.label} kind={n.kind!} src={n.thumb} width={20} className="flat" /> : <span className={`mc-dot t-${n.type}`} />}
			<span className="mc-row-text">
				<span className="mc-row-title">
					{n.label}
					{n.loved && <span className="love ml-1">♥</span>}
				</span>
				{reason && <span className="mc-row-why">{reason}</span>}
			</span>
			{n.rating ? <Stars rating={n.rating} className="mc-row-stars" /> : null}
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

function HubDetail({ model, vis, selected, focused, onPick, onOpen, onFocus }: DetailProps) {
	const n = model.nodes[selected]!;
	const rows = model.adj[selected]!.filter((ei) => vis.edge[ei]).map((ei) => {
		const e = model.edges[ei]!;
		return { node: e.a === selected ? e.b : e.a, edge: ei };
	});
	rows.sort((a, b) => (model.nodes[b.node]!.rating ?? 0) - (model.nodes[a.node]!.rating ?? 0) || model.nodes[a.node]!.label.localeCompare(model.nodes[b.node]!.label));
	const what = n.type === "creator" ? (ROLE_NAME[n.role ?? ""] ?? (n.role ? n.role[0]!.toUpperCase() + n.role.slice(1) : "Creator")) : n.type === "story" ? "Series" : "Note";
	return (
		<>
			<div className="mc-work hub">
				<span className={`mc-dot big t-${n.type}`} />
				<div className="min-w-0">
					<h2 className="mc-title">{n.label}</h2>
					<div className="mc-meta">
						{what} · {plural(rows.length, "work")}
					</div>
				</div>
			</div>
			<Actions>
				<button type="button" className="btn" aria-pressed={focused} onClick={onFocus}>
					{focused ? "Leave Focus" : "Focus"}
				</button>
			</Actions>
			<div className="mc-scroll">
				{rows.map((r) => (
					<Row key={r.edge} n={model.nodes[r.node]!} reason={null} onClick={() => onPick(r.node)} onDoubleClick={() => onOpen(r.node)} />
				))}
			</div>
		</>
	);
}

function TieDetail({ model, selectedEdge, onPick, onOpen, onOpenNotes }: DetailProps) {
	const e = model.edges[selectedEdge]!;
	const note = e.noteId ? model.view.notes.find((x) => x.id === e.noteId) : null;
	return (
		<>
			<h3 className={`mc-sh mc-tie-h t-${e.weak ? "publisher" : e.type}`}>
				<i aria-hidden="true" />
				{e.type === "note" ? "Tied in a Note" : "Why These Tie"}
			</h3>
			<div className="mc-scroll">
				{note ? <blockquote className="mc-note">{note.text}</blockquote> : <p className="mc-why">{e.reason}</p>}
				<div className="mc-sec">
					{[e.a, e.b].map((i) => (
						<Row key={i} n={model.nodes[i]!} reason={null} onClick={() => onPick(i)} onDoubleClick={() => onOpen(i)} />
					))}
				</div>
				{note && (
					<button type="button" className="mc-link" onClick={onOpenNotes}>
						Open the Commonplace
					</button>
				)}
			</div>
		</>
	);
}

const Actions = ({ children }: { children: ReactNode }) => <div className="mc-actions">{children}</div>;

export function Chevron({ down }: { down?: boolean }) {
	return (
		<svg className="mc-chev" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			<path d={down ? "m2 3.5 3 3 3-3" : "m2 6.5 3-3 3 3"} />
		</svg>
	);
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
