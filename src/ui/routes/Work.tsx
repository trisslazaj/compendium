import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useRouter } from "@tanstack/react-router";
import type { EntryView, HistoryEvent, Kind, Progress, Status, Unit, WorkView } from "../../shared/rpc";
import { api } from "../rpc";
import { useUi } from "../state";
import { Cover } from "../components/Cover";
import { ConfirmDialog } from "../components/Dialog";
import { RatingPicker } from "../components/RatingPicker";
import { WorkForm } from "../components/WorkForm";
import { useKeys } from "../lib/keys";
import { useEntryActions, useRefreshLibrary } from "../lib/mutations";
import { formatDate, KIND_LABEL, relativeDay, ROLE_LABEL, STATUS_LABEL, STATUS_ORDER, stars, UNIT_LABEL, UNIT_PLURAL } from "../lib/format";

export function WorkPage() {
	const { workId } = useParams({ from: "/work/$workId" });
	const data = useQuery({ queryKey: ["work", workId], queryFn: () => api.getWork({ workId }) });
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const router = useRouter();
	const [editing, setEditing] = useState(false);

	useKeys((e) => {
		if (e.key === "Escape") {
			e.preventDefault();
			router.history.back();
		}
	});

	if (data.isLoading) return <p className="px-10 py-9 text-ash">Loading…</p>;
	if (!data.data) return <p className="px-10 py-9 text-ash">This work isn't in your library any more.</p>;
	const { work, entry, history } = data.data;
	const tint = work.coverColor ?? "#3a403d";

	return (
		<div className="relative min-h-full">
			<div
				className="pointer-events-none absolute inset-x-0 top-0 h-[520px] opacity-60"
				style={{ background: `radial-gradient(ellipse 70% 100% at 20% 0%, ${tint}38 0%, transparent 70%)` }}
			/>
			<div className="relative mx-auto flex max-w-6xl gap-10 px-10 py-9">
				<aside className="w-[300px] shrink-0">
					<button type="button" onClick={() => router.history.back()} className="mb-6 text-sm text-ash hover:text-bone">
						← Back <kbd className="ml-1 font-mono text-[11px] text-ash-dim">esc</kbd>
					</button>
					<Cover
						title={work.title}
						kind={work.kind}
						src={work.cover.full}
						width={300}
						dashed={entry?.provisional}
						className="shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85)]"
					/>
					{work.editable && (
						<button type="button" onClick={() => setEditing(true)} className="mt-4 w-full border border-seam px-3 py-1.5 text-sm text-ash hover:text-bone">
							Edit details
						</button>
					)}
				</aside>

				<div className="min-w-0 flex-1">
					<Header work={work} />
					{entry ? (
						<EntryPanel work={work} entry={entry} tiers={meta.data?.tiers ?? []} />
					) : (
						<p className="mt-8 text-ash">Not in your library.</p>
					)}
					<Credits work={work} />
					<MediaDetails work={work} />
					{work.synopsis && <Synopsis text={work.synopsis} />}
					{entry && <History events={history} kind={work.kind} />}
				</div>
			</div>
			{editing && <WorkForm work={work} onClose={() => setEditing(false)} />}
		</div>
	);
}

// --- header and metadata -------------------------------------------------------------

function Header({ work }: { work: WorkView }) {
	const units =
		work.kind === "show" && work.seasonEpisodes
			? `${work.seasonEpisodes.length} season${work.seasonEpisodes.length === 1 ? "" : "s"} · ${work.seasonEpisodes.reduce((a, b) => a + b, 0)} episodes`
			: work.totalUnits && work.unit !== "none"
				? `${work.totalUnits} ${UNIT_PLURAL[work.unit]}`
				: null;
	return (
		<div className="mt-9">
			<div className="flex items-center gap-3 text-xs uppercase tracking-[0.3em] text-ash">
				<span>{KIND_LABEL[work.kind]}</span>
				{work.source === "manual" && <span className="text-ash-dim">added by hand</span>}
			</div>
			<h1 className="mt-2 text-5xl leading-[1.05] tracking-wide text-bone">{work.title}</h1>
			{work.altTitles.length > 0 && <p className="mt-2 text-ash">{work.altTitles.join(" · ")}</p>}
			<p className="mt-3 flex flex-wrap gap-x-4 text-sm text-ash">
				{work.releaseDate && <span>Released {formatDate(work.releaseDate)}</span>}
				{work.releaseStatus && <span className="capitalize">{work.releaseStatus}</span>}
				{units && <span>{units}</span>}
			</p>
			{work.genres.length > 0 && (
				<div className="mt-4 flex flex-wrap gap-1.5">
					{work.genres.map((g) => (
						<span key={g} className="border border-seam px-2 py-0.5 text-xs text-ash">
							{g}
						</span>
					))}
				</div>
			)}
		</div>
	);
}

