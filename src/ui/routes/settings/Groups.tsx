import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../rpc";
import type { Kind, MediumGroup } from "../../../shared/rpc";
import { kindLabel, libraryMetaQuery, useKinds } from "../../lib/kinds";
import { ConfirmDialog, Dialog, Menu } from "../../components/Dialog";
import { closeOverlay } from "../../lib/motion";
import { Fold, FoldError, FoldHint, idFromName, InlineField, ROW, useSaveSetting } from "./parts";

// Medium groups: the Library chips, Tiers rows, Stats, Browse tabs and the palette's Tab scopes.
// Each change saves at once, like System Settings. A kind moves (never copies) from one group to
// another, so it can only ever be in one; kinds in no group show under "Other".

/** The trailing group getLibraryMeta adds for ungrouped kinds. It's made on the fly and never saved. */
const OTHER_ID = "_other";

const listOf = (kinds: Kind[]) => kinds.map(kindLabel).join(", ");

export function MediumGroups() {
	const meta = useQuery(libraryMetaQuery);
	const registry = useKinds();
	const save = useSaveSetting();
	const [error, setError] = useState<string | null>(null);
	const [note, setNote] = useState<string | null>(null);
	const [adding, setAdding] = useState(false);
	const [removing, setRemoving] = useState<MediumGroup | null>(null);

	const groups = (meta.data?.groups ?? []).filter((g) => g.id !== OTHER_ID);
	const grouped = new Set(groups.flatMap((g) => g.kinds));
	const loose = registry.all.filter((k) => !grouped.has(k.id)).map((k) => k.id);

	const commit = async (next: MediumGroup[], done?: string) => {
		const err = await save(() => api.saveMediumGroups({ groups: next }));
		setError(err);
		setNote(err ? null : (done ?? null));
		return err;
	};

	/** Takes kinds out of every group. A group left with none goes too (the core refuses empty groups), and the note says so. */
	const without = (moving: Kind[]) => {
		const rest: MediumGroup[] = [];
		const emptied: string[] = [];
		for (const g of groups) {
			const kinds = g.kinds.filter((k) => !moving.includes(k));
			if (kinds.length) rest.push({ ...g, kinds });
			else emptied.push(g.name);
		}
		const note = emptied.length ? `${emptied.join(" and ")} had nothing left, so ${emptied.length > 1 ? "they were" : "it was"} removed.` : undefined;
		return { rest, note };
	};

	const moveKind = (kind: Kind, to: string | null) => {
		const { rest, note } = without([kind]);
		void commit(
			rest.map((g) => (g.id === to ? { ...g, kinds: [...g.kinds, kind] } : g)),
			note,
		);
	};

	const reorder = (i: number, by: -1 | 1) => {
		const next = [...groups];
		const [g] = next.splice(i, 1);
		next.splice(i + by, 0, g!);
		void commit(next);
	};

	return (
		<Fold label="Medium Groups" count={groups.length}>
			<FoldHint>Click a kind to move it.</FoldHint>
			<div>
				{groups.map((g, i) => (
					<div key={g.id} className={ROW}>
						<InlineField
							value={g.name}
							onCommit={(name) => commit(groups.map((x) => (x.id === g.id ? { ...x, name } : x)))}
							maxLength={40}
							aria-label="Group name"
							className="w-[150px] shrink-0"
						/>
						<span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
							{g.kinds.map((k) => (
								<KindChip key={k} kind={k} current={g.id} groups={groups} onMove={moveKind} />
							))}
						</span>
						<span className="flex shrink-0 items-center">
							<button type="button" className="icon-btn" title="Move up" aria-label={`Move ${g.name} up`} disabled={i === 0} onClick={() => reorder(i, -1)}>
								<Chevron up />
							</button>
							<button type="button" className="icon-btn" title="Move down" aria-label={`Move ${g.name} down`} disabled={i === groups.length - 1} onClick={() => reorder(i, 1)}>
								<Chevron />
							</button>
							<button
								type="button"
								className="icon-btn hover:!text-danger"
								title="Remove group"
								aria-label={`Remove ${g.name}`}
								disabled={groups.length === 1}
								onClick={() => setRemoving(g)}
							>
								<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
									<path d="M4 8h8" />
								</svg>
							</button>
						</span>
					</div>
				))}
				{loose.length > 0 && (
					<div className={ROW}>
						<span className="w-[150px] shrink-0 pl-[9px] text-text-3">Other</span>
						<span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
							{loose.map((k) => (
								<KindChip key={k} kind={k} current={null} groups={groups} onMove={moveKind} />
							))}
						</span>
					</div>
				)}
				<div className={`${ROW} justify-end`}>
					<button type="button" className="btn" onClick={() => setAdding(true)}>
						Add Group…
					</button>
				</div>
			</div>
			{error && <FoldError>{error}</FoldError>}
			{note && <p className="border-t border-line px-3.5 py-2 text-[12px] text-text-3">{note}</p>}

			{adding && (
				<AddGroupDialog
					groups={groups}
					onAdd={(name, kinds) => {
						const { rest, note } = without(kinds);
						const id = idFromName(name, new Set(groups.map((g) => g.id)), "group");
						return commit([...rest, { id, name, kinds }], note);
					}}
					onClose={() => setAdding(false)}
				/>
			)}
			{removing && (
				<ConfirmDialog
					title={`Remove ${removing.name}?`}
					body={`${listOf(removing.kinds)} will show under Other until you move ${removing.kinds.length > 1 ? "them" : "it"} into a group.`}
					confirm="Remove"
					onConfirm={() => void commit(groups.filter((g) => g.id !== removing.id))}
					onClose={() => setRemoving(null)}
				/>
			)}
		</Fold>
	);
}

