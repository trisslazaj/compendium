import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../rpc";
import type { CoverShape, CustomKind, Unit } from "../../../shared/rpc";
import { plural, UNIT_LABEL, UNIT_PLURAL } from "../../lib/format";
import { ConfirmDialog, Dialog } from "../../components/Dialog";
import { ErrorText, Group, GroupRow, Heading, idFromName, ROW, useSaveSetting } from "./parts";

// Media kinds: the 12 built-in ones (fixed), and kinds you add yourself. A custom kind's id is made
// from its name when you add it and never changes after, because works store it.

const UNITS: Unit[] = ["episode", "chapter", "volume", "page", "track", "none"];

export function MediaKinds() {
	const kinds = useQuery({ queryKey: ["kinds"], queryFn: () => api.listKinds({}) });
	const save = useSaveSetting();
	const [editing, setEditing] = useState<CustomKind | "new" | null>(null);
	const [removing, setRemoving] = useState<CustomKind | null>(null);
	const [error, setError] = useState<string | null>(null);
	const builtins = kinds.data?.kinds.filter((k) => k.builtin) ?? [];
	const custom = kinds.data?.custom ?? [];
	const used = (id: string) => kinds.data?.works[id] ?? 0;

	/** Saves the whole custom list; the core refuses to drop a kind your library still uses. */
	const saveList = (list: CustomKind[]) => save(() => api.saveCustomKinds({ kinds: list }));

	return (
		<>
			<Heading hint="No source searches the kinds you add, so their works are added by hand.">Media Kinds</Heading>
			<Group>
				<GroupRow label="Built-in">
					<span className="text-text-2">{builtins.map((k) => k.label).join(", ")}</span>
				</GroupRow>
				{custom.map((k) => (
					<GroupRow key={k.id} label={<span className="text-text">{k.name}</span>}>
						<span className="min-w-0 flex-1 truncate text-[12px] text-text-3">
							{[k.plural, k.unit === "none" ? "No progress" : `Counts ${UNIT_PLURAL[k.unit]}`, `“${k.verb}”`, used(k.id) ? plural(used(k.id), "work") : null]
								.filter(Boolean)
								.join(" · ")}
						</span>
						<button type="button" className="btn-ghost shrink-0" onClick={() => setEditing(k)}>
							Edit…
						</button>
						<button
							type="button"
							className="btn-ghost shrink-0 hover:!text-danger disabled:opacity-40 disabled:hover:!text-text-2"
							disabled={used(k.id) > 0}
							title={used(k.id) ? "Move its works to another kind first." : undefined}
							onClick={() => setRemoving(k)}
						>
							Remove
						</button>
					</GroupRow>
				))}
				<div className={`${ROW} justify-end`}>
					<button type="button" className="btn" onClick={() => setEditing("new")}>
						Add Kind…
					</button>
				</div>
			</Group>
			{error && <ErrorText>{error}</ErrorText>}

			{editing && (
				<KindDialog
					kind={editing === "new" ? null : editing}
					custom={custom}
					onSave={async (k) => {
						const list = editing === "new" ? [...custom, k] : custom.map((c) => (c.id === k.id ? k : c));
						return saveList(list);
					}}
					onClose={() => setEditing(null)}
				/>
			)}
			{removing && (
				<ConfirmDialog
					title={`Remove ${removing.name}?`}
					body={`It also leaves its medium group and palette prefix. No work in your library uses it.`}
					confirm="Remove"
					onConfirm={async () => setError(await saveList(custom.filter((c) => c.id !== removing.id)))}
					onClose={() => setRemoving(null)}
				/>
			)}
		</>
	);
}

