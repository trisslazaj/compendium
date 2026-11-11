import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { isBuiltinKind } from "../../shared/kinds";
import type { BuiltinKind, HitRef, SourceId, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { requestWorkFocus, useUiActions } from "../state";
import { useKeys } from "../lib/keys";
import { useRefreshLibrary } from "../lib/mutations";
import { STATUS_LABEL } from "../lib/format";
import { kindLabel } from "../lib/kinds";
import { DetailLayout, Hero, useBack, useSourceName, WorkSections } from "./Work";

/**
 * view-transition-name for a hit's cover, so a Browse or palette cover can morph into this page.
 * Names must be CSS identifiers, and source ids can hold any character.
 */
export function hitVtName(source: string, sourceId: string): string {
	return `cv-${source}-${sourceId}`.replace(/[^a-zA-Z0-9_-]/g, "-");
}

const ADD_KEYS: Record<string, Status> = { b: "backlog", s: "in_progress", c: "completed" };

/** A Browse or palette hit (/c/$source/$kind/$sourceId): the work page, with add buttons in place of the entry row. */
export function CataloguePage() {
	const { source, kind, sourceId } = useParams({ from: "/c/$source/$kind/$sourceId" });
	// Hits come from sources, so only a built-in kind makes a valid link.
	const validKind = isBuiltinKind(kind);
	const ref: HitRef = { source: source as SourceId, kind: kind as BuiltinKind, sourceId };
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

	const add = async (status: Status) => {
		if (busy) return;
		setBusy(status);
		try {
			const r = await api.addFromHit({ ...ref, status });
			if (!r.ok) return toast(r.error, "error");
			refresh();
			toast(`Added ${data?.work.title ?? "it"} to ${STATUS_LABEL[status]}.`);
			if (status === "completed") requestWorkFocus("rating");
			navigate({ to: "/work/$workId", params: { workId: r.workId }, replace: true, viewTransition: true });
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), "error");
		} finally {
			setBusy(null);
		}
	};
	const open = (workId: string) => navigate({ to: "/work/$workId", params: { workId }, viewTransition: true });

	useKeys((e) => {
		if (e.key === "Escape") {
			e.preventDefault();
			return goBack();
		}
		const status = ADD_KEYS[e.key];
		if (status && validKind && !inLibrary && !preview.isLoading) {
			e.preventDefault();
			void add(status);
		}
		if (e.key === "Enter" && inLibrary) open(inLibrary.workId);
	});

	if (!validKind) return <p className="px-7 py-6 text-text-2">That link doesn't point at a known kind of work.</p>;
	if (preview.isLoading) return <p className="px-7 py-6 text-text-3">Loading from {sourceName}…</p>;

	const actions = inLibrary ? (
		<div className="mt-6 flex max-w-[720px] flex-wrap items-center gap-3 border-y border-line py-3.5">
			<span className="text-accent">✓</span>
			<span className="text-text-2">In your library</span>
			<button type="button" className="btn-primary ml-auto" onClick={() => open(inLibrary.workId)}>
				Open
			</button>
		</div>
	) : (
		<div className="mt-6 flex max-w-[720px] flex-wrap items-center gap-2.5 border-y border-line py-3.5">
			<span className="mr-1 text-text-2">Not in your library</span>
			<button type="button" className="btn-primary" disabled={busy !== null} onClick={() => add("backlog")} title="b">
				{busy === "backlog" ? "Adding…" : "Add to Backlog"}
			</button>
			<button type="button" className="btn" disabled={busy !== null} onClick={() => add("in_progress")} title="s">
				{busy === "in_progress" ? "Adding…" : "Start Now"}
			</button>
			<button type="button" className="btn" disabled={busy !== null} onClick={() => add("completed")} title="c">
				{busy === "completed" ? "Adding…" : "Mark Completed"}
			</button>
			<span className="ml-auto text-[11.5px] text-text-3">b s c</span>
		</div>
	);

	if (!data) {
		// The details didn't load; adding still works from the search hit's own fields.
		const error = preview.data && "error" in preview.data ? preview.data.error : preview.error ? String(preview.error) : "Nothing came back.";
		return (
			<div className="px-9 pt-8">
				<div className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-text-2">{kindLabel(ref.kind)}</div>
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
		<DetailLayout work={data.work} vtName={hitVtName(source, sourceId)}>
			<Hero work={data.work} />
			{actions}
			<WorkSections work={data.work} />
		</DetailLayout>
	);
}
