// Import: bring in the COMPENDIUM note, a Letterboxd export or a Backloggd paste, review the
// matches, commit. Plus export (COMPENDIUM.md) and backups at the bottom.
// See docs/SPEC.md, "Import" and "Export and backup".
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../rpc";
import { HitCover } from "../components/Cover";
import { useKeys } from "../lib/keys";
import { kindYear, plural, relDay, STATUS_LABEL, stars } from "../lib/format";
import { kindLabel } from "../lib/kinds";
import type { CatalogHit, HitRef, ImportItemView, ImportOrigin, ImportSessionView } from "../../shared/rpc";
import { RoughDatesHint } from "./RoughlyWhen";
import { ConfirmDialog } from "../components/Dialog";
import { useRestore } from "../lib/restore";

type Choice = { hit: HitRef } | { manual: true } | { skip: true };
type SessionData = { session: ImportSessionView; items: ImportItemView[] };

const ORIGINS: { id: ImportOrigin; label: string }[] = [
	{ id: "compendium", label: "COMPENDIUM note" },
	{ id: "letterboxd", label: "Letterboxd" },
	{ id: "backloggd", label: "Backloggd" },
];
const ORIGIN_LABEL: Record<ImportOrigin, string> = { compendium: "COMPENDIUM note", letterboxd: "Letterboxd", backloggd: "Backloggd" };

const HELP: Record<ImportOrigin, string> = {
	compendium: "Paste your note, or choose the Markdown file from Notes (File → Export as Markdown). An exported COMPENDIUM.md works too.",
	letterboxd: "Choose the export ZIP from Letterboxd (Settings → Data), or the folder Safari unzipped it into.",
	backloggd: "Paste your lists, one batch per status under a header line. Ratings like “— 4.5”, “★★★★” or “9/10” are read too.",
};
const PLACEHOLDER: Record<ImportOrigin, string> = {
	compendium: "COMPENDIUM\n\nIN PROGRESS\n\nManga & web novels\n- One Piece — Ch. 1130\n…",
	letterboxd: "Or paste one CSV from the export (watched.csv, ratings.csv, diary.csv…)",
	backloggd: "Played\nElden Ring — 5\nHades — 4.5\nBacklog\nDisco Elysium",
};

const rise = "animate-[rise-in_300ms_cubic-bezier(.2,.8,.2,1)_both]";

export function ImportPage() {
	const [sessionId, setSessionId] = useState<string | null>(null);
	return (
		<div className="max-w-[920px] px-9 pb-20 pt-7">
			<h1 className="serif text-[28px] font-semibold leading-tight">Import</h1>
			<p className="mt-1 text-[12.5px] text-text-2">Nothing touches your library until you commit.</p>
			{sessionId ? <SessionPanel key={sessionId} id={sessionId} onClose={() => setSessionId(null)} /> : <StartPanel onOpen={setSessionId} />}
			<DataTools />
		</div>
	);
}

// --- choosing what to import --------------------------------------------------------------