/** Add a custom kind, or edit one. onSave resolves to an error message, or null once saved. */
function KindDialog({
	kind,
	custom,
	onSave,
	onClose,
}: {
	kind: CustomKind | null;
	custom: CustomKind[];
	onSave: (k: CustomKind) => Promise<string | null>;
	onClose: () => void;
}) {
	const [name, setName] = useState(kind?.name ?? "");
	const [pluralName, setPluralName] = useState(kind?.plural ?? "");
	const [unit, setUnit] = useState<Unit>(kind?.unit ?? "none");
	const [verb, setVerb] = useState(kind?.verb ?? "");
	const [finishVerb, setFinishVerb] = useState(kind?.finishVerb ?? "");
	const [coverShape, setCoverShape] = useState<CoverShape>(kind?.coverShape ?? "portrait");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const trimmed = name.trim();
	// The id is made once, from the name, and shown so it's no surprise later.
	const id = kind?.id ?? idFromName(trimmed, new Set(custom.map((c) => c.id)), "kind");
	const pluralGuess = trimmed && !/s$/i.test(trimmed) ? `${trimmed}s` : trimmed;

	const submit = async () => {
		if (!trimmed) return setError("Give it a name.");
		if (!verb.trim()) return setError("Say what you do with one, like Played or Listened to.");
		setBusy(true);
		setError(null);
		const next: CustomKind = {
			id,
			name: trimmed,
			plural: pluralName.trim() || pluralGuess,
			unit,
			verb: verb.trim(),
			...(finishVerb.trim() ? { finishVerb: finishVerb.trim() } : {}),
			coverShape,
		};
		const err = await onSave(next);
		setBusy(false);
		if (err) return setError(err);
		onClose();
	};

	return (
		<Dialog title={kind ? `Edit ${kind.name}` : "Add a Kind"} onClose={onClose} width={480}>
			<form
				className="flex flex-col gap-3.5"
				onSubmit={(e) => {
					e.preventDefault();
					void submit();
				}}
			>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Name" hint={kind ? `Saved as ${id}, even if renamed` : trimmed ? `Saved as ${id}` : undefined}>
						<input className={input} aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Podcast" maxLength={40} />
					</Field>
					<Field label="Plural">
						<input className={input} aria-label="Plural" value={pluralName} onChange={(e) => setPluralName(e.target.value)} placeholder={pluralGuess || "Podcasts"} maxLength={40} />
					</Field>
				</div>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Diary verb" hint="As in “Listened to Ep. 4”">
						<input className={input} aria-label="Diary verb" value={verb} onChange={(e) => setVerb(e.target.value)} placeholder="Listened to" maxLength={40} />
					</Field>
					<Field label="Finish verb" hint="When you finish one">
						<input className={input} aria-label="Finish verb" value={finishVerb} onChange={(e) => setFinishVerb(e.target.value)} placeholder="Finished" maxLength={40} />
					</Field>
				</div>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Progress in">
						<select className={input} aria-label="Progress in" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
							{UNITS.map((u) => (
								<option key={u} value={u}>
									{UNIT_LABEL[u]}
								</option>
							))}
						</select>
					</Field>
					<Field label="Cover">
						<div className="seg self-start">
							{(["portrait", "square"] as const).map((s) => (
								<button key={s} type="button" aria-pressed={coverShape === s} onClick={() => setCoverShape(s)}>
									{s === "portrait" ? "Portrait" : "Square"}
								</button>
							))}
						</div>
					</Field>
				</div>
				{error && <p className="text-[12.5px] text-danger">{error}</p>}
				<div className="-mx-5 -mb-5 mt-1 flex justify-end gap-2 border-t border-line px-5 py-3">
					<button type="button" onClick={onClose} className="btn">
						Cancel
					</button>
					<button type="submit" disabled={busy} className="btn-primary">
						{busy ? "Saving…" : kind ? "Save" : "Add Kind"}
					</button>
				</div>
			</form>
		</Dialog>
	);
}

const input = "field w-full";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-1">
			<span className="text-[12px] font-semibold text-text-2">{label}</span>
			{children}
			{hint && <span className="text-[11.5px] text-text-3">{hint}</span>}
		</div>
	);
}
