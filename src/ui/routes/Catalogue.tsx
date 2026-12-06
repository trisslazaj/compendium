import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { isBuiltinKind } from "../../shared/kinds";
import type { BuiltinKind, CatalogHit, HitRef, SourceId, Status, WorkView } from "../../shared/rpc";
import { api } from "../rpc";
import { requestRatingFocus, useUiActions } from "../state";
import { PageChrome } from "../components/Shell";
import { hitQueryKey, rememberHit } from "../lib/hits";
import { useKeys } from "../lib/keys";
import { swap, viewTransition } from "../lib/motion";
import { markInLibrary, useRefreshLibrary } from "../lib/mutations";
import { STATUS_LABEL } from "../lib/format";
import { kindInfo, kindLabel } from "../lib/kinds";
import { AddRow } from "./work/AddRow";
import { HeroAbout, HeroHead, useSourceName } from "./work/Hero";
import { DetailLayout, useBack } from "./work/Layout";
import { CatalogueMoreFrom } from "./work/Related";
import { WorkSections } from "./work/Sections";

/**
 * view-transition-name for a hit's cover, so a Browse or palette cover can morph into this page.
 * Names must be CSS identifiers, and source ids can hold any character.
 */
export function hitVtName(source: string, sourceId: string): string {
	return `cv-${source}-${sourceId}`.replace(/[^a-zA-Z0-9_-]/g, "-");
}

export { rememberHit };

/** A page change's transition, with a little to spare (lib/motion.ts holds other transitions back for 420 ms). */
const PAGE_CHANGE_MS = 460;

/** What the page can draw before the details arrive: the hit's own fields, its cover as the card showed it. */
function workFromHit(hit: CatalogHit, cover: string | null): WorkView {
	return {
		id: `${hit.source}:${hit.sourceId}`,
		kind: hit.kind,
		title: hit.title,
		altTitles: hit.altTitles,
		year: hit.year,
		releaseDate: null,
		releaseStatus: null,
		creators: hit.creators,
		genres: [],
		tags: [],
		synopsis: null,
		country: null,
		totalUnits: null,
		unit: kindInfo(hit.kind).unit,
		seasonEpisodes: null,
		details: {},
		cover: { thumb: cover, full: cover },
		coverColor: null,
		source: hit.source,
		sourceUrl: null,
		editable: false,
		createdAt: "",
		updatedAt: "",
	};
}

/** A Browse or palette hit (/c/$source/$kind/$sourceId): the work page, with add buttons in place of the entry row. */
export function CataloguePage() {
	const { source, kind, sourceId } = useParams({ from: "/c/$source/$kind/$sourceId" });
	// One page per hit: moving to another hit's page (a More From cover) starts it afresh.
	return <Catalogue key={`${source}/${kind}/${sourceId}`} source={source} kind={kind} sourceId={sourceId} />;
}

