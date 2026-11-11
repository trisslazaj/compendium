import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { isBuiltinKind } from "../../shared/kinds";
import type { CatalogHit, Kind, SourceId, WorkView } from "../../shared/rpc";
import { api } from "../rpc";
import { useUiActions } from "../state";
import { useRefreshLibrary } from "../lib/mutations";
import { isSquare, kindInfo, kindLabel } from "../lib/kinds";
import { HitCover } from "./Cover";
import { Dialog } from "./Dialog";
import { KeyHint, useMissingKeys } from "./KeyHint";

// --- the source fan-out, shared with the ⌘K palette --------------------------------------

export interface SourceGroup {
	source: SourceId;
	name: string;
	hits: CatalogHit[];
	error: string | null;
	done: boolean;
}

/** Request ids only need to be unique per window; randomUUID isn't there outside secure contexts. */
let seq = 0;
const newRequestId = () => `ui-${Date.now().toString(36)}-${(++seq).toString(36)}`;

/**
 * Searches every source the plan picks for `kinds` (null = all), after `delay` ms of quiet.
 * Each source answers on its own; a newer query cancels the older requests that are still running.
 */
export function useSourceSearch(text: string, kinds: Kind[] | null, { delay = 250, enabled = true } = {}) {
	const [groups, setGroups] = useState<SourceGroup[]>([]);
	const [searching, setSearching] = useState(false);
	const q = text.trim();
	const kindsKey = kinds ? kinds.join(",") : "all";

	useEffect(() => {
		setGroups([]);
		if (!q || !enabled) {
			setSearching(false);
			return;
		}
		setSearching(true);
		let live = true;
		const running = new Set<string>();
		const scope = kindsKey === "all" ? null : (kindsKey.split(",") as Kind[]);
		const timer = setTimeout(async () => {
			try {
				const plan = await api.searchPlan({ scope: scope ?? "all" });
				if (!live) return;
				setGroups(plan.map((p) => ({ source: p.source, name: p.name, hits: [], error: null, done: false })));
				if (!plan.length) return setSearching(false);
				let left = plan.length;
				await Promise.all(
					plan.map(async (p) => {
						const requestId = newRequestId();
						running.add(requestId);
						const wanted = scope ? p.kinds.filter((k) => scope.includes(k)) : p.kinds;
						let res: { hits: CatalogHit[]; error: string | null };
						try {
							res = await api.searchSource({ source: p.source, q, kinds: wanted.length ? wanted : p.kinds, requestId });
						} catch (e) {
							res = { hits: [], error: e instanceof Error ? e.message : String(e) };
						}
						running.delete(requestId);
						if (!live) return;
						setGroups((gs) => gs.map((g) => (g.source === p.source ? { ...g, hits: res.hits, error: res.error, done: true } : g)));
						if (--left === 0) setSearching(false);
					}),
				);
			} catch {
				if (live) setSearching(false);
			}
		}, delay);
		return () => {
			live = false;
			clearTimeout(timer);
			for (const requestId of running) void api.cancel({ requestId }).catch(() => {});
		};
	}, [q, kindsKey, delay, enabled]);

	return { groups, searching };
}

// --- the dialog --------------------------------------------------------------------------

/**
 * Points a work (usually hand-made or seeded) at a source title: cover and metadata come from
 * the source, the entry (status, rating, notes, history) stays as it is.
 */
export function FindOnSources({ work, onClose }: { work: WorkView; onClose: () => void }) {
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	return (
		<SourcePicker
			title="Find on Sources"
			intro="Pick the matching title. Its cover and details replace these; your status, rating, notes and history stay."
			query={work.title}
			kind={work.kind}
			selfWorkId={work.id}
			busyLabel="Matching…"
			onClose={onClose}
			onPick={async (hit, sourceName) => {
				const r = await api.rematchWork({ workId: work.id, source: hit.source, sourceId: hit.sourceId, kind: hit.kind });
				if (!r.ok) return r.error;
				refresh();
				toast(`Matched to ${hit.title} on ${sourceName}.`);
				return null;
			}}
		/>
	);
}

