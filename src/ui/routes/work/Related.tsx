import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { LinkSuggestionView, MoreFromView, RelatedWork, SeriesView, WorkLinkView, WorkRelations } from "../../../shared/rpc";
import { api } from "../../rpc";
import { useUiActions } from "../../state";
import { Cover, placeholderColor } from "../../components/Cover";
import { Stars } from "../../components/Stars";
import { kindYear, STATUS_LABEL } from "../../lib/format";
import { kindLabel } from "../../lib/kinds";
import { setMorphTarget } from "../../lib/motion";
import { useRefreshLibrary } from "../../lib/mutations";
import { useOpenWork } from "../../lib/selection";
import { useSourceName } from "./Hero";
import { LinkButton, Section } from "./parts";

// The work page's related sections (spec, "Work detail" → Related), under the media sections and
// above the history: each series as a strip of covers in reading order, "More from" whoever made
// it, then adaptations and prequels/sequels, with the source's suggestions to confirm or dismiss.
// Every section renders nothing when it has nothing to show.

/** Under "work", so every library refresh (a status changed anywhere) refreshes these too. */
export const relationsKey = (workId: string) => ["work", workId, "relations"];

/** Strip covers are 96 px wide (design doc, "Covers"). */
const STRIP = 96;
/** Suggestions shown per section before "Show More". */
const SUGGESTIONS_SHOWN = 3;

export function RelatedSections({ workId, data }: { workId: string; data: WorkRelations | undefined }) {
	if (!data) return null;
	const adaptations = data.links.filter((l) => l.relation === "adaptation_of");
	const sequels = data.links.filter((l) => l.relation === "sequel_of");
	const suggestedAdaptations = data.suggestions.filter((s) => s.relation === "adaptation_of");
	const suggestedSequels = data.suggestions.filter((s) => s.relation === "sequel_of");
	return (
		<>
			{data.series.map((s) => (
				<SeriesStrip key={s.id} series={s} currentId={workId} />
			))}
			<MoreFrom groups={data.moreFrom} />
			<LinkSection title="Adaptations" workId={workId} links={adaptations} suggestions={suggestedAdaptations} />
			<LinkSection title="Prequels & Sequels" workId={workId} links={sequels} suggestions={suggestedSequels} />
		</>
	);
}

/** "More from" on the catalogue page, where the hit isn't stored: matched by creator names alone. */
export function CatalogueMoreFrom({ creators, excludeWorkId }: { creators: string[]; excludeWorkId: string | null }) {
	// Under "library", so adding or changing an entry refreshes it.
	const more = useQuery({
		queryKey: ["library", "moreFrom", excludeWorkId, ...creators],
		queryFn: () => api.getMoreFrom({ creators, excludeWorkId }),
		enabled: creators.length > 0,
	});
	return <MoreFrom groups={more.data ?? []} />;
}

// --- strips ----------------------------------------------------------------------------------

/** One series in reading order, the work itself dimmed in its place. A series of one shows nothing. */
function SeriesStrip({ series, currentId }: { series: SeriesView; currentId: string }) {
	if (series.members.length < 2) return null;
	return (
		<Section title={series.name} count={series.members.length}>
			<div className="shelf gap-4">
				{series.members.map((m) => (
					<StripCard
						key={m.workId}
						work={m}
						current={m.workId === currentId}
						sub={
							m.position !== null ? (
								<>
									{kindLabel(m.kind)} {m.position} · <Standing work={m} />
								</>
							) : (
								<Standing work={m} />
							)
						}
					/>
				))}
			</div>
		</Section>
	);
}

function MoreFrom({ groups }: { groups: MoreFromView[] }) {
	return (
		<>
			{groups.map((g) => (
				<Section key={g.creator} title={`More from ${g.creator}`}>
					<div className="shelf gap-4">
						{g.works.map((w) => (
							<StripCard key={w.workId} work={w} sub={<Standing work={w} />} />
						))}
					</div>
				</Section>
			))}
		</>
	);
}

