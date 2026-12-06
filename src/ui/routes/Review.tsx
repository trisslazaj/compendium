// Review: every import line Compendium wasn't sure about, from every import, in one place.
// One click decides a line and adds it to the library straight away; Re-match searches again
// (useful after adding a key in Settings).
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ImportChoice, ImportOrigin, ReviewItemView } from "../../shared/rpc";
import { api } from "../rpc";
import { SourcePicker } from "../components/FindOnSources";
import { PageChrome } from "../components/Shell";
import { plural } from "../lib/format";
import { useRefreshLibrary } from "../lib/mutations";
import { useUiActions } from "../state";
import { Candidates, ParsedLine } from "./Import";

const ORIGIN_LABEL: Record<ImportOrigin, string> = { compendium: "COMPENDIUM note", letterboxd: "Letterboxd", backloggd: "Backloggd" };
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
		<div className="page">
			<PageChrome
				title="Review"
				subtitle={items.length ? `${items.length} to review` : undefined}
				tools={
					items.length > 0 ? (
						<button
							type="button"
							className="btn"
							disabled={rematch.isPending || searching > 0}
							onClick={() => rematch.mutate(undefined)}
							title="Search the sources again for every line here, with the keys you have now"
						>
							{searching > 0 ? `Searching… ${items.length - searching}/${items.length}` : "Re-match All"}
						</button>
					) : undefined
				}
			/>
			{q.isLoading ? null : items.length === 0 ? (
				<div className="empty">
					<b>Nothing to review</b>
					Lines from an import that need your call show up here.
				</div>
			) : (
				<div className="measure">
					{sessions.map((s) => (
						<section key={s.id} className="mb-8">
							{sessions.length > 1 && (
								<h2 className="eyebrow mb-1">
									{ORIGIN_LABEL[s.origin]} · {plural(s.items.length, "line")}
								</h2>
							)}
							<div className="divide-y divide-line">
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
				</div>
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

/** One line, between hairlines: what it says, the covers to pick from, Skip, and the rest under ⋯. */
function ReviewRow(p: { item: ReviewItemView; onChoose: (c: ImportChoice) => void; onSearch: () => void; onRematch: () => void }) {
	const { item } = p;
	return (
		<div className="py-4 first:pt-1">
			<ParsedLine item={item} />
			{item.searching ? (
				<p className="mt-3 animate-pulse text-[13px] text-text-3">Searching the sources…</p>
			) : (
				<Candidates
					item={item}
					onChoose={p.onChoose}
					more={[
						{ label: "Search…", run: p.onSearch },
						{ label: "Re-match", run: p.onRematch },
					]}
				/>
			)}
		</div>
	);
}