function StartPanel({ onOpen }: { onOpen: (id: string) => void }) {
	const qc = useQueryClient();
	const [origin, setOrigin] = useState<ImportOrigin>("compendium");
	const [text, setText] = useState("");
	const [path, setPath] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const sessions = useQuery({ queryKey: ["importSessions"], queryFn: () => api.listImportSessions({}) });

	const pick = useMutation({
		mutationFn: () => api.pickImportFile({ origin }),
		onSuccess: (r) => r.path && setPath(r.path),
	});
	const start = useMutation({
		mutationFn: () => api.startImport({ origin, ...(path ? { path } : { text }) }),
		onSuccess: (r) => {
			if (!r.ok) return setError(r.error);
			qc.invalidateQueries({ queryKey: ["importSessions"] });
			onOpen(r.sessionId);
		},
		onError: (e) => setError(String(e)),
	});
	const ready = Boolean(path) || text.trim().length > 0;

	return (
		<section className={`mt-7 ${rise}`}>
			<div className="seg" role="group" aria-label="Import from">
				{ORIGINS.map((o) => (
					<button
						key={o.id}
						type="button"
						aria-pressed={origin === o.id}
						onClick={() => {
							setOrigin(o.id);
							setPath(null);
							setError(null);
						}}
					>
						{o.label}
					</button>
				))}
			</div>
			<p className="mt-3 max-w-[620px] text-[12.5px] leading-relaxed text-text-2">{HELP[origin]}</p>

			{path ? (
				<div className="mt-4 flex items-center gap-2 rounded-md bg-fill px-3 py-2">
					<span className="text-text-3">File</span>
					<span className="min-w-0 flex-1 truncate font-mono text-[12px] text-text" title={path}>
						{path}
					</span>
					<button type="button" className="btn-ghost" onClick={() => setPath(null)}>
						Clear
					</button>
				</div>
			) : (
				<textarea
					value={text}
					onChange={(e) => setText(e.target.value)}
					placeholder={PLACEHOLDER[origin]}
					spellCheck={false}
					rows={origin === "letterboxd" ? 3 : 10}
					className="field mt-4 block w-full resize-y font-mono text-[12px] leading-relaxed"
				/>
			)}

			<div className="mt-3 flex items-center gap-2">
				<button type="button" className="btn" onClick={() => pick.mutate()} disabled={pick.isPending}>
					{origin === "letterboxd" ? "Choose ZIP or Folder…" : "Choose File…"}
				</button>
				<button type="button" className="btn-primary ml-auto" disabled={!ready || start.isPending} onClick={() => start.mutate()}>
					{start.isPending ? "Reading…" : "Start Import"}
				</button>
			</div>
			{error && <p className="mt-2 text-[12.5px] text-danger">{error}</p>}

			{(sessions.data?.length ?? 0) > 0 && (
				<div className="mt-10">
					<SectionTitle>Earlier imports</SectionTitle>
					<ul className="divide-y divide-line border-y border-line">
						{sessions.data!.slice(0, 8).map((s) => (
							<li key={s.id}>
								<button type="button" onClick={() => onOpen(s.id)} className="flex w-full items-baseline gap-3 px-1 py-2 text-left hover:bg-fill">
									<span className="text-text">{ORIGIN_LABEL[s.origin]}</span>
									<span className="text-[12px] text-text-3">{relDay(s.createdAt)}</span>
									<span className="ml-auto text-[12px] text-text-2">
										{plural(s.total, "line")}
										{s.committedAt ? " · committed" : s.needsReview ? ` · ${s.needsReview} to review` : " · not committed"}
									</span>
								</button>
							</li>
						))}
					</ul>
				</div>
			)}
		</section>
	);
}

// --- one import: progress, review, commit ---------------------------------------------------