function Credits({ work }: { work: WorkView }) {
	if (!work.creators.length) {
		return (
			<Section title="Who made it">
				<p className="text-sm text-ash-dim">
					{work.editable ? "Nobody added yet. Use Edit details, or wait for the sources (M2) to fill this in." : "No credits from the source."}
				</p>
			</Section>
		);
	}
	const byRole = new Map<string, string[]>();
	for (const c of work.creators) byRole.set(c.role, [...(byRole.get(c.role) ?? []), c.name]);
	return (
		<Section title="Who made it">
			<dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 text-sm">
				{[...byRole].map(([role, names]) => (
					<Row key={role} label={ROLE_LABEL[role] ?? role}>
						{names.join(", ")}
					</Row>
				))}
			</dl>
		</Section>
	);
}

function MediaDetails({ work }: { work: WorkView }) {
	const d = work.details;
	const blocks: ReactNode[] = [];
	if (d.cast?.length)
		blocks.push(
			<Section key="cast" title={work.kind === "anime" ? "Voice cast" : "Cast"}>
				<div className="grid grid-cols-2 gap-x-8 gap-y-1.5 text-sm lg:grid-cols-3">
					{d.cast.slice(0, 18).map((c) => (
						<div key={c.name + c.character}>
							<span className="text-bone">{c.name}</span>
							{c.character && <span className="text-ash"> as {c.character}</span>}
						</div>
					))}
				</div>
			</Section>,
		);
	if (work.kind === "show" && work.seasonEpisodes?.length)
		blocks.push(
			<Section key="seasons" title="Seasons">
				<div className="flex flex-wrap gap-2 text-sm">
					{work.seasonEpisodes.map((n, i) => (
						<span key={i} className="border border-seam px-2.5 py-1 text-ash">
							<span className="text-bone">S{i + 1}</span> · {n} ep
						</span>
					))}
				</div>
			</Section>,
		);
	const facts: [string, ReactNode][] = [];
	if (d.runtime_minutes) facts.push(["Runtime", `${Math.floor(d.runtime_minutes / 60)}h ${d.runtime_minutes % 60}m`]);
	if (d.network) facts.push(["Network", d.network]);
	if (d.magazine) facts.push(["Serialised in", d.magazine]);
	if (d.pages) facts.push(["Pages", d.pages]);
	if (d.platforms?.length) facts.push(["Platforms", d.platforms.join(", ")]);
	if (facts.length)
		blocks.push(
			<Section key="facts" title="Details">
				<dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 text-sm">
					{facts.map(([k, v]) => (
						<Row key={k} label={k}>
							{v}
						</Row>
					))}
				</dl>
			</Section>,
		);
	if (d.tracks?.length)
		blocks.push(
			<Section key="tracks" title="Tracklist">
				<ol className="flex flex-col gap-1 text-sm">
					{d.tracks.map((t) => (
						<li key={t.n} className="flex gap-3">
							<span className="w-6 text-right font-mono text-ash-dim">{t.n}</span>
							<span className="text-bone">{t.title}</span>
							{t.seconds && (
								<span className="ml-auto font-mono text-ash-dim">
									{Math.floor(t.seconds / 60)}:{String(t.seconds % 60).padStart(2, "0")}
								</span>
							)}
						</li>
					))}
				</ol>
			</Section>,
		);
	return <>{blocks}</>;
}