/** A 96 px cover with its title, like the mock's strip cards. Opens on a single click, and the cover morphs into its page. */
function StripCard({ work, sub, current }: { work: RelatedWork; sub: ReactNode; current?: boolean }) {
	const openWork = useOpenWork();
	const body = (
		<>
			<div className="card-art" style={{ height: Math.round(STRIP * 1.5) }}>
				<Cover
					title={work.title}
					kind={work.kind}
					src={work.thumb}
					width={STRIP}
					dashed={work.provisional}
					creator={work.creator}
					// The page's own cover already carries this work's name; two would cancel the morph.
					vt={current ? undefined : `cv-${work.workId}`}
				/>
			</div>
			<div className="card-t mt-[7px] text-[12px]">{work.title}</div>
			<div className="card-s mt-px text-[11px]">
				<span>{sub}</span>
			</div>
		</>
	);
	if (current)
		return (
			<div className="card opacity-[.55]" style={{ width: STRIP }} aria-current="true">
				{body}
			</div>
		);
	return (
		<button
			type="button"
			className="card text-left"
			style={{ width: STRIP, ["--c" as string]: work.coverColor ?? placeholderColor(work.title, work.kind) }}
			onClick={(e) => {
				setMorphTarget(e.currentTarget);
				void openWork(work.workId);
			}}
		>
			{body}
		</button>
	);
}

/** Where you are with it: stars once it's finished and rated, else the status, or "Not in Library". */
function Standing({ work }: { work: RelatedWork }) {
	if (!work.status) return <>Not in Library</>;
	if (work.status === "completed" && work.rating) return <Stars className="stars-s" rating={work.rating} provisional={work.provisional} />;
	return <>{STATUS_LABEL[work.status]}</>;
}

// --- adaptations, prequels and sequels -----------------------------------------------------------

/** Confirmed links first, then the source's suggestions (a few, then "Show More"). Nothing at all: no section. */
function LinkSection({ title, workId, links, suggestions }: { title: string; workId: string; links: WorkLinkView[]; suggestions: LinkSuggestionView[] }) {
	const [all, setAll] = useState(false);
	if (!links.length && !suggestions.length) return null;
	const shown = all ? suggestions : suggestions.slice(0, SUGGESTIONS_SHOWN);
	return (
		<Section title={title}>
			<div className="max-w-[640px]">
				{links.map((l) => (
					<LinkRow key={`${l.relation}:${l.work.workId}`} workId={workId} link={l} />
				))}
				{shown.map((s) => (
					<SuggestionRow key={`${s.relation}:${s.target.source}:${s.target.sourceId}`} workId={workId} s={s} />
				))}
			</div>
			{suggestions.length > SUGGESTIONS_SHOWN && (
				<LinkButton onClick={() => setAll(!all)}>{all ? "Show Fewer" : `Show ${suggestions.length - SUGGESTIONS_SHOWN} More Suggestions`}</LinkButton>
			)}
		</Section>
	);
}

/** sequel_of reads "from is the sequel of to", so the other work is the prequel when the link points out. */
const sequelWord = (direction: "out" | "in") => (direction === "out" ? "Prequel" : "Sequel");

/** A confirmed link: tiny cover, title, what it is and where you are with it; Add when it isn't in your library. */
function LinkRow({ workId, link }: { workId: string; link: WorkLinkView }) {
	const w = link.work;
	const openWork = useOpenWork();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const [busy, setBusy] = useState(false);
	const add = async () => {
		setBusy(true);
		try {
			const r = await api.addWorkToLibrary({ workId: w.workId, status: "backlog" });
			if (!r.ok) return toast(r.error, "error");
			refresh();
			toast(`Added ${w.title} to Backlog.`);
		} finally {
			setBusy(false);
		}
	};
	const unlink = async () => {
		const r = await api.unlinkWorks({ workId, otherWorkId: w.workId, relation: link.relation });
		if (!r.ok) return toast(r.error, "error");
		refresh();
		toast(`Unlinked ${w.title}.`);
	};
	return (
		<Row
			cover={<Cover title={w.title} kind={w.kind} src={w.thumb} width={26} creator={w.creator} className="flat" />}
			title={w.title}
			meta={
				<>
					{link.relation === "sequel_of" && `${sequelWord(link.direction)} · `}
					<Facts work={w} />
				</>
			}
			onOpen={() => void openWork(w.workId)}
		>
			{!w.status && (
				<button type="button" className="btn !h-6 !px-2.5 !text-[12px]" disabled={busy} onClick={add} title="Add to Backlog">
					{busy ? "Adding…" : "Add"}
				</button>
			)}
			<button
				type="button"
				title="Remove This Link"
				aria-label={`Remove the link to ${w.title}`}
				onClick={unlink}
				className="grid h-6 w-6 place-items-center rounded-md text-[15px] text-text-3 opacity-0 transition-opacity duration-150 hover:bg-fill hover:text-text focus-visible:opacity-100 group-hover:opacity-100"
			>
				×
			</button>
		</Row>
	);
}

