// Review: every import line Compendium wasn't sure about, from every import, in one place.
// One click decides a line and adds it to the library straight away; Re-match searches again
// (useful after adding a key in Settings).
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ImportChoice, ImportOrigin, ReviewItemView } from "../../shared/rpc";
import { api } from "../rpc";
import { SourcePicker } from "../components/FindOnSources";
import { plural } from "../lib/format";
import { useRefreshLibrary } from "../lib/mutations";
import { useUiActions } from "../state";
import { Candidates, ParsedLine } from "./Import";

const ORIGIN_LABEL: Record<ImportOrigin, string> = { compendium: "COMPENDIUM note", letterboxd: "Letterboxd", backloggd: "Backloggd" };
const rise = "animate-[rise-in_300ms_cubic-bezier(.2,.8,.2,1)_both]";
type Data = { items: ReviewItemView[] };

export function ReviewPage() {
	const qc = useQueryClient();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const [searchFor, setSearchFor] = useState<ReviewItemView | null>(null);
	const q = useQuery({
		queryKey: ["review"],
		queryFn: () => api.listReview({}),
		// Poll while sources are being searched, so lines settle in as they're matched.
		refetchInterval: (query) => (query.state.data?.items.some((i) => i.searching) ? 1000 : false),
	});
	const items = q.data?.items ?? [];
	const searching = items.filter((i) => i.searching).length;

	const drop = (itemId: string) => qc.setQueryData<Data>(["review"], (d) => (d ? { items: d.items.filter((i) => i.id !== itemId) } : d));
	const decide = useMutation({
		mutationFn: (v: { item: ReviewItemView; choice: ImportChoice; label: string }) => api.decideReviewItem({ itemId: v.item.id, choice: v.choice }),
		// The line leaves the list straight away; adding it happens behind the scenes.
		onMutate: (v) => drop(v.item.id),
		onSuccess: (r, v) => {
			if (!r.ok) return toast(`${v.item.title}: ${r.error}`, "error");
			if (!("skip" in v.choice)) toast(`Added ${v.label} to your library.`);
			refresh();
		},
		onError: (e) => toast(String(e), "error"),
		onSettled: () => qc.invalidateQueries({ queryKey: ["review"] }),
	});
	const rematch = useMutation({
		mutationFn: (itemIds?: string[]) => api.rematchReview(itemIds ? { itemIds } : {}),
		onSuccess: (r) => {
			if (!r.ok) return toast(r.error, "error");
			toast(r.count ? `Searching the sources again for ${plural(r.count, "line")}. Clear matches go straight into your library.` : "Nothing to re-match.");
			qc.invalidateQueries({ queryKey: ["review"] });
		},
		onError: (e) => toast(String(e), "error"),
	});
	// Re-matched lines that matched clearly were added: the library changed too.
	const wasSearching = useRef(0);
	useEffect(() => {
		if (wasSearching.current > 0 && searching === 0) refresh();
		wasSearching.current = searching;
	}, [searching, refresh]);

	const choose = (item: ReviewItemView, choice: ImportChoice) => {
		const hit = "hit" in choice ? item.candidates.find((c) => c.source === choice.hit.source && c.sourceId === choice.hit.sourceId) : null;
		decide.mutate({ item, choice, label: hit?.title ?? item.title });
	};

	// One heading per import, in case there's more than one.
	const sessions: { id: string; origin: ImportOrigin; items: ReviewItemView[] }[] = [];
	for (const item of items) {
		const last = sessions.at(-1);
		if (last?.id === item.sessionId) last.items.push(item);
		else sessions.push({ id: item.sessionId, origin: item.origin, items: [item] });
	}

	return (
		<div className="max-w-[920px] px-9 pb-20 pt-7">
			<div className="flex items-end gap-4">
				<div className="min-w-0 flex-1">
					<h1 className="serif text-[28px] font-semibold leading-tight">Review</h1>
					<p className="mt-1 text-[12.5px] text-text-2">
						Imported lines Compendium wasn't sure about. Pick the right one and it goes straight into your library.
					</p>
				</div>
				{items.length > 0 && (
					<button
						type="button"
						className="btn"
						disabled={rematch.isPending || searching > 0}
						onClick={() => rematch.mutate(undefined)}
						title="Search the sources again for every line here, with the keys you have now"
					>
						{searching > 0 ? `Searching… ${items.length - searching}/${items.length}` : "Re-match All"}
					</button>
				)}
			</div>

			{q.isLoading ? (
				<p className="mt-8 text-text-3">Loading…</p>
			) : items.length === 0 ? (
				<div className={`mt-16 text-center ${rise}`}>
					<p className="serif text-[20px] text-text">Nothing to review.</p>
					<p className="mt-1 text-[12.5px] text-text-2">
						Lines from an <Link to="/import" className="text-accent">import</Link> that need your call show up here.
					</p>
				</div>
			) : (
				<>
					<p className="mt-5 text-[12px] text-text-3">{plural(items.length, "line")}</p>
					{sessions.map((s) => (
						<section key={s.id} className="mt-5">
							{sessions.length > 1 && (
								<h2 className="mb-2 text-[11.5px] font-semibold uppercase tracking-wide text-text-3">
									{ORIGIN_LABEL[s.origin]} · {plural(s.items.length, "line")}
								</h2>
							)}
							<div className="flex flex-col gap-3">
								{s.items.map((item) => (
									<ReviewRow
										key={item.id}
										item={item}
										onChoose={(c) => choose(item, c)}
										onSearch={() => setSearchFor(item)}
										onRematch={() => rematch.mutate([item.id])}
									/>
								))}
							</div>
						</section>
					))}
				</>
			)}

			{searchFor && (
				<SourcePicker
					title="Search Sources"
					intro={`Find the right title for “${searchFor.raw.trim()}”. Picking one adds it to your library with what the line says.`}
					query={searchFor.title}
					kind={searchFor.kind}
					busyLabel="Adding…"
					onClose={() => setSearchFor(null)}
					onPick={async (hit) => {
						const r = await api.decideReviewItem({ itemId: searchFor.id, choice: { hit: { source: hit.source, sourceId: hit.sourceId, kind: hit.kind } } });
						if (!r.ok) return r.error;
						drop(searchFor.id);
						toast(`Added ${hit.title} to your library.`);
						refresh();
						qc.invalidateQueries({ queryKey: ["review"] });
						return null;
					}}
				/>
			)}
		</div>
	);
}

function ReviewRow(p: { item: ReviewItemView; onChoose: (c: ImportChoice) => void; onSearch: () => void; onRematch: () => void }) {
	const { item } = p;
	return (
		<div className={`rounded-lg border border-line px-4 py-3 ${rise}`}>
			<ParsedLine item={item} />
			{item.searching ? (
				<p className="mt-3 animate-pulse text-[12.5px] text-text-3">Searching the sources…</p>
			) : (
				<Candidates
					item={item}
					onChoose={p.onChoose}
					extra={
						<>
							<button type="button" className="btn" onClick={p.onSearch}>
								Search…
							</button>
							<button type="button" className="btn" onClick={p.onRematch} title="Search the sources again for this line">
								Re-match
							</button>
						</>
					}
				/>
			)}
		</div>
	);
}