/** Search every source for a title and pick one hit. onPick returns an error message, or null when done. */
export function SourcePicker(p: {
	title: string;
	intro: string;
	query: string;
	kind: Kind;
	selfWorkId?: string;
	busyLabel: string;
	onPick: (hit: CatalogHit, sourceName: string) => Promise<string | null>;
	onClose: () => void;
}) {
	const { onClose } = p;
	const [q, setQ] = useState(p.query);
	// No source searches a custom kind, so those start out looking everywhere.
	const [anyKind, setAnyKind] = useState(!isBuiltinKind(p.kind));
	const [busy, setBusy] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const scope = anyKind ? null : [p.kind];
	const { groups, searching } = useSourceSearch(q, scope, { delay: 300 });
	const total = groups.reduce((n, g) => n + g.hits.length, 0);
	const work = { id: p.selfWorkId, kind: p.kind };
	// A movie or game with its key missing: the hint line says so (with a way to Settings) instead of the empty message.
	const navigate = useNavigate();
	const needsKey = useMissingKeys(scope).length > 0;

	const choose = async (hit: CatalogHit, sourceName: string) => {
		const key = `${hit.source}:${hit.sourceId}`;
		setBusy(key);
		setError(null);
		try {
			const err = await p.onPick(hit, sourceName);
			if (err) return setError(err);
			onClose();
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		} finally {
			setBusy(null);
		}
	};

	return (
		<Dialog title={p.title} onClose={onClose} width={620}>
			<p className="-mt-1 mb-3 text-[12.5px] text-text-2">{p.intro}</p>
			<div className="flex items-center gap-2">
				<input
					className="field min-w-0 flex-1"
					value={q}
					onChange={(e) => setQ(e.target.value)}
					onFocus={(e) => e.currentTarget.select()}
					placeholder="Search by title"
					spellCheck={false}
				/>
				<button type="button" className={anyKind ? "chip !bg-accent/15 !text-accent" : "chip hover:bg-fill-2"} onClick={() => setAnyKind(!anyKind)}>
					{anyKind ? "✓ " : ""}Any kind
				</button>
			</div>
			<KeyHint
				scope={scope}
				className="mt-2 text-[12px] text-text-3"
				onOpenSettings={() => {
					onClose();
					void navigate({ to: "/settings" });
				}}
			/>
			<div className="-mx-2 mt-3 max-h-[52vh] min-h-24 overflow-y-auto px-2">
				{groups.map((g) => (
					<div key={g.source} className="mb-2">
						<div className="flex items-center gap-2 px-1 pb-1 pt-2 text-[11.5px] font-semibold text-text-3">
							{g.name}
							{!g.done && <span className="animate-pulse font-normal">Searching…</span>}
							{g.error && <span className="truncate font-normal">· {g.error}</span>}
						</div>
						{g.done && !g.error && !g.hits.length && <div className="px-1 text-[12px] text-text-3">Nothing here.</div>}
						{g.hits.map((hit) => {
							const key = `${hit.source}:${hit.sourceId}`;
							return (
								<button
									key={key}
									type="button"
									disabled={busy !== null}
									onClick={() => choose(hit, g.name)}
									className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-fill-2 disabled:opacity-60"
								>
									<HitCover title={hit.title} kind={hit.kind} url={hit.thumbUrl ?? hit.coverUrl} width={isSquare(hit.kind) ? 44 : 36} />
									<span className="min-w-0 flex-1">
										<span className="block truncate text-[13px] font-medium">
											{hit.title} {hit.year && <span className="font-normal text-text-3">{hit.year}</span>}
										</span>
										<span className="block truncate text-[11.5px] text-text-2">
											{[hit.creators[0]?.name, hit.subtitle, hit.kind !== work.kind ? kindLabel(hit.kind) : null].filter(Boolean).join(" · ")}
										</span>
									</span>
									{busy === key ? (
										<span className="text-[11.5px] text-text-3">{p.busyLabel}</span>
									) : (
										hit.inLibrary && hit.inLibrary.workId !== work.id && <span className="text-[11.5px] text-text-3">Already in library</span>
									)}
								</button>
							);
						})}
					</div>
				))}
				{!searching && q.trim() && groups.length === 0 && !needsKey && (
					<p className="py-6 text-center text-[12.5px] text-text-2">
						{anyKind || isBuiltinKind(work.kind)
							? `No source searches ${anyKind ? "anything" : kindInfo(work.kind).nounPlural} right now. Some need a key in Settings.`
							: `No source searches ${kindInfo(work.kind).nounPlural}. Turn on Any kind to look everywhere.`}
					</p>
				)}
				{searching && groups.length === 0 && <p className="py-6 text-center text-[12.5px] text-text-3">Searching sources…</p>}
				{!searching && total === 0 && groups.length > 0 && groups.every((g) => g.done) && (
					<p className="pt-2 text-center text-[12px] text-text-3">Try a shorter title, or turn on Any kind.</p>
				)}
			</div>
			{error && <p className="mt-3 text-[12.5px] text-danger">{error}</p>}
		</Dialog>
	);
}
