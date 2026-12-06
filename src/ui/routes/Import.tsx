// Import: bring in the COMPENDIUM note, a Letterboxd export or a Backloggd paste, review the
// matches, commit. (Export and backups live in Settings › Data.)
// See docs/SPEC.md, "Import" and "Export and backup".
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../rpc";
import { HitCover } from "../components/Cover";
import { kindYear, plural, relDay, STATUS_LABEL, stars } from "../lib/format";
import { kindLabel } from "../lib/kinds";
import type { CatalogHit, HitRef, ImportItemView, ImportOrigin, ImportSessionView } from "../../shared/rpc";
import { RoughDatesHint } from "./RoughlyWhen";
import { Menu, type MenuItem } from "../components/Dialog";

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
		<div className="page">
			<div className="measure">
				{sessionId ? <SessionPanel key={sessionId} id={sessionId} onClose={() => setSessionId(null)} /> : <StartPanel onOpen={setSessionId} />}
			</div>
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
			// Lines it isn't sure about wait on Review too (and in its count in the sidebar).
			qc.invalidateQueries({ queryKey: ["review"] });
			onOpen(r.sessionId);
		},
		onError: (e) => setError(String(e)),
	});
	const ready = Boolean(path) || text.trim().length > 0;

	return (
		<section>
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
			<p className="mt-3 text-[13px] leading-relaxed text-text-2">{HELP[origin]}</p>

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
					<h2 className="sh">Earlier Imports</h2>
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
		onSettled: () => {
			qc.invalidateQueries({ queryKey: key });
			qc.invalidateQueries({ queryKey: ["review"] });
		},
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

	// Matching settles lines into "to review" in the background: Review's list follows once it's done.
	const matching = Boolean(data?.session.matching);
	const wasMatching = useRef(matching);
	useEffect(() => {
		if (wasMatching.current && !matching) void qc.invalidateQueries({ queryKey: ["review"] });
		wasMatching.current = matching;
	}, [matching, qc]);

	if (q.isLoading) return <p className="mt-8 text-text-3">Loading…</p>;
	if (!data) {
		return (
			<p className="mt-8 text-text-2">
				That import is gone.{" "}
				<button type="button" className="text-text underline-offset-2 hover:underline" onClick={onClose}>
					Start another
				</button>
			</p>
		);
	}
	const { session } = data;

	return (
		<section className={rise}>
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
				<p className="serif mt-4 text-[17px] leading-snug text-text">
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
				<Section title="Needs Review" count={review.length}>
					{session.committedAt === null && ready === 0 && (
						<p className="-mt-1 mb-3 text-[13px] text-text-2">
							These also wait on{" "}
							<Link to="/review" className="text-text underline-offset-2 hover:underline">
								Review
							</Link>
							, where a pick goes straight into your library.
						</p>
					)}
					<div className="divide-y divide-line">
						{review.map((item) => (
							<ReviewLine key={item.id} item={item} onChoose={(c) => choose(item, c)} />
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
				<Section title="Already in Library" count={library.length} hint="Committing updates status, progress, rating and ♥. Notes stay as they are.">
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
			<p className="mt-2 text-[12px] text-text-3">You can leave this page.</p>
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
				<div className={`mt-5 flex items-center gap-3 border-y border-line py-3 ${rise}`}>
					<span className="text-text-2">✓</span>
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
			<span className="text-[12px] text-text-3">Nothing touches your library until you commit.</span>
			{p.pending > 0 && <span className="ml-auto text-[12px] text-text-2">{p.pending} to review</span>}
		</div>
	);
}

// --- review rows -----------------------------------------------------------------------------

/** "- One Piece — Ch. 1130" and "One Piece" say the same: the line as written shows only when it says more than the title. */
const sameAsTitle = (item: ImportItemView) => item.raw.trim().replace(/^[-*•]\s*/, "") === item.title.trim();

export function ParsedLine({ item }: { item: ImportItemView }) {
	const bits = [kindLabel(item.kind), STATUS_LABEL[item.status], item.progressLabel, item.rating ? stars(item.rating) : null, item.note ? `“${item.note}”` : null];
	return (
		<>
			{!sameAsTitle(item) && (
				<div className="mb-1 truncate font-mono text-[11.5px] text-text-3" title={item.raw}>
					{item.lineNo > 0 && <span className="mr-2 text-text-3/70">{item.lineNo}</span>}
					{item.raw}
				</div>
			)}
			<div className="flex flex-wrap items-baseline gap-x-2">
				<span className="text-[15px] font-medium text-text">{item.title}</span>
				<span className="text-[13px] text-text-2">{bits.filter(Boolean).join(" · ")}</span>
			</div>
			{item.warnings.map((w) => (
				<div key={w} className="mt-0.5 text-[12px] text-text-2">
					{w}
				</div>
			))}
		</>
	);
}

/** One line to decide, between hairlines: what the line says, then the covers to pick from. */
function ReviewLine({ item, onChoose }: { item: ImportItemView; onChoose: (c: Choice) => void }) {
	return (
		<div className="py-4 first:pt-1">
			<ParsedLine item={item} />
			<Candidates item={item} onChoose={onChoose} />
		</div>
	);
}

const sameHit = (c: CatalogHit, choice: Choice | null) => Boolean(choice && "hit" in choice && choice.hit.source === c.source && choice.hit.sourceId === c.sourceId);

/**
 * The covers to pick from, top-aligned, with Skip beside them and the rarer ways out (Add by Hand,
 * and whatever the page adds in `more`) in a ⋯ menu, like the work page's.
 */
export function Candidates({ item, onChoose, more = [] }: { item: ImportItemView; onChoose: (c: Choice) => void; more?: { label: string; run: () => void }[] }) {
	const [menu, setMenu] = useState<HTMLElement | null>(null);
	const items: MenuItem[] = [
		...more.map((m, i) => ({ label: m.label, value: String(i) })),
		...(more.length ? ["-" as const] : []),
		{ label: "Add by Hand", value: "manual", on: Boolean(item.choice && "manual" in item.choice) },
	];
	return (
		<div className="mt-3 flex items-start gap-4">
			<div className="flex min-w-0 flex-1 flex-wrap items-start gap-4">
				{item.candidates.length === 0 && <p className="text-[13px] text-text-3">No matches from the sources.</p>}
				{item.candidates.slice(0, 5).map((c) => (
					<button
						key={`${c.source}:${c.sourceId}`}
						type="button"
						className="card w-[84px] text-left"
						aria-selected={sameHit(c, item.choice)}
						onClick={() => onChoose({ hit: { source: c.source, sourceId: c.sourceId, kind: c.kind } })}
						title={[c.title, ...c.altTitles.slice(0, 2)].join(" / ")}
					>
						<HitCover title={c.title} kind={c.kind} url={c.thumbUrl ?? c.coverUrl} width={84} />
						<div className="mt-2 line-clamp-2 text-[11.5px] font-medium leading-tight text-text">{c.title}</div>
						<div className="mt-0.5 truncate text-[11.5px] text-text-3">{c.subtitle || kindYear(c.kind, c.year)}</div>
					</button>
				))}
			</div>
			<div className="flex shrink-0 items-center gap-1">
				<button type="button" className="btn" onClick={() => onChoose({ skip: true })}>
					Skip
				</button>
				<button
					type="button"
					title="More"
					aria-label="More"
					aria-haspopup="menu"
					className={`grid h-7 w-[30px] place-items-center rounded-[7px] text-text-2 hover:bg-fill hover:text-text ${menu ? "bg-fill-2" : ""}`}
					onClick={(e) => setMenu(menu ? null : e.currentTarget)}
				>
					<svg viewBox="0 0 16 16" fill="currentColor" className="h-4 w-4">
						<circle cx="3.5" cy="8" r="1.3" />
						<circle cx="8" cy="8" r="1.3" />
						<circle cx="12.5" cy="8" r="1.3" />
					</svg>
				</button>
			</div>
			{menu && (
				<Menu
					anchor={menu}
					align="right"
					items={items}
					onPick={(v) => (v === "manual" ? onChoose({ manual: true }) : more[Number(v)]?.run())}
					onClose={() => setMenu(null)}
				/>
			)}
		</div>
	);
}

/** One row per item: what it'll become, with Change (shows the candidates again) and Skip. A skipped line (often a header) gets no cover. */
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
					<li key={item.id}>
						<div className="flex items-center gap-3 py-1.5">
							{item.state === "skipped" ? (
								<span className="w-[26px] shrink-0" />
							) : (
								<HitCover title={chosen?.title ?? item.title} kind={chosen?.kind ?? item.kind} url={chosen ? (chosen.thumbUrl ?? chosen.coverUrl) : null} width={26} />
							)}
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


// --- bits ----------------------------------------------------------------------------------

function Section({ title, count, hint, children }: { title: string; count: number; hint?: string; children: ReactNode }) {
	return (
		<div className="mt-9">
			<h2 className="sh" title={hint}>
				{title}
				<span>{count}</span>
			</h2>
			{children}
		</div>
	);
}
