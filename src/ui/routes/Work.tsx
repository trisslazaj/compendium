import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import type { Kind, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { FindOnSources } from "../components/FindOnSources";
import { WorkForm } from "../components/WorkForm";
import { useKeys } from "../lib/keys";
import { useRefreshLibrary } from "../lib/mutations";
import { STATUS_LABEL } from "../lib/format";
import { kindInfo, kindLabel } from "../lib/kinds";
import { ADD_KEYS, AddRow } from "./work/AddRow";
import { EntryPanel } from "./work/EntryRow";
import { Hero } from "./work/Hero";
import { HistoryDiary } from "./work/History";
import { DetailLayout, useBack } from "./work/Layout";
import { RelatedSections, relationsKey } from "./work/Related";
import { WorkSections } from "./work/Sections";
import { SeriesDialog } from "./work/SeriesDialog";

// The work page (/work/$workId). Each part of the page lives in routes/work/; the layout pieces
// (DetailLayout, Hero, WorkSections, AddRow) are shared with the catalogue page for hits not in the library.

// The pure helpers are re-exported for the tests that import them from here.
export { historyDiary, phrase } from "./work/History";
export { progressFraction, progressText, stepBack } from "./work/progress";

export function WorkPage() {
	const { workId } = useParams({ from: "/work/$workId" });
	const data = useQuery({ queryKey: ["work", workId], queryFn: () => api.getWork({ workId }) });
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const relations = useQuery({ queryKey: relationsKey(workId), queryFn: () => api.getWorkRelations({ workId }) });
	const goBack = useBack();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const [editing, setEditing] = useState(false);
	const [finding, setFinding] = useState(false);
	const [seriesOpen, setSeriesOpen] = useState(false);
	const [adding, setAdding] = useState<Status | null>(null);

	// A stored work that isn't in the library yet (one you linked, say) can be added from here.
	const add = async (status: Status) => {
		if (adding || !data.data || data.data.entry) return;
		setAdding(status);
		try {
			const r = await api.addWorkToLibrary({ workId, status });
			if (!r.ok) return toast(r.error, "error");
			refresh();
			toast(`Added ${data.data.work.title} to ${STATUS_LABEL[status]}.`);
		} finally {
			setAdding(null);
		}
	};

	useKeys((e) => {
		if (e.key === "Escape") {
			e.preventDefault();
			return goBack();
		}
		// With an entry, the entry row owns the single-letter keys.
		const status = ADD_KEYS[e.key];
		if (status && data.data && !data.data.entry) {
			e.preventDefault();
			void add(status);
		}
	});

	if (data.isLoading) return <p className="px-7 py-6 text-text-3">Loading…</p>;
	if (!data.data) return <p className="px-7 py-6 text-text-2">This work isn't in your library any more.</p>;
	const { work, entry, history } = data.data;
	const findable = work.source === "manual" || !work.cover.full;
	// Sources sometimes file things oddly (TVmaze lists Vinland Saga as a show). Your pick sticks:
	// it's saved as a hand edit, so a refresh from the source won't undo it.
	const changeKind = async (k: Kind) => {
		if (k === work.kind) return;
		// Still counting in the old kind's default unit? Then switch to the new kind's.
		const [was, now] = [kindInfo(work.kind).unit, kindInfo(k).unit];
		const unit = work.unit === was && now !== work.unit ? { unit: now } : {};
		const r = await api.updateWork({ workId: work.id, patch: { kind: k, ...unit } });
		if (!r.ok) return toast(r.error, "error");
		refresh();
		toast(`${work.title} is now filed under ${kindLabel(k)}.`);
	};

	return (
		<DetailLayout
			work={work}
			vtName={`cv-${work.id}`}
			dashed={entry?.provisional}
			underCover={
				findable && (
					<div className="flex flex-col gap-1.5">
						<button type="button" className="btn w-full justify-center" onClick={() => setFinding(true)}>
							Find Cover &amp; Details
						</button>
						<p className="px-1 text-center text-[11.5px] leading-snug text-text-3">
							{work.source === "manual" ? "Added by hand. Match it to a source for a cover and details." : "No cover yet. Match it to a source for one."}
						</p>
					</div>
				)
			}
		>
			<Hero work={work} onKind={entry ? changeKind : undefined} />
			{entry ? (
				<EntryPanel
					key={entry.id}
					work={work}
					entry={entry}
					tiers={meta.data?.tiers ?? []}
					onEdit={work.editable ? () => setEditing(true) : undefined}
					onFind={() => setFinding(true)}
					onSeries={() => setSeriesOpen(true)}
					inSeries={Boolean(relations.data?.series.length)}
				/>
			) : (
				<AddRow busy={adding} onAdd={add} />
			)}
			<WorkSections work={work} onFind={() => setFinding(true)} />
			<RelatedSections workId={work.id} data={relations.data} />
			{entry && history.length > 0 && <HistoryDiary events={history} work={work} />}
			{editing && <WorkForm work={work} onClose={() => setEditing(false)} />}
			{finding && <FindOnSources work={work} onClose={() => setFinding(false)} />}
			{seriesOpen && <SeriesDialog workId={work.id} title={work.title} current={relations.data?.series ?? []} onClose={() => setSeriesOpen(false)} />}
		</DetailLayout>
	);
}
