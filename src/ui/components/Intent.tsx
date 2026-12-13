import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { EntryCard, IntentChange, LibraryQuery } from "../../shared/rpc";
import { pathOf } from "../../shared/paths";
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
	async function queue(card: EntryCard, rank: "first" | "last" | number | null, path?: string | null) {
		const workId = card.workId;
		if (await change({ action: "queue", workId, rank, path })) {
			notify(
				rank === "first"
					? "Moved to front"
					: rank === null
						? "Moved to Saved"
						: "Moved to " + pathOf({ ...card, queuePath: path === undefined ? card.queuePath : path }),
				{
					action: { label: "Undo", run: () => void change({ action: "queue", workId, rank: card.queueRank ?? null, path: card.queuePath ?? null }) },
				},
			);
			return true;
		}
		return false;
	}
	return { change, queue, busy };
}

/** Same actions on the shelf, a work and Quick Look. A reason is a regular Commonplace note. */
export function Intent({ card, first = false, onMove, compact = false }: { card: EntryCard; first?: boolean; onMove?: () => void; compact?: boolean }) {
	const [draft, setDraft] = useState<string | null>(null);
	const { queue, busy, change } = useIntent();
	const queued = card.queueRank != null;
	const save = async () => {
		if (draft?.trim() && !busy && (await change({ action: "reason", workId: card.workId, body: draft }))) setDraft(null);
	};
	const move = async (rank: "first" | "last" | null) => {
		if (await queue(card, rank)) onMove?.();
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
						{queued && !first && !compact && (
							<button className="btn" disabled={busy} onClick={() => void move("first")}>
								Move to front
							</button>
						)}
						<button className={queued ? "intent-link" : "btn-primary"} disabled={busy} onClick={() => void move(queued ? null : "last")}>
							{queued ? "Move to Saved" : "Add to queue"}
						</button>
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
	const first =
		card.queueRank != null && !library.data?.cards.some((c) => c.queueRank != null && pathOf(c) === pathOf(card) && c.queueRank < card.queueRank!);
	return <Intent key={workId} card={card} compact={compact} first={first} />;
}
