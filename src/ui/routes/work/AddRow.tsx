import type { Status } from "../../../shared/rpc";

// What sits in place of the entry row when a work isn't in your library: the catalogue page for a
// Browse or palette hit, and the work page for a stored work (one you linked, say).

export function AddRow({ busy, onAdd }: { busy: Status | null; onAdd: (status: Status) => void }) {
	return (
		<div className="mt-6 flex max-w-[720px] flex-wrap items-center gap-2.5 border-y border-line py-3.5">
			<span className="mr-1 text-text-2">Not in your library</span>
			<button type="button" className="btn-primary" disabled={busy !== null} onClick={() => onAdd("backlog")}>
				{busy === "backlog" ? "Adding…" : "Add to Backlog"}
			</button>
			<button type="button" className="btn" disabled={busy !== null} onClick={() => onAdd("in_progress")}>
				{busy === "in_progress" ? "Adding…" : "Start Now"}
			</button>
			<button type="button" className="btn" disabled={busy !== null} onClick={() => onAdd("completed")}>
				{busy === "completed" ? "Adding…" : "Mark Completed"}
			</button>
		</div>
	);
}
