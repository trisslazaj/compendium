import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_TIER_HEADER, type TierHeaderSettings } from "../../../shared/rpc";
import { api } from "../../rpc";
import { Wave } from "../../components/Wave";
import type { Share } from "../../lib/wave";
import { tierPeek } from "../../lib/peek";

const headerQuery = { queryKey: ["tierHeader"], queryFn: () => api.getTierHeader({}) };

/**
 * What the header's wave can show: every rated work, and each tier by its id. It shows the tier the
 * pointer or the keyboard is on, else the open one, else all of them, and settles from one into
 * the next as you move down the scale. A tier with a lot in it is livelier than one with a little,
 * and an empty one is still water.
 */
export interface TierFigures {
	all: Share[];
	by: Record<string, Share[]>;
}

const sizeOf = (shares: Share[]) => shares.reduce((sum, s) => sum + s.n, 0);

export function TierHeader({ counts, figures, open }: { counts: number[]; figures: TierFigures; open: string | null }) {
	const at = useSyncExternalStore(tierPeek.subscribe, tierPeek.get);
	const tier = (at !== null ? figures.by[at] : undefined) ?? (open !== null ? figures.by[open] : undefined);
	const most = Math.max(1, ...Object.values(figures.by).map(sizeOf));
	const qc = useQueryClient();
	const saved = useQuery(headerQuery);
	const [draft, setDraft] = useState<TierHeaderSettings | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const trigger = useRef<HTMLButtonElement>(null);
	const header = draft ?? saved.data ?? DEFAULT_TIER_HEADER;
	const rated = counts.reduce((sum, n) => sum + n, 0);
	const hasTitle = !!(header.title.trim() || header.italic.trim());

	const close = () => {
		setDraft(null);
		setError("");
		requestAnimationFrame(() => trigger.current?.focus());
	};
	const save = async (event: FormEvent) => {
		event.preventDefault();
		if (!draft || !hasTitle || busy) return;
		const next = { ...draft, title: draft.title.trim(), italic: draft.italic.trim() };
		setBusy(true);
		setError("");
		try {
			const result = await api.saveTierHeader(next);
			if (!result.ok) return setError(result.error);
			qc.setQueryData(headerQuery.queryKey, next);
			close();
		} catch (e) {
			setError(e instanceof Error ? e.message : "Couldn’t save your header.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<header className="tier-front" data-engraving={header.showEngraving}>
				<div className="tier-front-type">
					<h1>{header.title}{header.title && header.italic && " "}{header.italic && <em>{header.italic}</em>}</h1>
					{header.showCount && counts.length > 0 && <p>{rated} rated {rated === 1 ? "work" : "works"}</p>}
				</div>
				{header.showEngraving && <Wave shares={tier ?? figures.all} energy={tier ? sizeOf(tier) / most : 1} className="tier-wave" />}
				<button ref={trigger} type="button" className="tier-customize" title="Customize header" aria-label="Customize header"
					aria-expanded={!!draft} aria-controls={draft ? "tier-header-editor" : undefined} disabled={busy || saved.isPending}
					onClick={() => {
						if (draft) close();
						else if (saved.data) setDraft({ ...saved.data });
						else void saved.refetch();
					}}>
					<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
						<path d="m4 12.7 8.9-8.9a1.6 1.6 0 0 1 2.3 0l1 1a1.6 1.6 0 0 1 0 2.3L7.3 16l-4.2.9zM11.8 5l3.3 3.3" />
					</svg>
				</button>
			</header>
			{saved.isError && !saved.data && <p role="alert" className="px-5 py-2 text-text-2">Couldn’t load your header. <button className="btn" onClick={() => void saved.refetch()}>Retry</button></p>}
			{draft && <form id="tier-header-editor" aria-label="Customize header" className="tier-header-editor" onSubmit={save}
				onKeyDown={(e) => {
					e.stopPropagation();
					if (e.key === "Escape" && !busy) { e.preventDefault(); close(); }
				}}>
				<fieldset disabled={busy}>
					<legend>Customize header</legend>
					<div className="tier-header-fields">
						<label>Title<input className="field" autoFocus maxLength={60} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
						<label>Ending<input className="field" maxLength={60} value={draft.italic} onChange={(e) => setDraft({ ...draft, italic: e.target.value })} /></label>
					</div>
					<div className="tier-header-options">
						<label><input type="checkbox" checked={draft.showEngraving} onChange={(e) => setDraft({ ...draft, showEngraving: e.target.checked })} /> Show wave</label>
						<label><input type="checkbox" checked={draft.showCount} onChange={(e) => setDraft({ ...draft, showCount: e.target.checked })} /> Show work count</label>
					</div>
					{error && <p role="alert" className="text-danger">{error}</p>}
					<div className="tier-header-buttons">
						<button type="button" className="tier-edit" onClick={() => { setDraft({ ...DEFAULT_TIER_HEADER }); setError(""); }}>Restore defaults</button>
						<button type="button" className="btn" onClick={close}>Cancel</button>
						<button type="submit" className="btn-primary" disabled={!hasTitle}>Save</button>
					</div>
				</fieldset>
			</form>}
		</>
	);
}
