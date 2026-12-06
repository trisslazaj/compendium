import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { FindPlace } from "../../../shared/find";
import type { Kind } from "../../../shared/rpc";
import { api } from "../../rpc";
import { Menu, type MenuItem } from "../../components/Dialog";
import { findJump, findPlacesQuery } from "../../components/WhereToFind";
import { useKinds } from "../../lib/kinds";
import { Fold, FoldError, InlineField, ROW, useSaveSetting } from "./parts";

const ALL = "\u0000all";

/**
 * The places "Where to Find" offers on a work's page and on Pick: a name, a search link with
 * {title} where the title goes, and the kinds it's for. Rows save as you leave a field; a new row
 * saves once it has a name and a link.
 */
export function FindPlaces() {
	const places = useQuery(findPlacesQuery);
	const save = useSaveSetting();
	const [error, setError] = useState<string | null>(null);
	const [draft, setDraft] = useState<FindPlace | null>(null);
	const rows = places.data?.places ?? [];
	const heading = useRef<HTMLDivElement>(null);
	// "Edit Places…" in the menu lands here, with the list open.
	const [jumped] = useState(() => findJump.pending);
	useEffect(() => {
		if (!findJump.pending) return;
		findJump.pending = false;
		heading.current?.scrollIntoView({ block: "start" });
	}, []);

	const commit = async (next: FindPlace[]) => {
		const err = await save(() => api.saveFindPlaces({ places: next }));
		setError(err);
		return err;
	};
	const edit = (i: number, patch: Partial<FindPlace>) => commit(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

	return (
		<div ref={heading} className="scroll-mt-4 border-line [&+&]:border-t">
			<Fold label="Where to Find" count={rows.length} defaultOpen={jumped}>
				{rows.map((r, i) => (
					<div key={i} className={ROW}>
						<InlineField value={r.name} onCommit={(name) => edit(i, { name })} maxLength={40} aria-label="Place name" className="w-[140px] shrink-0" />
						<InlineField value={r.url} onCommit={(url) => edit(i, { url })} maxLength={500} aria-label={`Search link for ${r.name}`} className="flex-1" />
						<KindsButton kinds={r.kinds} onChange={(kinds) => void edit(i, { kinds })} />
						<RemoveButton label={`Remove ${r.name}`} onClick={() => void commit(rows.filter((_, j) => j !== i))} />
					</div>
				))}
				{!rows.length && !draft && (
					<div className={ROW}>
						<span className="text-text-3">None. “Where to Find” has nothing to offer.</span>
					</div>
				)}
				{draft && (
					<NewPlace
						draft={draft}
						onChange={setDraft}
						onSave={async () => {
							const err = await commit([...rows, { ...draft, name: draft.name.trim(), url: draft.url.trim() }]);
							if (!err) setDraft(null);
						}}
						onCancel={() => setDraft(null)}
					/>
				)}
				<div className={`${ROW} justify-end`}>
					{places.data && !places.data.isDefault && (
						<button
							type="button"
							className="btn"
							onClick={async () => {
								setDraft(null);
								setError(await save(() => api.resetFindPlaces({})));
							}}
						>
							Restore Defaults
						</button>
					)}
					<button type="button" className="btn" disabled={draft !== null} onClick={() => setDraft({ name: "", url: "", kinds: [] })}>
						Add Place
					</button>
				</div>
				{error && <FoldError>{error}</FoldError>}
			</Fold>
		</div>
	);
}

/** Which kinds a place is for. Picking a kind adds or removes it; with none picked it's offered for everything. */
function KindsButton({ kinds, onChange }: { kinds: Kind[]; onChange: (kinds: Kind[]) => void }) {
	const registry = useKinds();
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	const names = kinds.map((k) => registry.info(k).label);
	const label = !names.length ? "All Media" : names.length <= 2 ? names.join(", ") : `${names[0]} +${names.length - 1}`;
	const items: MenuItem[] = [{ label: "All Media", value: ALL, on: !kinds.length }, "-", ...registry.all.map((k) => ({ label: k.label, value: k.id, on: kinds.includes(k.id) }))];
	return (
		<>
			<button
				type="button"
				className="w-[120px] shrink-0 truncate rounded-md px-1.5 py-1 text-left text-[12.5px] text-text-2 hover:bg-fill-2 hover:text-text"
				title={names.join(", ") || "Offered for every kind"}
				aria-haspopup="menu"
				onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
			>
				{label}
			</button>
			{anchor && (
				<Menu
					anchor={anchor}
					items={items}
					onPick={(v) => onChange(v === ALL ? [] : kinds.includes(v) ? kinds.filter((k) => k !== v) : [...kinds, v])}
					onClose={() => setAnchor(null)}
				/>
			)}
		</>
	);
}

/** The row being added: saved on ↩ or when focus leaves the row with both halves filled; Esc or leaving it empty drops it. */
function NewPlace({ draft, onChange, onSave, onCancel }: { draft: FindPlace; onChange: (d: FindPlace) => void; onSave: () => void; onCancel: () => void }) {
	const row = useRef<HTMLDivElement>(null);
	const filled = draft.name.trim() !== "" && draft.url.trim() !== "";
	const empty = !draft.name.trim() && !draft.url.trim();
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
				className="field w-[140px] shrink-0 !py-1"
				placeholder="Name"
				aria-label="Place name"
				maxLength={40}
				spellCheck={false}
				value={draft.name}
				onChange={(e) => onChange({ ...draft, name: e.target.value })}
				onKeyDown={keys}
			/>
			<input
				className="field min-w-0 flex-1 !py-1"
				placeholder="https://example.com/search?q={title}"
				title="A search link: put {title} where the title goes ({creator} and {year} work too)."
				aria-label="Search link"
				maxLength={500}
				spellCheck={false}
				value={draft.url}
				onChange={(e) => onChange({ ...draft, url: e.target.value })}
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
