import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { numberedChapters } from "../../shared/contents";
import type { Kind } from "../../shared/rpc";
import { api } from "../rpc";
import { useRefreshLibrary } from "../lib/mutations";
import { Dialog } from "./Dialog";

function useContents(workId: string, season: number, enabled: boolean) {
	return useQuery({
		queryKey: ["contents", workId, season],
		queryFn: () => api.getContents({ workId, season }),
		enabled,
		retry: false,
		staleTime: 3600000,
	});
}

export function PartName({ workId, position, season }: { workId: string; position: number | null; season: number | null }) {
	const parts = useContents(workId, season ?? 1, !!position);
	const title = parts.data?.find((r) => r.n === position)?.title;
	return title ? (
		<span className="part-name" title={title}>
			{" "}
			· {title}
		</span>
	) : null;
}

/** A saved position is the last completed chapter/episode. Never reveal the next title by default. */
export function Bookmark({ workId, kind, position, season = 1, className = "bookmark" }: { workId: string; kind: Kind; position?: number | null; season?: number | null; className?: string }) {
	const [open, setOpen] = useState(false);
	const supported = kind === "book" || kind === "show";
	const parts = useContents(workId, season ?? 1, supported && !!position);
	if (!supported) return null;
	const title = parts.data?.find((r) => r.n === position)?.title;
	return (
		<>
			<button
				type="button"
				className={className}
				aria-label={kind === "book" ? "Chapters" : "Episodes"}
				title={kind === "book" ? "Log a chapter" : "Log an episode"}
				aria-haspopup="dialog"
				onClick={(e) => {
					e.stopPropagation();
					setOpen(true);
				}}
			>
				<svg width="13" height="15" viewBox="0 0 13 15" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
					<path d="M2 1.5h9v12L6.5 10 2 13.5z" strokeLinejoin="round" />
				</svg>
				{className === "bookmark" && (title || (kind === "book" ? "Chapters" : "Episodes"))}
			</button>
			{open && createPortal(<Contents workId={workId} book={kind === "book"} close={() => setOpen(false)} />, document.body)}
		</>
	);
}