function SessionPanel({ id, onClose }: { id: string; onClose: () => void }) {
	const qc = useQueryClient();
	const key = ["import", id];
	const q = useQuery({
		queryKey: key,
		queryFn: () => api.getImportSession({ sessionId: id }),
		refetchInterval: (query) => (query.state.data?.session.matching ? 1000 : false),
	});
	const [result, setResult] = useState<{ created: number; updated: number; skipped: number; pending: number } | null>(null);
	const [error, setError] = useState<string | null>(null);

	const resolve = useMutation({
		mutationFn: (p: { itemId: string; choice: Choice }) => api.resolveImportItem(p),
		// Move the item straight away; the refetch afterwards confirms it.
		onMutate: ({ itemId, choice }) => {
			qc.setQueryData<SessionData | null>(key, (d) =>
				d ? { ...d, items: d.items.map((i) => (i.id === itemId ? { ...i, choice, state: "skip" in choice ? "skipped" : "resolved" } : i)) } : d,
			);
		},
		onSuccess: (r) => {
			if (!r.ok) setError(r.error);
		},
		onSettled: () => qc.invalidateQueries({ queryKey: key }),
	});
	const commit = useMutation({
		mutationFn: () => api.commitImport({ sessionId: id }),
		onSuccess: (r) => {
			if (!r.ok) return setError(r.error);
			setError(null);
			setResult(r);
			// The library, Home, Tiers and Stats all changed.
			qc.invalidateQueries();
		},
		onError: (e) => setError(String(e)),
	});

	const data = q.data;
	const items = data?.items ?? [];
	const review = items.filter((i) => i.state === "needs_review");
	const library = items.filter((i) => i.alreadyInLibrary && i.state !== "skipped" && i.state !== "needs_review");
	const matched = items.filter((i) => (i.state === "auto_matched" || i.state === "resolved") && !i.alreadyInLibrary);
	const skipped = items.filter((i) => i.state === "skipped");
	// Items an earlier commit already wrote don't count again (a partial commit leaves the session open).
	const ready = [...matched, ...library].filter((i) => !i.committed).length;
	const choose = (item: ImportItemView, choice: Choice) => resolve.mutate({ itemId: item.id, choice });

	useReviewKeys(review, choose);

	if (q.isLoading) return <p className="mt-8 text-text-3">Loading…</p>;
	if (!data) {
		return (
			<p className="mt-8 text-text-2">
				That import is gone.{" "}
				<button type="button" className="text-accent" onClick={onClose}>
					Start another
				</button>
			</p>
		);
	}
	const { session } = data;

	return (
		<section className={`mt-6 ${rise}`}>
			<div className="flex items-center gap-3">
				<button type="button" className="btn-ghost -ml-2" onClick={onClose}>
					‹ New Import
				</button>
				<span className="text-[12px] text-text-3">
					{ORIGIN_LABEL[session.origin]} · {relDay(session.createdAt)}
				</span>
			</div>

			{session.matching ? (
				<MatchingProgress done={session.matchedSoFar} total={session.total} />
			) : (
				<p className="serif mt-4 text-[18px] leading-snug text-text">
					{plural(session.total, "line")}: {matched.length} matched
					{library.length ? `, ${library.length} already in your library` : ""}
					{review.length ? `, ${review.length} to review` : ""}
					{skipped.length ? `, ${skipped.length} skipped` : ""}.
				</p>
			)}

			<CommitBar
				ready={ready}
				pending={review.length}
				busy={commit.isPending}
				disabled={session.matching || ready === 0}
				committed={Boolean(session.committedAt)}
				result={result}
				onCommit={() => commit.mutate()}
			/>
			{error && <p className="mt-2 text-[12.5px] text-danger">{error}</p>}

			{review.length > 0 && (
				<Section title="Needs review" count={review.length} hint="1–5 pick · m add by hand · x skip · ↑↓ move">
					{session.committedAt === null && ready === 0 && (
						<p className="-mt-1 mb-3 text-[12.5px] text-text-2">
							These also wait on <Link to="/review" className="text-accent">Review</Link>, where a pick goes straight into your library.
						</p>
					)}
					<div className="flex flex-col gap-3">
						{review.map((item) => (
							<ReviewCard key={item.id} item={item} onChoose={(c) => choose(item, c)} />
						))}
					</div>
				</Section>
			)}
			{matched.length > 0 && (
				<Section title="Matched" count={matched.length}>
					<CompactList items={matched} onChoose={choose} />
				</Section>
			)}
			{library.length > 0 && (
				<Section title="Already in library" count={library.length} hint="Committing updates status, progress, rating and ♥. Notes stay as they are.">
					<CompactList items={library} onChoose={choose} />
				</Section>
			)}
			{skipped.length > 0 && (
				<Section title="Skipped" count={skipped.length}>
					<CompactList items={skipped} onChoose={choose} />
				</Section>
			)}
		</section>
	);
}

