import { useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { readCommand } from "../../../shared/command";
import type { CommandAction, CommandPick, CommandPlan, Kind } from "../../../shared/rpc";
import { api } from "../../rpc";
import { useSourceSearch } from "../FindOnSources";
import type { Line } from "./EffectLine";
import { rowKey, rowPick, type Row, type TitleRow } from "./rows";
import type { Runner } from "./useRunner";

// Commands in the ⌘K bar, typed as chips: the action, the title, then the amount ("read", "The
// Beginning After the End", "250"). The chips are only ever turned into text for the core, which
// reads it and answers with a plan: the rows to choose from and exactly what ↩ records
// (src/core/command.ts). Once the title is a chip, the text says where it ends (titleEnd) and which
// work it is (pick), so the core reads the command exactly as the chips show it. Running asks for
// the plan once more and runs it only if it still says the same, so what was shown is what happens
// (palette/useRunner, which notes share).

/** The action chip: the word as typed ("Watched"), and what it does. */
export interface ActionChip {
	word: string;
	action: CommandAction;
}

/** The title chip: the work the command is about, settled. */
export interface TitleChip {
	row: TitleRow;
	/** Its title, as the chip shows it and the command's text carries it. */
	title: string;
	/** Another work in view has the same title: the chip names the kind too. */
	shared: boolean;
}

/**
 * "add" looks on the sources while a title is typed even when your library has a match: it's how
 * things get added. "start" and "finish" are usually about something you already have, so they look
 * on the sources only when nothing in your library matches (the plan says so, in `search`).
 */
const ALWAYS_ON_SOURCES: ReadonlySet<CommandAction> = new Set(["add"]);

/** The command's text for the core, from the chips and what's typed after them; titleEnd once the title is a chip. */
export function commandText(action: ActionChip, title: TitleChip | null, typed: string): { text: string; titleEnd: number | null } {
	if (!title) return { text: `${action.word} ${typed}`, titleEnd: null };
	const head = `${action.word} ${title.title}`;
	const amount = typed.trimStart();
	return { text: amount ? `${head} ${amount}` : head, titleEnd: head.length };
}

export function useCommand(o: {
	action: ActionChip | null;
	title: TitleChip | null;
	/** What's typed in the segment after the chips. */
	input: string;
	/** A value highlighted under the amount segment: planned (and run) in place of what's typed. */
	amount: string | null;
	prefixes: Record<string, Kind>;
	/** ↩, and Undo after it. */
	runner: Runner;
}) {
	const active = o.action !== null;
	const typingTitle = active && !o.title;
	const req = o.action ? commandText(o.action, o.title, o.input) : { text: "", titleEnd: null };
	const chipPick = o.title ? rowPick(o.title.row) : null;
	const chipKey = o.title ? rowKey(o.title.row) : null;

	// The plan for what's typed: in the title segment its rows (library matches) and, when nothing
	// matches, what to search; in the amount segment, the plan for the chips and the amount.
	const base = useQuery({
		queryKey: ["palette", "command", req.text, req.titleEnd, chipKey],
		queryFn: () => api.planCommand({ text: req.text, kinds: null, pick: chipPick, titleEnd: req.titleEnd }),
		enabled: active,
		placeholderData: keepPreviousData,
	});
	const basePlan = active ? (base.data ?? null) : null;
	const fresh = basePlan?.text === req.text ? basePlan : null;

	// The title as typed so far (prefix and arguments left out), for the sources.
	const cmd = typingTitle ? readCommand(req.text, o.prefixes) : null;
	const typedTitle = cmd ? req.text.slice(cmd.restAt, fresh?.titleEnd ?? undefined).trim() : "";
	const search: CommandPlan["search"] = !typingTitle
		? null
		: (basePlan?.search ?? (ALWAYS_ON_SOURCES.has(o.action!.action) && typedTitle ? { query: typedTitle, kinds: cmd?.kind ? [cmd.kind] : null } : null));
	const sources = useSourceSearch(search?.query ?? "", search?.kinds ?? null, { delay: 250 });

	const rows: Row[] = [];
	if (typingTitle) {
		const cards = basePlan?.candidates ?? [];
		for (const card of cards) rows.push({ type: "card", group: "In Your Library", card });
		// A hit that's one of those rows already isn't shown twice.
		const mine = new Set(cards.map((c) => c.entryId));
		if (search) {
			for (const g of sources.groups) {
				for (const hit of g.hits.slice(0, 6)) if (!hit.inLibrary?.entryId || !mine.has(hit.inLibrary.entryId)) rows.push({ type: "hit", group: g.name, hit });
			}
		}
		// Not on the sources at all: adding it by hand is the way, at the end of the list.
		if (search && typedTitle && !sources.searching) rows.push({ type: "manual", group: "" });
	}

	// The row ↑ ↓ picked, by identity, so it stays picked while the rest is typed.
	const [pickKey, setPickKey] = useState<string | null>(null);
	const found = rows.findIndex((r) => rowKey(r) === pickKey);
	const selIdx = typingTitle ? Math.max(0, found) : -1;
	const selected = typingTitle ? rows[selIdx] : undefined;
	// The first library row is the plan's own best match; anything else is planned again with the pick.
	let pick: CommandPick | null = null;
	if (selected?.type === "hit" || (selected?.type === "card" && selIdx > 0)) pick = rowPick(selected);

	// The variant the line shows: another title row, or a value highlighted under the amount.
	const shownReq = o.action && o.title && o.amount !== null ? commandText(o.action, o.title, o.amount) : req;
	const variant = typingTitle ? (pick ? rowKey(selected!) : null) : o.amount;
	const picked = useQuery({
		queryKey: ["palette", "command", shownReq.text, shownReq.titleEnd, chipKey, variant],
		queryFn: () => api.planCommand({ text: shownReq.text, kinds: null, pick: pick ?? chipPick, titleEnd: shownReq.titleEnd }),
		enabled: active && variant !== null,
		placeholderData: keepPreviousData,
	});
	// While the next plan loads, the line keeps the last one for a moment rather than blinking empty;
	// `plan` is only ever the plan for exactly this text. ↩ asks for a fresh plan either way.
	const shown: CommandPlan | null = active ? ((variant !== null ? picked.data : base.data) ?? null) : null;
	const plan = shown && shown.text === shownReq.text ? shown : null;
	const hits = rows.some((r) => r.type === "hit");

	let line: Line | null = null;
	if (active) {
		if (selected?.type === "manual") line = { tone: "manual", text: `Add “${typedTitle}” by hand, in a form` };
		else if (shown?.effect && !shown.problem) line = { tone: "run", effect: shown.effect };
		else if (basePlan?.search && !rows.some((r) => r.type === "card") && !hits) {
			line = sources.searching
				? { tone: "wait", text: `Nothing in your library matches “${basePlan.search.query}”. Looking on the sources…` }
				: { tone: "why", text: `Nothing called “${basePlan.search.query}” in your library or on the sources.` };
		} else if (shown?.problem) line = { tone: shown.target ? "why" : "ask", text: shown.problem };
	}
	// The work the line is about: the row it was planned with, or the title chip.
	const subject: TitleRow | null = o.title ? o.title.row : selected && selected.type !== "manual" && shown?.target ? selected : null;

	// --- running ---------------------------------------------------------------------------
	const latest = useRef(shownReq.text);
	latest.current = shownReq.text;

	const run = async () => {
		if (!active) return;
		const r0 = { text: shownReq.text, kinds: null, pick: pick ?? chipPick, titleEnd: shownReq.titleEnd };
		await o.runner.run(r0, { current: () => latest.current === r0.text, cleared: () => setPickKey(null) });
	};

	return {
		active,
		/** The plan for exactly what the chips and the field say (or the highlighted variant). */
		plan,
		/** The plan for what's typed, before any row or value is picked; only when it's for exactly this text. */
		fresh,
		/** The same, kept from the last keystroke while the next one loads (for what doesn't change as you type: the next unit). */
		typed: basePlan,
		rows,
		selIdx,
		selected,
		line,
		subject,
		busy: o.runner.busy,
		/** The sources search behind the title rows, when there is one. */
		search,
		sources,
		run,
		/** ↑ ↓ among the title rows. */
		move: (delta: 1 | -1) => {
			const next = rows[Math.min(rows.length - 1, Math.max(0, selIdx + delta))];
			if (next) setPickKey(rowKey(next));
		},
		/** Keeps a row picked (the title chip just put back for editing). */
		keep: (row: Row) => setPickKey(rowKey(row)),
	};
}