function Contents({ workId, book, close }: { workId: string; book: boolean; close: () => void }) {
	const detail = useQuery({ queryKey: ["work", workId], queryFn: () => api.getWork({ workId }) });
	const work = detail.data?.work;
	const entry = detail.data?.entry;
	const progress = entry?.progress;
	const unit = book ? "chapter" : "episode";
	const same = (progress?.unit ?? work?.unit) === unit && !progress?.text;
	const last = same ? progress?.value : null;
	const [seasonChoice, choose] = useState<string | null>(null);
	const season = book ? 1 : Number(seasonChoice ?? progress?.season ?? 1);
	const parts = useContents(workId, season, !!work && season >= 1 && season <= 1000);
	const [draft, setDraft] = useState<string | null>(null);
	const [number, setNumber] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const qc = useQueryClient();
	const refresh = useRefreshLibrary();
	const current = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		current.current?.scrollIntoView({ block: "center" });
	}, [parts.data, draft]);
	const pick = async (value: number) => {
		if (!entry || busy || !Number.isSafeInteger(value) || value < 1) return;
		setBusy(true);
		try {
			const r = await api.updateEntry({ entryId: entry.id, patch: { progress: { unit, value, season: book ? null : season, text: null } } });
			if (!r.ok) return setError(r.error);
			refresh();
			close();
		} catch {
			setError("Couldn’t save your place.");
		} finally {
			setBusy(false);
		}
	};
	const fromBook = async (file: File) => {
		setBusy(true);
		setError("");
		try {
			const { epubContents } = await import("../lib/epubContents");
			setDraft(await epubContents(file));
		} catch (e) {
			setError(e instanceof Error ? e.message : "Couldn’t read this EPUB.");
		} finally {
			setBusy(false);
		}
	};
	const saveTitles = async () => {
		if (!work || busy || draft === null) return;
		const chapters = numberedChapters(draft.split("\n"));
		if (draft.trim() && (!chapters.length || chapters.length !== draft.split("\n").filter((x) => x.trim()).length))
			return setError("Use one numbered title per line. Check for repeated numbers or missing titles.");
		setBusy(true);
		try {
			const r = await api.updateWork({ workId, patch: { details: { ...work.details, chapters } } });
			if (!r.ok) return setError(r.error);
			await qc.invalidateQueries({ queryKey: ["contents", workId] });
			refresh();
			setDraft(null);
			setError("");
		} catch {
			setError("Couldn’t save chapter names.");
		} finally {
			setBusy(false);
		}
	};
	return (
		<Dialog
			title={work?.title ?? "Your place"}
			onClose={close}
			holdEdits
			width={484}
			footer={
				<button className="btn" onClick={close}>
					Close
				</button>
			}
		>
			<div className="contents-picker">
				{!entry || !work ? (
					detail.isPending ? (
						"Loading…"
					) : (
						"Couldn’t find this entry."
					)
				) : draft !== null ? (
					<>
						<label>
							Chapter names
							<textarea autoFocus className="field" value={draft} placeholder={"1. First title\n2. Second title"} onChange={(e) => setDraft(e.target.value)} />
						</label>
						<div className="flex gap-2">
							<button className="btn-primary" disabled={busy} onClick={saveTitles}>
								Save titles
							</button>
							<button
								className="btn"
								onClick={() => {
									setDraft(null);
									setError("");
								}}
							>
								Cancel
							</button>
						</div>
					</>
				) : (
					<>
						<form
							onSubmit={(e) => {
								e.preventDefault();
								void pick(Number(number));
							}}
						>
							{!book && (
								<label>
									Season{" "}
									<input className="field" type="number" min="1" max="1000" required value={seasonChoice ?? season} onChange={(e) => choose(e.target.value)} />
								</label>
							)}
							<label>
								{book ? "Last chapter read" : "Last episode watched"}{" "}
								<input data-autofocus className="field" type="number" min="1" required value={number} onChange={(e) => setNumber(e.target.value)} />
							</label>
							<button className="btn-primary" disabled={busy || !number}>
								Log
							</button>
						</form>
						{!same && entry.progressLabel && (
							<p>
								Logging a {unit} replaces “{entry.progressLabel}”.
							</p>
						)}
						{season < 1 || season > 1000 ? null : parts.isPending ? (
							<p>Looking up titles…</p>
						) : parts.data?.length ? (
							<div className="part-list">
								{parts.data.map(({ n, title }) => {
									const saved = n === last && (book || season === (progress?.season ?? 1));
									return (
										<button key={n} ref={saved ? current : null} aria-current={saved} disabled={busy} onClick={() => void pick(n)}>
											<span>{n}</span>
											{title}
											{saved && <b>✓</b>}
										</button>
									);
								})}
							</div>
						) : (
							<p>{parts.error ? "Couldn’t reach the source." : "No titles available here."}</p>
						)}
						{book && (
							<div className="flex gap-4 items-center">
								<label className="btn cursor-pointer">
									Read EPUB contents…
									<input
										aria-label="Read EPUB contents"
										className="sr-only"
										type="file"
										accept=".epub"
										disabled={busy}
										onChange={(e) => {
											const file = e.currentTarget.files?.[0];
											if (file) void fromBook(file);
											e.currentTarget.value = "";
										}}
									/>
								</label>
								<button disabled={busy} className="thread-link" onClick={() => setDraft((parts.data ?? []).map((p) => p.n + ". " + p.title).join("\n"))}>
									{parts.data?.length ? "Edit chapter names" : "Paste numbered contents"}
								</button>
							</div>
						)}
					</>
				)}
				{error && (
					<p role="alert" className="text-danger">
						{error}
					</p>
				)}
			</div>
		</Dialog>
	);
}