function Catalogue({ source, kind, sourceId }: { source: string; kind: string; sourceId: string }) {
	// Hits come from sources, so only a built-in kind makes a valid link.
	const validKind = isBuiltinKind(kind);
	const ref: HitRef = { source: source as SourceId, kind: kind as BuiltinKind, sourceId };
	const qc = useQueryClient();
	const preview = useQuery({
		queryKey: ["preview", source, kind, sourceId],
		queryFn: () => api.previewHit(ref),
		enabled: validKind,
		staleTime: 5 * 60_000,
	});
	const sourceName = useSourceName(source);
	const navigate = useNavigate();
	const goBack = useBack();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const [busy, setBusy] = useState<Status | null>(null);
	const data = preview.data && !("error" in preview.data) ? preview.data : null;
	const inLibrary = data?.inLibrary ?? null;

	// Until the details arrive, the page is drawn from the hit it was opened from (if it was). When they
	// do, the page cross-fades to the full one: what's already there stays, the rest fades in.
	const hit = qc.getQueryData<CatalogHit>(hitQueryKey(source, kind, sourceId)) ?? null;
	const [filled, setFilled] = useState(() => !preview.isLoading);
	// The page mounts inside the page change's own transition; details that land before it's over
	// wait for it (a cross-fade started sooner would be applied at once instead).
	const mountedAt = useRef(performance.now());
	useEffect(() => {
		if (filled || preview.isLoading) return;
		const t = setTimeout(() => swap(() => setFilled(true)), Math.max(0, mountedAt.current + PAGE_CHANGE_MS - performance.now()));
		return () => clearTimeout(t);
	}, [filled, preview.isLoading]);

	// The cover's name: the catalogue page's, until an add turns this into the work's own page.
	const [vtName, setVtName] = useState(() => hitVtName(source, sourceId));

	const add = async (status: Status) => {
		if (busy) return;
		setBusy(status);
		try {
			const r = await api.addFromHit({ ...ref, status });
			if (!r.ok) return toast(r.error, "error");
			refresh();
			toast(`Added ${data?.work.title ?? hit?.title ?? "it"} to ${STATUS_LABEL[status]}.`);
			if (status === "completed") requestRatingFocus();
			// The same work stays on screen, so this isn't a page change: the cover takes the work page's
			// name and stays put, the page turns into the work page in place (a reflow keeps it still),
			// and the router's own page animation is off.
			flushSync(() => setVtName(`cv-${r.workId}`));
			await viewTransition(async () => {
				await navigate({ to: "/work/$workId", params: { workId: r.workId }, replace: true, viewTransition: false });
			}, "reflow");
			// Browse, Pick and this page's cache say "in your library" from now on (after the change, so
			// this page doesn't redraw itself first).
			markInLibrary(qc, ref, { workId: r.workId, entryId: r.entryId });
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), "error");
		} finally {
			setBusy(null);
		}
	};
	const open = (workId: string) => navigate({ to: "/work/$workId", params: { workId }, viewTransition: true });

	// Esc goes back; on a hit you already have, ↩ opens yours (the Open button below).
	useKeys((e) => {
		if (e.key === "Escape") {
			e.preventDefault();
			return goBack();
		}
		if (e.key === "Enter" && inLibrary) open(inLibrary.workId);
	});

	if (!validKind) return <p className="page text-text-2">That link doesn't point at a known kind of work.</p>;

	const actions = inLibrary ? (
		<div className="mt-6 flex max-w-[720px] flex-wrap items-center gap-3 border-y border-line py-3.5">
			<span className="text-accent">✓</span>
			<span className="text-text-2">In your library</span>
			<button type="button" className="btn-primary ml-auto" onClick={() => open(inLibrary.workId)}>
				Open
			</button>
		</div>
	) : (
		<AddRow busy={busy} onAdd={add} />
	);
	const chrome = (title: string) => <PageChrome title={<span className="tb-late">{title}</span>} />;

	// Drawn from the hit: its cover and title, and the add buttons (adding needs nothing more).
	if (hit && (!filled || !data)) {
		const img = qc.getQueryData<{ src: string | null }>(["img", hit.thumbUrl ?? hit.coverUrl]);
		const error = filled ? (preview.data && "error" in preview.data ? preview.data.error : preview.error ? String(preview.error) : "Nothing came back.") : null;
		return (
			<div data-swap className="grid min-h-full">
				<DetailLayout work={workFromHit(hit, img?.src ?? null)} vtName={vtName}>
					{chrome(hit.title)}
					<HeroHead work={workFromHit(hit, null)} />
					{actions}
					{error && (
						<p className="mt-4 max-w-[560px] text-text-2">
							{sourceName} didn't send the details: {error}
						</p>
					)}
				</DetailLayout>
			</div>
		);
	}

	// Opened without a hit (a link): nothing to draw from yet.
	if (preview.isLoading) return <p className="page text-text-3">Loading from {sourceName}…</p>;

	if (!data) {
		// The details didn't load; adding still works from the search hit's own fields.
		const error = preview.data && "error" in preview.data ? preview.data.error : preview.error ? String(preview.error) : "Nothing came back.";
		return (
			<div className="page">
				<div className="eyebrow">{kindLabel(ref.kind)}</div>
				<h1 className="serif mt-1.5 text-[28px] font-semibold">Couldn't load the details</h1>
				<p className="mt-2 max-w-[560px] text-[13px] text-text-2">
					{sourceName} said: {error}
				</p>
				{actions}
				<button type="button" className="btn-ghost -ml-2 mt-4" onClick={goBack}>
					Go Back
				</button>
			</div>
		);
	}

	return (
		// data-swap: the region that cross-fades in when the details replace the page drawn from the hit.
		<div data-swap className="grid min-h-full">
			<DetailLayout work={data.work} vtName={vtName}>
				{chrome(data.work.title)}
				<HeroHead work={data.work} />
				{actions}
				<HeroAbout work={data.work} where />
				<CatalogueMoreFrom creators={data.work.creators.map((c) => c.name)} excludeWorkId={inLibrary?.workId ?? null} />
				<WorkSections work={data.work} />
			</DetailLayout>
		</div>
	);
}