function Synopsis({ text }: { text: string }) {
	const [open, setOpen] = useState(false);
	return (
		<Section title="Synopsis">
			<p
				className="max-w-prose text-sm leading-relaxed text-ash"
				style={open ? undefined : { display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}
			>
				{text}
			</p>
			<button type="button" className="mt-1 text-xs text-ash-dim hover:text-bone" onClick={() => setOpen(!open)}>
				{open ? "Less" : "More"}
			</button>
		</Section>
	);
}

// --- your entry ----------------------------------------------------------------------

function EntryPanel({ work, entry, tiers }: { work: WorkView; entry: EntryView; tiers: { rating: number; label: string }[] }) {
	const navigate = useNavigate();
	const refresh = useRefreshLibrary();
	const { toast } = useUi();
	const rating = useRef<HTMLDivElement>(null);
	const noteRef = useRef<HTMLTextAreaElement>(null);
	const [prompt, setPrompt] = useState<"rating" | "end" | null>(null);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const actions = useEntryActions({ onConfirmRating: () => setPrompt("rating"), onReachedEnd: () => setPrompt("end") });
	const set = (patch: Parameters<typeof actions.update>[1]) => actions.update(entry.id, patch);
	const label = entry.rating ? tiers.find((t) => t.rating === entry.rating)?.label ?? null : null;
	const unit: Unit = entry.progress.unit ?? work.unit;

	useKeys((e) => {
		const map: Record<string, () => void> = {
			r: () => rating.current?.focus(),
			l: () => set({ loved: !entry.loved }),
			p: () => (entry.rating === null ? toast("Rate it first; provisional only applies to a rating.") : set({ provisional: !entry.provisional })),
			b: () => set({ status: "backlog" }),
			s: () => set({ status: "in_progress" }),
			c: () => set({ status: "completed" }),
			e: () => noteRef.current?.focus(),
			"=": () => actions.bump(entry.id, 1),
			"+": () => actions.bump(entry.id, 1),
			".": () => actions.bump(entry.id, 0.5),
		};
		const fn = map[e.key];
		if (fn) {
			e.preventDefault();
			fn();
		}
	});

	return (
		<section className="mt-8 border border-seam bg-concrete/80 p-6">
			{prompt === "rating" && (
				<Banner>
					Finished. Keep {entry.rating ? <span className="text-bone">{stars(entry.rating)}</span> : "the rating"}, or change it?
					<BannerButton onClick={() => setPrompt(null)}>Keep</BannerButton>
					<BannerButton onClick={() => (setPrompt(null), rating.current?.focus())}>Change</BannerButton>
				</Banner>
			)}
			{prompt === "end" && (
				<Banner>
					That's the last known {UNIT_LABEL[unit].toLowerCase()}.
					<BannerButton onClick={() => (setPrompt(null), set({ status: "completed" }))}>Mark completed</BannerButton>
					<BannerButton onClick={() => setPrompt(null)}>Not yet</BannerButton>
				</Banner>
			)}

			<div className="flex flex-wrap gap-1">
				{STATUS_ORDER.map((s) => (
					<button
						key={s}
						type="button"
						onClick={() => set({ status: s })}
						className={`border px-2.5 py-1 text-[13px] ${entry.status === s ? "border-rust bg-rust/20 text-bone" : "border-seam text-ash hover:text-bone"}`}
					>
						{STATUS_LABEL[s]}
					</button>
				))}
			</div>

			<div className="mt-6 grid grid-cols-[8rem_1fr] items-center gap-x-4 gap-y-5">
				<span className={label_}>Progress</span>
				<ProgressStepper work={work} entry={entry} onChange={(p) => set({ progress: p })} onBump={(d) => actions.bump(entry.id, d)} />

				<span className={label_}>Rating</span>
				<div>
					<RatingPicker ref={rating} value={entry.rating} provisional={entry.provisional} label={label} onChange={(r) => set({ rating: r })} />
					{entry.rating === 9 && <p className="mt-2 text-sm text-ash">Would you hand this to someone who doesn't like the genre?</p>}
					{entry.rating !== null && (
						<label className="mt-2 flex items-center gap-2 text-sm text-ash">
							<input type="checkbox" checked={entry.provisional} onChange={(e) => set({ provisional: e.target.checked })} />
							Provisional <span className="text-ash-dim">(not finished yet; left out of stats averages)</span>
						</label>
					)}
				</div>

				{entry.rating === 10 && (
					<>
						<span className={label_}>What did it change?</span>
						<TextField value={entry.why} placeholder="Say it in a line or two." onSave={(v) => set({ why: v })} />
					</>
				)}

				<span className={label_}>♥</span>
				<button
					type="button"
					onClick={() => set({ loved: !entry.loved })}
					className={`w-fit border px-3 py-1 text-sm ${entry.loved ? "border-rust bg-rust/20 text-bone" : "border-seam text-ash hover:text-bone"}`}
				>
					{entry.loved ? "♥ Loved" : "♡ Not loved"} <kbd className="ml-1 font-mono text-[11px] text-ash-dim">l</kbd>
				</button>

				<span className={label_}>Note</span>
				<TextField ref={noteRef} value={entry.note} placeholder="yes it's slop" onSave={(v) => set({ note: v })} />

				<span className={label_}>Owned</span>
				<label className="flex items-center gap-2 text-sm text-ash">
					<input type="checkbox" checked={entry.owned} onChange={(e) => set({ owned: e.target.checked })} /> I own a copy
				</label>

				<span className={label_}>Dates</span>
				<div className="flex items-center gap-3 text-sm text-ash">
					<DateInput value={entry.startedOn} onChange={(v) => set({ startedOn: v })} /> started
					<DateInput value={entry.finishedOn} onChange={(v) => set({ finishedOn: v })} /> finished
					{entry.timesCompleted > 1 && <span className="text-ash-dim">· finished {entry.timesCompleted} times</span>}
				</div>
			</div>

			<div className="mt-7 flex gap-2 border-t border-seam pt-5">
				{(entry.status === "completed" || entry.timesCompleted > 0) && entry.status !== "in_progress" && (
					<button type="button" onClick={() => actions.reread(entry.id)} className={smallButton}>
						Start reread
					</button>
				)}
				<button type="button" onClick={() => setConfirmDelete(true)} className={`${smallButton} ml-auto hover:!text-rust-hot`}>
					Remove from library
				</button>
			</div>
			{confirmDelete && (
				<ConfirmDialog
					title="Remove from library"
					body={
						<>
							Remove <span className="text-bone">{work.title}</span> and its whole history? This can't be undone.
						</>
					}
					confirm="Remove"
					onClose={() => setConfirmDelete(false)}
					onConfirm={async () => {
						await api.deleteEntry({ entryId: entry.id });
						refresh();
						toast(`Removed ${work.title}.`);
						navigate({ to: "/library" });
					}}
				/>
			)}
		</section>
	);
}

function ProgressStepper({
	work,
	entry,
	onChange,
	onBump,
}: {
	work: WorkView;
	entry: EntryView;
	onChange: (p: Partial<Progress> | null) => void;
	onBump: (d: 1 | 0.5) => void;
}) {
	const unit: Unit = entry.progress.unit ?? work.unit;
	const [text, setText] = useState(entry.progress.text ?? "");
	useEffect(() => setText(entry.progress.text ?? ""), [entry.progress.text]);
	if (unit === "none" && !entry.progress.text) return <span className="text-sm text-ash-dim">{KIND_LABEL[work.kind]}s don't track progress.</span>;
	const isShow = work.kind === "show";
	const half = unit === "chapter" || unit === "volume";
	return (
		<div className="flex flex-wrap items-center gap-2">
			{isShow && (
				<NumberBox label="S" value={entry.progress.season} onCommit={(v) => onChange({ season: v, text: null })} />
			)}
			<NumberBox label={isShow ? "E" : unitShort(unit)} value={entry.progress.value} step={half ? 0.5 : 1} onCommit={(v) => onChange({ value: v, text: null })} />
			<button type="button" onClick={() => onBump(1)} className={smallButton} title="= or +">
				+1
			</button>
			{half && (
				<button type="button" onClick={() => onBump(0.5)} className={smallButton} title=".">
					+½
				</button>
			)}
			{!isShow && (
				<select
					value={unit}
					onChange={(e) => onChange({ unit: e.target.value as Unit })}
					className="border border-seam bg-niche px-2 py-1 text-xs text-ash outline-none"
					title="Count this one in…"
				>
					{(["chapter", "episode", "volume", "page"] as Unit[]).map((u) => (
						<option key={u} value={u}>
							{UNIT_LABEL[u]}s
						</option>
					))}
				</select>
			)}
			{work.totalUnits && !isShow && <span className="text-sm text-ash-dim">of {work.totalUnits}</span>}
			<input
				value={text}
				onChange={(e) => setText(e.target.value)}
				onBlur={() => text !== (entry.progress.text ?? "") && onChange({ text: text || null })}
				onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
				placeholder="or a note, like: progress on Stremio"
				className="ml-2 w-64 border border-seam bg-niche px-2 py-1 text-xs text-bone placeholder:text-ash-dim outline-none focus:border-steel-hi"
			/>
		</div>
	);
}

const unitShort = (u: Unit) => ({ chapter: "Ch.", episode: "Ep.", volume: "Vol.", page: "p.", track: "Track", none: "" })[u];

function NumberBox({ label, value, step = 1, onCommit }: { label: string; value: number | null; step?: number; onCommit: (v: number | null) => void }) {
	const [draft, setDraft] = useState(value?.toString() ?? "");
	useEffect(() => setDraft(value?.toString() ?? ""), [value]);
	const commit = () => {
		const v = draft.trim() === "" ? null : Number(draft);
		if (v !== null && (Number.isNaN(v) || v < 0)) return setDraft(value?.toString() ?? "");
		if (v !== value) onCommit(v);
	};
	return (
		<label className="flex items-center gap-1 text-sm text-ash">
			{label}
			<input
				value={draft}
				onChange={(e) => setDraft(e.target.value)}
				onBlur={commit}
				onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
				inputMode="decimal"
				step={step}
				className="w-16 border border-seam bg-niche px-2 py-1 text-center font-mono text-sm text-bone outline-none focus:border-steel-hi"
			/>
		</label>
	);
}

const TextField = ({ ref, value, placeholder, onSave }: { ref?: Ref<HTMLTextAreaElement>; value: string | null; placeholder: string; onSave: (v: string | null) => void }) => {
	const [draft, setDraft] = useState(value ?? "");
	useEffect(() => setDraft(value ?? ""), [value]);
	return (
		<textarea
			ref={ref}
			value={draft}
			placeholder={placeholder}
			rows={Math.min(5, Math.max(1, draft.split("\n").length))}
			onChange={(e) => setDraft(e.target.value)}
			onBlur={() => draft !== (value ?? "") && onSave(draft.trim() ? draft : null)}
			onKeyDown={(e) => {
				if (e.key === "Enter" && !e.shiftKey) {
					e.preventDefault();
					e.currentTarget.blur();
				}
				if (e.key === "Escape") {
					setDraft(value ?? "");
					e.currentTarget.blur();
				}
			}}
			className="w-full max-w-xl resize-none border border-seam bg-niche px-3 py-1.5 text-sm text-bone placeholder:text-ash-dim outline-none focus:border-steel-hi"
		/>
	);
};

/** Plain text, not <input type="date">: WebKit draws today's date inside an empty date field, which looks set. */
function DateInput({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
	const [draft, setDraft] = useState(value ?? "");
	const [bad, setBad] = useState(false);
	useEffect(() => setDraft(value ?? ""), [value]);
	const commit = () => {
		const v = draft.trim();
		if (v === (value ?? "")) return setBad(false);
		if (v === "") return onChange(null);
		const ok = /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v).getTime());
		setBad(!ok);
		if (ok) onChange(v);
	};
	return (
		<input
			value={draft}
			placeholder="not set"
			onChange={(e) => setDraft(e.target.value)}
			onBlur={commit}
			onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
			title="YYYY-MM-DD"
			className={`w-28 border bg-niche px-2 py-0.5 font-mono text-xs text-bone placeholder:text-ash-dim outline-none focus:border-steel-hi ${bad ? "border-rust-hot" : "border-seam"}`}
		/>
	);
}

// --- history -------------------------------------------------------------------------

function History({ events, kind }: { events: HistoryEvent[]; kind: Kind }) {
	const [open, setOpen] = useState(false);
	const shown = open ? events : events.slice(0, 3);
	return (
		<Section title={`History (${events.length})`}>
			<ol className="flex flex-col gap-1.5 text-sm">
				{shown.map((e) => (
					<li key={e.id} className="flex gap-4">
						<span className="w-28 shrink-0 text-ash-dim">{relativeDay(e.at)}</span>
						<span className="text-ash">{describe(e, kind)}</span>
						{e.origin !== "app" && <span className="text-xs text-ash-dim">({e.origin})</span>}
					</li>
				))}
			</ol>
			{events.length > 3 && (
				<button type="button" className="mt-2 text-xs text-ash-dim hover:text-bone" onClick={() => setOpen(!open)}>
					{open ? "Show less" : `Show all ${events.length}`}
				</button>
			)}
		</Section>
	);
}

function describe(e: HistoryEvent, kind: Kind): string {
	const p = (v: unknown) => {
		const x = v as Progress | null;
		if (!x) return "nothing";
		if (x.text) return `“${x.text}”`;
		if (x.value === null) return "nothing";
		const u = x.unit ?? (kind === "show" || kind === "anime" ? "episode" : kind === "light_novel" ? "volume" : "chapter");
		return x.season !== null && u === "episode" ? `S${x.season} E${x.value}` : `${unitShort(u)} ${x.value}`;
	};
	switch (e.type) {
		case "created":
			return `Added as ${STATUS_LABEL[(e.to as { status: Status }).status]}`;
		case "status":
			return `${STATUS_LABEL[e.from as Status]} → ${STATUS_LABEL[e.to as Status]}`;
		case "progress":
			return `Progress ${p(e.from)} → ${p(e.to)}`;
		case "rating":
			return e.to === null ? "Rating cleared" : `Rated ${stars(e.to as number)}${e.from ? ` (was ${stars(e.from as number)})` : ""}`;
		case "provisional":
			return e.to ? "Rating marked provisional" : "Rating made final";
		case "loved":
			return e.to ? "♥ Loved" : "♥ removed";
		case "owned":
			return e.to ? "Marked as owned" : "No longer owned";
		case "note":
			return e.to ? `Note: “${e.to}”` : "Note cleared";
		case "why":
			return e.to ? `What it changed: “${e.to}”` : "“What it changed” cleared";
		case "dates":
			return "Dates changed";
		case "reread":
			return `Started pass ${(e.to as { pass: number }).pass}`;
		default:
			return e.type;
	}
}

// --- small pieces --------------------------------------------------------------------

const label_ = "text-xs uppercase tracking-[0.2em] text-ash";
const smallButton = "border border-seam px-2.5 py-1 text-[13px] text-ash hover:border-steel-hi hover:text-bone";

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="mt-9">
			<h2 className="mb-3 text-xs uppercase tracking-[0.3em] text-ash">{title}</h2>
			{children}
		</section>
	);
}

function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<>
			<dt className="text-ash-dim">{label}</dt>
			<dd className="text-bone">{children}</dd>
		</>
	);
}

function Banner({ children }: { children: ReactNode }) {
	return <div className="mb-5 flex items-center gap-3 border border-rust/60 bg-rust/10 px-4 py-2.5 text-sm text-ash">{children}</div>;
}

function BannerButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
	return (
		<button type="button" onClick={onClick} className="border border-seam px-2.5 py-0.5 text-[13px] text-bone hover:border-rust">
			{children}
		</button>
	);
}