function MatchingProgress({ done, total }: { done: number; total: number }) {
	const pct = total ? Math.round((done / total) * 100) : 0;
	return (
		<div className="mt-5 max-w-[520px]">
			<div className="flex items-baseline justify-between text-[12.5px]">
				<span className="text-text">Matching against the sources…</span>
				<span className="text-text-2">
					{done} of {total}
				</span>
			</div>
			<div className="mt-2 h-1 overflow-hidden rounded-full bg-fill-2">
				<div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-[cubic-bezier(.2,.8,.2,1)]" style={{ width: `${pct}%` }} />
			</div>
			<p className="mt-2 text-[12px] text-text-3">Lookups go through each source's rate limit, so big imports take a little while. You can leave this page.</p>
		</div>
	);
}

function CommitBar(p: {
	ready: number;
	pending: number;
	busy: boolean;
	disabled: boolean;
	committed: boolean;
	result: { created: number; updated: number; skipped: number; pending: number } | null;
	onCommit: () => void;
}) {
	if (p.result) {
		const r = p.result;
		const parts = [r.created && `added ${r.created}`, r.updated && `updated ${r.updated}`].filter(Boolean).join(", ");
		return (
			<>
				<div className={`mt-5 flex items-center gap-3 rounded-lg bg-fill px-4 py-3 ${rise}`}>
					<span className="text-accent">✓</span>
					<span className="text-text">
						{parts ? `Done: ${parts}.` : "Nothing new to add."}
						{r.pending ? ` ${r.pending} still need review.` : ""}
					</span>
					<Link to="/library" className="btn ml-auto">
						Open Library
					</Link>
					{r.pending > 0 && (
						<button type="button" className="btn-primary" disabled={p.busy} onClick={p.onCommit}>
							Commit Again
						</button>
					)}
				</div>
				{/* Imported lists rarely say when things were finished: offer the "Roughly when?" pass. */}
				<RoughDatesHint />
			</>
		);
	}
	if (p.committed) return <p className="mt-4 text-[12.5px] text-text-2">This import is committed.</p>;
	return (
		<div className="sticky top-0 z-10 -mx-3 mt-4 flex items-center gap-3 bg-win/90 px-3 py-2.5 backdrop-blur-md">
			<button type="button" className="btn-primary" disabled={p.disabled || p.busy} onClick={p.onCommit}>
				{p.busy ? "Committing…" : `Commit ${plural(p.ready, "Item")}`}
			</button>
			{p.pending > 0 && <span className="text-[12.5px] text-text-2">{p.pending} still need review; they'll wait here for later.</span>}
		</div>
	);
}

// --- review cards ----------------------------------------------------------------------------

/** 1–5 pick a candidate, m adds by hand, x skips, ↑/↓ move: on the focused card, else the first. */
function useReviewKeys(review: ImportItemView[], choose: (item: ImportItemView, c: Choice) => void) {
	useKeys((e) => {
		if (!review.length) return;
		const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-review-id]"));
		const current = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-review-id]") ?? null;
		const i = current ? cards.indexOf(current) : -1;
		if (e.key === "ArrowDown" || e.key === "j" || e.key === "ArrowUp" || e.key === "k") {
			const down = e.key === "ArrowDown" || e.key === "j";
			const next = cards[i < 0 ? 0 : Math.max(0, Math.min(cards.length - 1, i + (down ? 1 : -1)))];
			next?.focus();
			next?.scrollIntoView({ block: "nearest", behavior: "smooth" });
			e.preventDefault();
			return;
		}
		const card = current ?? cards[0];
		const item = review.find((r) => r.id === card?.dataset.reviewId);
		if (!card || !item) return;
		let choice: Choice | null = null;
		if (/^[1-5]$/.test(e.key)) {
			const c = item.candidates[Number(e.key) - 1];
			if (c) choice = { hit: { source: c.source, sourceId: c.sourceId, kind: c.kind } };
		} else if (e.key === "m") choice = { manual: true };
		else if (e.key === "x") choice = { skip: true };
		if (!choice) return;
		e.preventDefault();
		// The card leaves this list, so focus moves to the one after it.
		const after = cards[cards.indexOf(card) + 1] ?? cards[cards.indexOf(card) - 1];
		after?.focus();
		choose(item, choice);
	});
}

