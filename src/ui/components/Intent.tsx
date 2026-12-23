import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { EntryCard, IntentChange, LibraryQuery } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { useRefreshLibrary } from "../lib/mutations";
import { openThread } from "./Thread";

const all: LibraryQuery = { status: "all", group: null, kind: null, q: "", sort: "updated" };
export function useCollection() {
	return useQuery({ queryKey: ["library", all], queryFn: () => api.listLibrary(all) });
}

export function useIntent() {
	const { toast, notify } = useUiActions();
	const refresh = useRefreshLibrary();
	const [busy, setBusy] = useState(false);
	async function change(p: IntentChange) {
		setBusy(true);
		try {
			const result = await api.changeIntent(p);
			if (!result.ok) throw new Error(result.error);
			refresh();
			return result;
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), "error");
			return null;
		} finally {
			setBusy(false);
		}
	}
	/** Puts a work on the Backlog's board, or takes it off. Undo puts the board back as it was. */
	async function plan(card: EntryCard, on: boolean) {
		const result = await change({ action: "plan", workId: card.workId, on });
		if (!result) return;
		const { undo } = result;
		notify(on ? "Added to your plan" : "Taken off your plan", undo && { action: { label: "Undo", run: () => void api.changeBoard(undo).then(refresh) } });
	}
	return { change, plan, busy };
}

/** On a work's page and in Quick Look: its place on your plan, and why you saved it (a regular Commonplace note). */
function Intent({ card, compact = false }: { card: EntryCard; compact?: boolean }) {
	const [draft, setDraft] = useState<string | null>(null);
	const { plan, busy, change } = useIntent();
	const save = async () => {
		if (draft?.trim() && !busy && (await change({ action: "reason", workId: card.workId, body: draft }))) setDraft(null);
	};
	if (draft !== null)
		return (
			<div className="intent">
				<textarea
					autoFocus
					rows={2}
					maxLength={50000}
					value={draft}
					placeholder="What made you save it?"
					aria-label="Why I saved it"
					onChange={(e) => setDraft(e.target.value)}
					onKeyDown={(e) => {
						e.stopPropagation();
						if (e.key === "Escape") setDraft(null);
						if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
							e.preventDefault();
							void save();
						}
					}}
				/>
				<div className="intent-actions">
					<button className="btn-primary" disabled={!draft.trim() || busy} onClick={() => void save()}>
						Save
					</button>
					<button className="btn" onClick={() => setDraft(null)}>
						Cancel
					</button>
				</div>
			</div>
		);
	return (
		<div className="intent">
			{card.reason && (
				<p className="intent-words serif" title={card.reason}>
					{card.reason}
				</p>
			)}
			<div className="intent-actions">
				{card.status === "backlog" && (
					<>
						<button className={card.plan ? "intent-link" : "btn-primary"} disabled={busy} onClick={() => void plan(card, !card.plan)}>
							{card.plan ? "Take off your plan" : "Add to plan"}
						</button>
						{card.plan && !compact && (
							<Link className="intent-link" to="/backlog" search={{ show: card.workId }}>
								Show on the board
							</Link>
						)}
						<button className="intent-link" onClick={() => setDraft(card.reason ?? "")}>
							{card.reason ? "Edit reason" : "Add reason"}
						</button>
					</>
				)}
				{card.reasonId && (
					<button className="intent-link thread-link" onClick={() => openThread(card.reasonId!)}>
						Follow thread ↗
					</button>
				)}
			</div>
		</div>
	);
}

export function WorkIntent({ workId, compact = false }: { workId: string; compact?: boolean }) {
	const library = useCollection();
	const card = library.data?.cards.find((c) => c.workId === workId);
	if (!card || (!card.reasonId && card.status !== "backlog")) return null;
	return <Intent key={workId} card={card} compact={compact} />;
}