/** A link the source suggested. Confirm fetches and stores the other work and links it; Dismiss hides it for good. */
function SuggestionRow({ workId, s }: { workId: string; s: LinkSuggestionView }) {
	const sourceName = useSourceName(s.target.source);
	const openWork = useOpenWork();
	const navigate = useNavigate();
	const refresh = useRefreshLibrary();
	const qc = useQueryClient();
	const { toast, notify } = useUiActions();
	const [busy, setBusy] = useState(false);
	const key = { workId, relation: s.relation, source: s.target.source, sourceId: s.target.sourceId };
	const title = s.known?.title ?? s.title ?? `A ${sourceName} title`;

	const confirm = async () => {
		setBusy(true);
		try {
			const r = await api.confirmLinkSuggestion(key);
			if (!r.ok) return toast(r.error, "error");
			refresh();
			notify(`Linked ${title}.`, { action: { label: "Open", run: () => void openWork(r.workId) } });
		} finally {
			setBusy(false);
		}
	};
	const dismiss = async () => {
		const r = await api.dismissLinkSuggestion(key);
		if (!r.ok) return toast(r.error, "error");
		void qc.invalidateQueries({ queryKey: relationsKey(workId) });
	};
	// Stored already: its page. Not yet: the catalogue page previews it from the source.
	const open = () =>
		s.known
			? void openWork(s.known.workId)
			: void navigate({ to: "/c/$source/$kind/$sourceId", params: { source: s.target.source, kind: s.target.kind, sourceId: s.target.sourceId } });

	return (
		<Row
			cover={
				s.known ? (
					<Cover title={s.known.title} kind={s.known.kind} src={s.known.thumb} width={26} creator={s.known.creator} className="flat" />
				) : (
					<Cover title={title} kind={s.target.kind} src={null} width={26} className="flat" />
				)
			}
			title={title}
			meta={
				<>
					{s.relation === "sequel_of" && "Prequel · "}
					{s.known ? <Facts work={s.known} /> : kindYear(s.target.kind, null)}
				</>
			}
			onOpen={open}
		>
			<button
				type="button"
				className="btn-ghost !text-[12px] opacity-0 transition-opacity duration-150 focus-visible:opacity-100 group-hover:opacity-100"
				disabled={busy}
				onClick={dismiss}
				title="Hide this suggestion for good"
			>
				Dismiss
			</button>
			<button type="button" className="btn !h-6 !px-2.5 !text-[12px]" disabled={busy} onClick={confirm} title={`Link ${title} to this work`}>
				{busy ? "Linking…" : "Confirm"}
			</button>
		</Row>
	);
}

/** "Anime · 2014 · Completed ★★★": the spec's "Also: Tokyo Ghoul (anime) ★★★", with your status. */
function Facts({ work }: { work: RelatedWork }) {
	return (
		<>
			{kindYear(work.kind, work.year)}
			{work.status && ` · ${STATUS_LABEL[work.status]}`}
			{work.status && work.rating ? (
				<>
					{" "}
					<Stars className="stars-s" rating={work.rating} provisional={work.provisional} />
				</>
			) : null}
		</>
	);
}

/** One line of a link section: cover and title open the work; actions sit on the right. */
function Row({ cover, title, meta, onOpen, children }: { cover: ReactNode; title: string; meta: ReactNode; onOpen: () => void; children?: ReactNode }) {
	return (
		<div className="group flex min-h-[46px] items-center gap-2 border-line py-1 text-[12.5px] [&+&]:border-t">
			<button type="button" onClick={onOpen} className="group/open flex min-w-0 flex-1 items-center gap-3 self-stretch text-left">
				<span className="grid w-[26px] shrink-0 place-items-center">{cover}</span>
				<span className="min-w-0 truncate">
					<span className="font-medium text-text transition-colors duration-150 group-hover/open:text-accent">{title}</span>
					<span className="ml-2 text-text-2">{meta}</span>
				</span>
			</button>
			{children}
		</div>
	);
}