export function ParsedLine({ item }: { item: ImportItemView }) {
	const bits = [kindLabel(item.kind), STATUS_LABEL[item.status], item.progressLabel, item.rating ? stars(item.rating) : null, item.note ? `“${item.note}”` : null];
	return (
		<>
			<div className="truncate font-mono text-[11.5px] text-text-3" title={item.raw}>
				{item.lineNo > 0 && <span className="mr-2 text-text-3/70">{item.lineNo}</span>}
				{item.raw}
			</div>
			<div className="mt-1 flex flex-wrap items-baseline gap-x-2">
				<span className="text-[14px] font-medium text-text">{item.title}</span>
				<span className="text-[12px] text-text-2">{bits.filter(Boolean).join(" · ")}</span>
			</div>
			{item.warnings.map((w) => (
				<div key={w} className="mt-0.5 text-[12px] text-accent">
					{w}
				</div>
			))}
		</>
	);
}

function ReviewCard({ item, onChoose }: { item: ImportItemView; onChoose: (c: Choice) => void }) {
	return (
		<div
			data-review-id={item.id}
			tabIndex={0}
			className={`rounded-lg border border-line px-4 py-3 outline-none transition-colors duration-150 focus:border-accent/60 focus:bg-fill ${rise}`}
		>
			<ParsedLine item={item} />
			<Candidates item={item} onChoose={onChoose} numbered />
		</div>
	);
}

const sameHit = (c: CatalogHit, choice: Choice | null) => Boolean(choice && "hit" in choice && choice.hit.source === c.source && choice.hit.sourceId === c.sourceId);

export function Candidates({ item, onChoose, numbered, extra }: { item: ImportItemView; onChoose: (c: Choice) => void; numbered?: boolean; extra?: ReactNode }) {
	return (
		<div className="mt-3 flex flex-wrap items-end gap-4">
			{item.candidates.length === 0 && <p className="self-center text-[12.5px] text-text-3">No matches from the sources.</p>}
			{item.candidates.slice(0, 5).map((c, i) => (
				<button
					key={`${c.source}:${c.sourceId}`}
					type="button"
					className="card w-[84px] text-left"
					aria-selected={sameHit(c, item.choice)}
					onClick={() => onChoose({ hit: { source: c.source, sourceId: c.sourceId, kind: c.kind } })}
					title={[c.title, ...c.altTitles.slice(0, 2)].join(" / ")}
				>
					<HitCover title={c.title} kind={c.kind} url={c.thumbUrl ?? c.coverUrl} width={84}>
						{numbered && <span className="pill absolute left-1.5 top-1.5 z-[3]">{i + 1}</span>}
					</HitCover>
					<div className="mt-2 line-clamp-2 text-[11.5px] font-medium leading-tight text-text">{c.title}</div>
					<div className="mt-0.5 truncate text-[11px] text-text-3">{c.subtitle || kindYear(c.kind, c.year)}</div>
				</button>
			))}
			{/* One column of identical buttons; picking a cover is the main action, these are the alternatives. */}
			<div className="ml-auto flex w-[120px] flex-col gap-1.5 self-center [&>button]:w-full">
				{extra}
				<button type="button" className={`btn ${item.choice && "manual" in item.choice ? "bg-accent! text-white!" : ""}`} onClick={() => onChoose({ manual: true })}>
					Add by Hand
				</button>
				<button type="button" className="btn" onClick={() => onChoose({ skip: true })}>
					Skip
				</button>
			</div>
		</div>
	);
}

