import { useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../rpc";
import type { AliasRow } from "../../../shared/rpc";
import { Fold, FoldError, FoldHint, InlineField, ROW, useSaveSetting } from "./parts";

/**
 * Abbreviations the import expands before it searches: "JJK S2" is searched as "Jujutsu Kaisen S2".
 * Existing rows save as you leave a field. A new row saves once both halves are filled in.
 */
export function Aliases() {
	const aliases = useQuery({ queryKey: ["aliases"], queryFn: () => api.getAliases({}) });
	const save = useSaveSetting();
	const [error, setError] = useState<string | null>(null);
	const [draft, setDraft] = useState<AliasRow | null>(null);
	const rows = aliases.data ?? [];

	const commit = async (next: AliasRow[]) => {
		const err = await save(() => api.saveAliases({ aliases: next }));
		setError(err);
		return err;
	};
	const edit = (i: number, field: keyof AliasRow) => (text: string) => commit(rows.map((r, j) => (j === i ? { ...r, [field]: text } : r)));

	return (
		<Fold label="Import Abbreviations" count={rows.length}>
			<FoldHint>The import expands these before it searches, so “JJK S2” is searched as “Jujutsu Kaisen S2”.</FoldHint>
			<div>
				{rows.map((r, i) => (
					// Keyed by position, not abbreviation: renaming one mustn't remount the row while you tab to its title.
					<div key={i} className={ROW}>
						<InlineField value={r.short} onCommit={edit(i, "short")} maxLength={40} aria-label="Abbreviation" className="w-[130px] shrink-0" />
						<span className="text-text-3">→</span>
						<InlineField value={r.full} onCommit={edit(i, "full")} maxLength={200} aria-label={`What ${r.short} stands for`} className="flex-1" />
						<RemoveButton label={`Remove ${r.short}`} onClick={() => void commit(rows.filter((_, j) => j !== i))} />
					</div>
				))}
				{!rows.length && !draft && (
					<div className={ROW}>
						<span className="text-text-3">None. The import searches titles as they're written.</span>
					</div>
				)}
				{draft && (
					<NewAlias
						draft={draft}
						onChange={setDraft}
						onSave={async () => {
							const err = await commit([...rows, { short: draft.short.trim(), full: draft.full.trim() }]);
							if (!err) setDraft(null);
						}}
						onCancel={() => setDraft(null)}
					/>
				)}
				<div className={`${ROW} justify-end`}>
					<button type="button" className="btn" disabled={draft !== null} onClick={() => setDraft({ short: "", full: "" })}>
						Add Abbreviation
					</button>
				</div>
			</div>
			{error && <FoldError>{error}</FoldError>}
		</Fold>
	);
}

/** The row being added: saved on ↩ or when focus leaves the row with both halves filled; Esc or leaving it empty drops it. */
function NewAlias({ draft, onChange, onSave, onCancel }: { draft: AliasRow; onChange: (d: AliasRow) => void; onSave: () => void; onCancel: () => void }) {
	const row = useRef<HTMLDivElement>(null);
	const filled = draft.short.trim() !== "" && draft.full.trim() !== "";
	const empty = !draft.short.trim() && !draft.full.trim();
	const keys = (e: KeyboardEvent) => {
		if (e.key === "Enter" && filled) onSave();
		else if (e.key === "Escape") {
			e.preventDefault();
			onCancel();
		}
	};
	return (
		<div
			ref={row}
			className={ROW}
			onBlur={(e) => {
				if (row.current?.contains(e.relatedTarget as Node | null)) return; // still in the row
				if (filled) onSave();
				else if (empty) onCancel();
			}}
		>
			<input
				autoFocus
				className="field w-[130px] shrink-0 !py-1"
				placeholder="JJK"
				aria-label="Abbreviation"
				maxLength={40}
				spellCheck={false}
				value={draft.short}
				onChange={(e) => onChange({ ...draft, short: e.target.value })}
				onKeyDown={keys}
			/>
			<span className="text-text-3">→</span>
			<input
				className="field min-w-0 flex-1 !py-1"
				placeholder="Jujutsu Kaisen"
				aria-label="What it stands for"
				maxLength={200}
				spellCheck={false}
				value={draft.full}
				onChange={(e) => onChange({ ...draft, full: e.target.value })}
				onKeyDown={keys}
			/>
			<RemoveButton label="Cancel" onClick={onCancel} />
		</div>
	);
}

const RemoveButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
	<button type="button" className="icon-btn shrink-0 hover:!text-danger" title={label} aria-label={label} onClick={onClick}>
		<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
			<path d="M4 8h8" />
		</svg>
	</button>
);
