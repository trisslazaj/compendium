import { useEffect, useRef, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { readCommand } from "../../../shared/command";
import type { CatalogHit, CommandPick, CommandPlan, Kind } from "../../../shared/rpc";
import { useRefreshLibrary } from "../../lib/mutations";
import { api } from "../../rpc";
import { useUiActions, useUiValues, type Notice, type NotifyOptions } from "../../state";
import { useSourceSearch } from "../FindOnSources";
import { rowKey, type Row } from "./rows";

// Commands in the ⌘K bar: "read tbate 250", "finish dune 4.5 2019", "add blood meridian". The core
// reads the text and answers with a plan: the rows to choose from, Tab's completion and the line
// that says what ↩ records (src/core/command.ts). Running asks for the plan once more and runs it
// only if that line is still the same, so what was shown is what happens.

/** How long Undo stays offered: the pill's own time for a notice with a button (state.tsx). */
const UNDO_MS = 9000;

export interface CommandLine {
	text: string;
	/** run: ↩ does this. wait: sources are being searched. why: ↩ does nothing, and this says why. */
	tone: "run" | "wait" | "why";
}

/**
 * The app's notices, when this palette sits inside the UiProvider. The system-wide bar's window may
 * not have one, so the palette works without it (its own footer still says what happened).
 */
function useNoticeBoard(): { notice: Notice | null; notify: (text: string, opts?: NotifyOptions) => void } | null {
	try {
		const { notice } = useUiValues();
		return { notice, notify: useUiActions().notify };
	} catch {
		return null;
	}
}

const asHit = (h: CatalogHit): CommandPick => ({ hit: { source: h.source, sourceId: h.sourceId, kind: h.kind, title: h.title, altTitles: h.altTitles } });

export function useCommand(opts: {
	q: string;
	/** The Tab scope's kinds; a prefix in the text beats it (the core reads that). */
	scope: Kind[] | null;
	prefixes: Record<string, Kind>;
	setQ: (q: string) => void;
	setMsg: (msg: ReactNode) => void;
	openWork: (workId: string) => void;
	focusInput: () => void;
}) {
	const { q, scope, setQ, setMsg } = opts;
	const refresh = useRefreshLibrary();
	const board = useNoticeBoard();
	const words = readCommand(q, opts.prefixes);
	const active = words !== null;
	const scopeKey = scope ? scope.join(",") : "all";

	// The plan for the text alone: its rows (library matches) and, when nothing matches, what to search.
	const base = useQuery({
		queryKey: ["palette", "command", q, scopeKey],
		queryFn: () => api.planCommand({ text: q, kinds: scope }),
		enabled: active,
		placeholderData: keepPreviousData,
	});
	const basePlan = active ? (base.data ?? null) : null;
	const search = basePlan?.search ?? null;
	const sources = useSourceSearch(search?.query ?? "", search?.kinds ?? null, { delay: 250 });

	const rows: Row[] = [];
	if (search) for (const g of sources.groups) for (const hit of g.hits.slice(0, 6)) rows.push({ type: "hit", group: `Add · ${g.name}`, hit });
	else for (const card of basePlan?.candidates ?? []) rows.push({ type: "card", group: "In Your Library", card });

	// The row ↑ ↓ picked, by identity, so it stays picked while the rest of the command is typed.
	const [pickKey, setPickKey] = useState<string | null>(null);
	const found = rows.findIndex((r) => rowKey(r) === pickKey);
	const selIdx = found < 0 ? 0 : found;
	const selected = rows[selIdx];
	// The first library row is the plan's own best match; anything else is planned again with the pick.
	let pick: CommandPick | null = null;
	if (selected?.type === "hit") pick = asHit(selected.hit);
	else if (selected?.type === "card" && selIdx > 0) pick = { entryId: selected.card.entryId };
	const picked = useQuery({
		queryKey: ["palette", "command", q, scopeKey, pick && selected ? rowKey(selected) : ""],
		queryFn: () => api.planCommand({ text: q, kinds: scope, pick }),
		enabled: active && pick !== null,
		placeholderData: keepPreviousData,
	});
	// While the next plan loads, the line keeps the last one for a moment rather than blinking empty;
	// Tab's completion only ever shows for exactly this text. ↩ asks for a fresh plan either way.
	const shown: CommandPlan | null = active ? ((pick ? picked.data : base.data) ?? null) : null;
	const plan = shown && shown.text === q ? shown : null;

	let line: CommandLine | null = null;
	if (shown?.preview && !shown.problem) line = { text: shown.preview, tone: "run" };
	else if (search && !rows.length) {
		line = sources.searching
			? { text: `Nothing in your library matches “${search.query}”. Looking on the sources…`, tone: "wait" }
			: { text: `Nothing called “${search.query}” in your library or on the sources.`, tone: "why" };
	} else if (shown?.problem) line = { text: shown.problem, tone: "why" };

	// --- undo ------------------------------------------------------------------------------
	const [undoable, setUndoable] = useState<{ token: string; run: () => void } | null>(null);
	useEffect(() => {
		if (!undoable) return;
		const t = setTimeout(() => setUndoable(null), UNDO_MS);
		return () => clearTimeout(t);
	}, [undoable]);
	// Only while its pill is up: another notice replacing it, or its own Undo, ends the offer.
	const undoLive = undoable !== null && (!board || board.notice?.action?.run === undoable.run);

	const undo = async (token: string) => {
		setUndoable(null);
		try {
			const r = await api.undoCommand({ token });
			refresh();
			if (r.ok) {
				board?.notify("Undone.");
				setMsg("Undone.");
			} else {
				board?.notify(r.error, { tone: "error" });
				setMsg(<span className="text-danger">{r.error}</span>);
			}
		} catch (e) {
			setMsg(<span className="text-danger">{e instanceof Error ? e.message : String(e)}</span>);
		}
		opts.focusInput();
	};

	// --- running ---------------------------------------------------------------------------
	const [busy, setBusy] = useState(false);
	// A ref too, so a second ↩ in the same moment can't start a second run.
	const running = useRef(false);
	const latest = useRef(q);
	latest.current = q;

	const run = async () => {
		if (!active || running.current) return;
		const req = { text: q, kinds: scope, pick };
		running.current = true;
		setBusy(true);
		try {
			// The line as it stands now, never a cached one: ↩ right after typing still runs what's typed.
			const now = await api.planCommand(req);
			if (now.problem || now.preview === null) return;
			if (now.target && "hit" in now.target) setMsg(<span className="text-text-2">Adding…</span>);
			const r = await api.runCommand({ ...req, expect: now.preview });
			if (!r.ok) {
				setMsg(<span className="text-danger">{r.error}</span>);
				return refresh();
			}
			refresh();
			if (r.open) return opts.openWork(r.open);
			// Done: the bar clears for the next command (unless you've started typing one while an add
			// was fetching), and the pill offers Undo for a while.
			if (latest.current === req.text) {
				setQ("");
				setPickKey(null);
			}
			setMsg(r.message);
			if (r.undo) {
				const token = r.undo;
				const action = { token, run: () => void undo(token) };
				setUndoable(action);
				board?.notify(r.message, { action: { label: "Undo", run: action.run }, ms: UNDO_MS });
			} else board?.notify(r.message);
		} catch (e) {
			setMsg(<span className="text-danger">{e instanceof Error ? e.message : String(e)}</span>);
		} finally {
			running.current = false;
			setBusy(false);
		}
	};

	return {
		/** The text is a command. */
		active,
		plan,
		rows,
		selIdx,
		/** Tab's completion, when there's one for exactly this text. */
		ghost: plan?.ghost ?? null,
		line,
		busy,
		search,
		sources,
		undoLive,
		undo: () => undoable && undoable.run(),
		run,
		/** ↑ ↓: another row. */
		move: (delta: 1 | -1) => {
			const next = rows[Math.min(rows.length - 1, Math.max(0, selIdx + delta))];
			if (next) setPickKey(rowKey(next));
		},
		/** A click: with no title typed yet it fills one in, else it picks the row. */
		choose: (i: number) => {
			const row = rows[i];
			if (!row) return;
			if (row.type === "card" && words && !words.words.length) setQ(`${q}${row.card.title} `);
			else setPickKey(rowKey(row));
			opts.focusInput();
		},
	};
}