/** One row per item: what it'll become, with Change (shows the candidates again) and Skip. */
function CompactList({ items, onChoose }: { items: ImportItemView[]; onChoose: (item: ImportItemView, c: Choice) => void }) {
	const [open, setOpen] = useState<string | null>(null);
	return (
		<ul className="divide-y divide-line border-y border-line">
			{items.map((item) => {
				const chosen = item.candidates.find((c) => sameHit(c, item.choice));
				const what =
					item.state === "skipped"
						? (item.warnings[0] ?? "Skipped")
						: chosen
							? `${chosen.subtitle || kindYear(chosen.kind, chosen.year)} · ${chosen.source}`
							: item.choice && "manual" in item.choice
								? `${kindLabel(item.kind)} · added by hand`
								: item.choice && "hit" in item.choice
									? `${kindLabel(item.choice.hit.kind)} · ${item.choice.hit.source}`
									: kindLabel(item.kind);
				return (
					<li key={item.id} className={rise}>
						<div className="flex items-center gap-3 py-1.5">
							<HitCover title={chosen?.title ?? item.title} kind={chosen?.kind ?? item.kind} url={chosen ? (chosen.thumbUrl ?? chosen.coverUrl) : null} width={26} />
							<div className="min-w-0 flex-1">
								<div className="truncate text-text">
									{chosen?.title ?? item.title}
									{chosen && chosen.title !== item.title && <span className="ml-2 text-[12px] text-text-3">from “{item.title}”</span>}
								</div>
								<div className="truncate text-[11.5px] text-text-2">
									{what}
									{item.state !== "skipped" && ` · ${STATUS_LABEL[item.status]}`}
									{item.progressLabel && ` · ${item.progressLabel}`}
									{item.rating ? ` · ${stars(item.rating)}` : ""}
								</div>
							</div>
							{item.state === "resolved" && <span className="chip">your pick</span>}
							<button type="button" className="btn-ghost" onClick={() => setOpen(open === item.id ? null : item.id)}>
								{open === item.id ? "Done" : "Change"}
							</button>
							{item.state !== "skipped" && (
								<button type="button" className="btn-ghost" onClick={() => onChoose(item, { skip: true })}>
									Skip
								</button>
							)}
						</div>
						{open === item.id && (
							<div className={`pb-3 pl-[38px] ${rise}`}>
								<div className="truncate font-mono text-[11.5px] text-text-3">{item.raw}</div>
								<Candidates item={item} onChoose={(c) => onChoose(item, c)} />
							</div>
						)}
					</li>
				);
			})}
		</ul>
	);
}

// --- export and backups --------------------------------------------------------------------