/** A kind in a group. Clicking it opens a menu of the other groups to move it to. */
function KindChip({ kind, current, groups, onMove }: { kind: Kind; current: string | null; groups: MediumGroup[]; onMove: (kind: Kind, to: string | null) => void }) {
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	return (
		<>
			<button
				type="button"
				className="chip hover:bg-fill-2 hover:text-text"
				aria-haspopup="menu"
				aria-expanded={Boolean(anchor)}
				title="Move to another group"
				onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
			>
				{kindLabel(kind)}
			</button>
			{anchor && (
				<Menu
					anchor={anchor}
					items={[...groups.map((g) => ({ label: g.name, value: g.id, on: g.id === current })), "-", { label: "No Group", value: "", on: current === null }]}
					onPick={(to) => {
						if ((to || null) !== current) onMove(kind, to || null);
					}}
					onClose={() => setAnchor(null)}
				/>
			)}
		</>
	);
}

/** A new group needs a name and at least one kind; the kinds you pick move out of their old groups. */
function AddGroupDialog({ groups, onAdd, onClose }: { groups: MediumGroup[]; onAdd: (name: string, kinds: Kind[]) => Promise<string | null>; onClose: () => void }) {
	const registry = useKinds();
	const [name, setName] = useState("");
	const [picked, setPicked] = useState<Kind[]>([]);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const groupOf = (k: Kind) => groups.find((g) => g.kinds.includes(k))?.name;

	const submit = async () => {
		if (!name.trim()) return setError("Give the group a name.");
		if (!picked.length) return setError("Pick at least one kind for it.");
		setBusy(true);
		const err = await onAdd(name.trim(), picked);
		setBusy(false);
		if (err) return setError(err);
		onClose();
	};

	return (
		<Dialog
			title="Add a Group"
			onClose={onClose}
			width={440}
			holdEdits
			footer={
				<>
					<button type="button" className="btn" onClick={() => closeOverlay(onClose)}>
						Cancel
					</button>
					<button type="button" className="btn-primary" disabled={busy} onClick={() => void submit()}>
						{busy ? "Adding…" : "Add Group"}
					</button>
				</>
			}
		>
			<input
				className="field w-full"
				aria-label="Group name"
				placeholder="Name, like Tabletop"
				value={name}
				maxLength={40}
				onChange={(e) => setName(e.target.value)}
				onKeyDown={(e) => e.key === "Enter" && void submit()}
			/>
			<p className="mb-1.5 mt-3.5 text-[12px] font-semibold text-text-2">Kinds in it</p>
			<div className="-mx-1 max-h-[38vh] overflow-y-auto">
				{registry.all.map((k) => (
					<label key={k.id} className="flex items-center gap-2.5 rounded-md px-1 py-[3px] hover:bg-fill">
						<input
							type="checkbox"
							className="accent-[var(--color-accent)]"
							checked={picked.includes(k.id)}
							onChange={(e) => setPicked((p) => (e.target.checked ? [...p, k.id] : p.filter((x) => x !== k.id)))}
						/>
						<span className="flex-1">{k.label}</span>
						<span className="text-[11.5px] text-text-3">{groupOf(k.id) ?? "Other"}</span>
					</label>
				))}
			</div>
			{error && <p className="mt-3 text-[12.5px] text-danger">{error}</p>}
		</Dialog>
	);
}

const Chevron = ({ up }: { up?: boolean }) => (
	<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
		<path d={up ? "m4 10 4-4 4 4" : "m4 6 4 4 4-4"} />
	</svg>
);
