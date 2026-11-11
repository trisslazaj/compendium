import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SeriesView } from "../../../shared/rpc";
import { api } from "../../rpc";
import { useUiActions } from "../../state";
import { Dialog } from "../../components/Dialog";
import { relationsKey } from "./Related";

// Making a series by hand (spec: series are "from Hardcover, or made by you"): put this work in a
// series at a number, move it to another number, or take it out. Typing a new name makes the series.

export function SeriesDialog({ workId, title, current, onClose }: { workId: string; title: string; current: SeriesView[]; onClose: () => void }) {
	const qc = useQueryClient();
	const { toast } = useUiActions();
	const all = useQuery({ queryKey: ["series"], queryFn: () => api.listSeries({}) });
	const [name, setName] = useState(current.length === 1 ? current[0]!.name : "");
	const [number, setNumber] = useState(() => {
		const pos = current.length === 1 ? current[0]!.members.find((m) => m.workId === workId)?.position : null;
		return pos != null ? String(pos) : "";
	});
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const changed = () => {
		void qc.invalidateQueries({ queryKey: relationsKey(workId) });
		void qc.invalidateQueries({ queryKey: ["series"] });
	};

	const save = async () => {
		const n = name.trim();
		if (!n) return setError("Give the series a name.");
		const position = number.trim() === "" ? null : Number(number);
		if (position !== null && (!Number.isFinite(position) || position < 0)) return setError("The number is a position like 1, 2 or 1.5.");
		// An existing series with that name is picked by id: the one this work is in, then one of yours.
		const same = (all.data ?? []).filter((s) => s.name.toLowerCase() === n.toLowerCase());
		const pick = same.find((s) => current.some((c) => c.id === s.id)) ?? same.find((s) => s.mine) ?? same[0];
		setBusy(true);
		try {
			const r = await api.addToSeries({ workId, series: pick ? { id: pick.id } : { name: n }, position });
			if (!r.ok) return setError(r.error);
			changed();
			toast(`${title} is in ${pick?.name ?? n}${position !== null ? ` at ${position}` : ""}.`);
			onClose();
		} finally {
			setBusy(false);
		}
	};

	const remove = async (s: SeriesView) => {
		const r = await api.removeFromSeries({ workId, seriesId: s.id });
		if (!r.ok) return toast(r.error, "error");
		changed();
		toast(`Took ${title} out of ${s.name}.`);
		onClose();
	};

	return (
		<Dialog title={current.length ? "Series" : "Add to Series"} onClose={onClose} width={420}>
			<form
				className="flex flex-col gap-3 text-[13px]"
				onSubmit={(e) => {
					e.preventDefault();
					void save();
				}}
			>
				{current.length > 0 && (
					<div className="text-[12.5px]">
						{current.map((s) => {
							const pos = s.members.find((m) => m.workId === workId)?.position;
							return (
								<div key={s.id} className="flex items-center gap-2 border-line py-1.5 [&+&]:border-t">
									<span className="min-w-0 flex-1 truncate">
										In <span className="font-medium">{s.name}</span>
										{pos != null && <span className="text-text-2"> at {pos}</span>}
									</span>
									<button type="button" className="btn-ghost -mr-2 !text-[12px]" onClick={() => remove(s)}>
										Remove
									</button>
								</div>
							);
						})}
					</div>
				)}
				<div className="flex items-end gap-2.5">
					<label className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] text-text-2">
						Series
						<input
							className="field"
							list="series-names"
							value={name}
							placeholder="Red Rising"
							data-autofocus
							onChange={(e) => (setName(e.target.value), setError(null))}
						/>
					</label>
					<label className="flex w-[76px] flex-col gap-1 text-[12px] text-text-2">
						Number
						<input className="field text-center" inputMode="decimal" value={number} placeholder="1" onChange={(e) => (setNumber(e.target.value), setError(null))} />
					</label>
				</div>
				<datalist id="series-names">
					{(all.data ?? []).map((s) => (
						<option key={s.id} value={s.name} />
					))}
				</datalist>
				<p className="text-[12px] text-text-3">The number sets the reading order. A name you haven't used yet makes a new series.</p>
				{error && <p className="text-[12px] text-danger">{error}</p>}
				{/* Inside the form (as in WorkForm), so ↩ in a field submits. */}
				<div className="-mx-5 -mb-5 mt-1 flex justify-end gap-2 border-t border-line px-5 py-3">
					<button type="button" className="btn" onClick={onClose}>
						Cancel
					</button>
					<button type="submit" className="btn-primary" disabled={busy}>
						{current.length ? "Save" : "Add"}
					</button>
				</div>
			</form>
		</Dialog>
	);
}