function DataTools() {
	const qc = useQueryClient();
	const backups = useQuery({ queryKey: ["backups"], queryFn: () => api.listBackups({}) });
	const [note, setNote] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
	const [confirm, setConfirm] = useState<string | null>(null);

	const show = (r: { ok: true; path: string } | { ok: false; error: string }, what: string) =>
		setNote(r.ok ? { text: `${what} ${r.path}`, tone: "ok" } : { text: r.error, tone: "error" });
	const exportMd = useMutation({ mutationFn: () => api.exportCompendium({}), onSuccess: (r) => show(r, "Exported to") });
	const backup = useMutation({
		mutationFn: () => api.backupNow({}),
		onSuccess: (r) => {
			show(r, "Backed up to");
			qc.invalidateQueries({ queryKey: ["backups"] });
		},
	});
	// Restore: a backup from the list below, or any file you choose (a .json backup or an Export Everything .zip).
	const [picked, setPicked] = useState<string | null>(null);
	const restore = useRestore((text, ok) => {
		setConfirm(null);
		setNote(ok ? { text: `${text} Your library before the restore was saved as a backup too.`, tone: "ok" } : { text, tone: "error" });
	});
	const chooseFile = async () => {
		const { path } = await api.pickRestoreFile({});
		if (path) setPicked(path);
	};

	return (
		<section className="mt-16 border-t border-line pt-7">
			<SectionTitle>Export and backups</SectionTitle>
			<p className="max-w-[620px] text-[12.5px] leading-relaxed text-text-2">
				COMPENDIUM.md is your library in your note's layout, readable anywhere and importable again. Backups are JSON, written daily, on quit and after each import.
				Restore from one below, or choose a backup or an Export Everything ZIP from another Mac.
			</p>
			<div className="mt-4 flex items-center gap-2">
				<button type="button" className="btn" disabled={exportMd.isPending} onClick={() => exportMd.mutate()}>
					{exportMd.isPending ? "Exporting…" : "Export COMPENDIUM.md"}
				</button>
				<button type="button" className="btn" disabled={backup.isPending} onClick={() => backup.mutate()}>
					{backup.isPending ? "Backing up…" : "Back Up Now"}
				</button>
				<button type="button" className="btn" disabled={restore.isPending} onClick={() => void chooseFile()}>
					{restore.isPending ? "Restoring…" : "Restore from a File…"}
				</button>
			</div>
			{restore.isPending ? (
				<p className="mt-2 text-[12px] text-text-2">Restoring. A big library can take a minute.</p>
			) : (
				note && <p className={`mt-2 select-text break-all font-mono text-[11.5px] ${note.tone === "error" ? "text-danger" : "text-text-2"} ${rise}`}>{note.text}</p>
			)}
			{picked && (
				<ConfirmDialog
					title="Replace your library?"
					body={
						<>
							<p className="select-text break-all font-mono text-[12px] text-text">{picked.split("/").pop()}</p>
							<p className="mt-2">Everything in your library is replaced by this file. Your library as it is now is saved first, so you can go back.</p>
						</>
					}
					confirm="Restore"
					onConfirm={() => restore.mutate(picked)}
					onClose={() => setPicked(null)}
				/>
			)}

			{(backups.data?.length ?? 0) > 0 && (
				<ul className="mt-5 divide-y divide-line border-y border-line">
					{backups.data!.map((b) => {
						const name = b.path.split("/").pop() ?? b.path;
						return (
							<li key={b.path} className="flex items-center gap-3 py-1.5">
								<span className="w-28 shrink-0 text-text">{relDay(b.at)}</span>
								<span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-text-3" title={b.path}>
									{name}
								</span>
								<span className="text-[11.5px] text-text-3">{formatBytes(b.bytes)}</span>
								{confirm === b.path ? (
									<>
										<span className="text-[12px] text-text-2">Replace your library with this?</span>
										<button type="button" className="btn-primary" disabled={restore.isPending} onClick={() => restore.mutate(b.path)}>
											{restore.isPending ? "Restoring…" : "Restore"}
										</button>
										<button type="button" className="btn-ghost" onClick={() => setConfirm(null)}>
											Cancel
										</button>
									</>
								) : (
									<button type="button" className="btn-ghost" onClick={() => setConfirm(b.path)}>
										Restore…
									</button>
								)}
							</li>
						);
					})}
				</ul>
			)}
		</section>
	);
}

const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// --- bits ----------------------------------------------------------------------------------

function SectionTitle({ children }: { children: ReactNode }) {
	return <h2 className="serif mb-3 text-[21px] font-semibold leading-tight text-text">{children}</h2>;
}

function Section({ title, count, hint, children }: { title: string; count: number; hint?: string; children: ReactNode }) {
	return (
		<div className="mt-9">
			<div className="mb-3 flex items-baseline gap-2">
				<h2 className="serif text-[21px] font-semibold leading-tight text-text">{title}</h2>
				<span className="text-[12.5px] text-text-3">{count}</span>
				{hint && <span className="ml-auto text-[11.5px] text-text-3">{hint}</span>}
			</div>
			{children}
		</div>
	);
}
