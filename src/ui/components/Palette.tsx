import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { splitActionWord, titleWords } from "../../shared/command";
import type { CommandAction } from "../../shared/rpc";
import { libraryMetaQuery } from "../lib/kinds";
import { scaleIn } from "./Dialog";
import { KeyHint } from "./KeyHint";
import { WorkForm } from "./WorkForm";
import { ALL_ACTIONS, matchActions } from "./palette/actions";
import { EffectLine, type Line } from "./palette/EffectLine";
import { Field } from "./palette/Field";
import { ActionRowView, Cap, GroupHeading, Quiet, rowKind, rowStanding, rowTitle, SuggestionRowView, TitleRowView, type Row, type TitleRow } from "./palette/rows";
import { amountHeading, amountHint, amountSuggestions, type Suggestion } from "./palette/suggest";
import { useCommand, type ActionChip, type BarMessage, type TitleChip } from "./palette/useCommand";
import { parsePaletteQuery, useSearch } from "./palette/useSearch";

// The ⌘K bar (SPEC "Command palette"). Empty, it's only the field. Typing either starts a command
// with an action word, or searches: the list under the field shows the actions that fit what's typed
// and, once nothing does, search results (a search never changes anything; ↩ opens). A command is
// typed as plain words, and the field shows it as segments: the action, then the title, then the
// amount (palette/Field). Under the field, the effect line says what ↩ will do (palette/EffectLine),
// from the core's plan. After a command the bar clears and stays open; Esc closes it.
//
// Keys inside the bar: Space or Tab settles the action, Tab (or ↩ on a row) the title, ↑ ↓ choose a
// row, ↩ runs (or takes the row, when the command can't run yet), Backspace in an empty segment puts
// the last chip back to edit, ⌘Z undoes the last command. No letter key acts on a row.

type Mode =
	/** Nothing typed: only the field. */
	| "empty"
	/** A first word an action could start with (or ↓ on the empty bar: every action). */
	| "actions"
	/** Plain text. */
	| "search"
	/** After the action chip: which work. */
	| "title"
	/** After the title chip: the position, stars or date. */
	| "amount";

const sameTitle = (a: string, b: string) => titleWords(a).join(" ") === titleWords(b).join(" ");

export function Palette({ onClose }: { onClose: () => void }) {
	const navigate = useNavigate();
	const [action, setAction] = useState<ActionChip | null>(null);
	const [title, setTitle] = useState<TitleChip | null>(null);
	const [input, setInput] = useState("");
	// The word Backspace just took out of the action chip: typing a space after it searches instead.
	const [declined, setDeclined] = useState<string | null>(null);
	const [browsing, setBrowsing] = useState(false);
	const [sel, setSel] = useState(0);
	// A value highlighted under the amount segment (its text); null while what's typed is what runs.
	const [amountPick, setAmountPick] = useState<string | null>(null);
	const [msg, setMsg] = useState<BarMessage | null>(null);
	const [manual, setManual] = useState<string | null>(null);
	// The grey completion only shows with the caret at the end.
	const [caretAtEnd, setCaretAtEnd] = useState(true);
	// The main window shows a confirmation as the pill (components/Notices.tsx); the floating bar's
	// window has no pill, so the bar says it itself.
	const [ownLine] = useState(() => typeof document !== "undefined" && !document.querySelector(".notices"));
	const inputRef = useRef<HTMLInputElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLDivElement>(null);

	const meta = useQuery(libraryMetaQuery);
	const prefixes = meta.data?.prefixes ?? {};
	const parsed = parsePaletteQuery(input, prefixes);
	// A kind prefix typed before the first word ("mg: "): kept in front when the action settles.
	const lead = /^\s*([a-z]{1,3}):\s*/i.exec(input);
	const prefix = lead && prefixes[lead[1]!.toLowerCase()] ? lead[0] : "";
	const firstWord = input.slice(prefix.length);

	const actionRows = action ? [] : browsing && !input.trim() ? ALL_ACTIONS : matchActions(firstWord);
	const mode: Mode = action ? (title ? "amount" : "title") : !input.trim() ? (browsing ? "actions" : "empty") : actionRows.length ? "actions" : "search";

	// --- what happens ---------------------------------------------------------------------------
	const close = onClose;
	const openWork = (workId: string) => {
		close();
		void navigate({ to: "/work/$workId", params: { workId }, viewTransition: true });
	};
	const focusInput = () => inputRef.current?.focus();
	const clear = () => {
		setAction(null);
		setTitle(null);
		setInput("");
		setAmountPick(null);
		setBrowsing(false);
		setDeclined(null);
		setSel(0);
	};

	const search = useSearch(input, prefixes, mode === "search");
	const cmd = useCommand({ action, title, input, amount: amountPick, prefixes, onRan: clear, setMsg, openWork, focusInput });

	const kind = title ? rowKind(title.row) : null;
	const suggestions: Suggestion[] =
		mode === "amount" && action && kind
			? amountSuggestions(action.action, input, {
					kind,
					next: cmd.typed?.next ?? null,
					rating: title?.row.type === "card" ? title.row.card.rating : null,
				})
			: [];
	const amountIdx = amountPick === null ? -1 : suggestions.findIndex((s) => s.text === amountPick);

	/** Settles the action chip; what's left (a kind prefix, the rest of a pasted command) becomes the title segment. */
	const settleAction = (a: { word: string; action: CommandAction }, rest: string) => {
		setAction({ word: a.word, action: a.action });
		setInput(rest);
		setSel(0);
		setBrowsing(false);
		setDeclined(null);
		setMsg(null);
	};

	/**
	 * Settles the title chip on a row. Words already typed after the title (the plan read them as
	 * arguments: "tbate 250") move into the amount segment.
	 */
	const settleTitle = (row: Row | undefined, rest?: string) => {
		if (!row) return;
		if (row.type === "manual") return setManual(titleOfTyped());
		const p = cmd.plan ?? cmd.fresh;
		const after = rest ?? (p && p.titleEnd !== null ? p.text.slice(p.titleEnd).trim() : "");
		const shared =
			Boolean(cmd.plan?.effect?.kind) || cmd.rows.some((r) => r.type !== "manual" && r !== row && sameTitle(rowTitle(r), rowTitle(row)) && rowKind(r) !== rowKind(row));
		setTitle({ row, title: rowTitle(row).trim(), shared });
		setInput(after);
		setAmountPick(null);
		setMsg(null);
	};

	/** The title as typed, without a kind prefix or arguments: for the Add Manually form. */
	const titleOfTyped = () => parsePaletteQuery(input, prefixes).text;

	const takeSuggestion = (s: Suggestion | undefined) => {
		if (!s) return;
		setInput(s.text);
		setAmountPick(null);
		focusInput();
	};

	/** ↩ on a search result: your work's page, or the catalogue page (whose buttons add it). */
	const openRow = (row: TitleRow | undefined) => {
		if (!row) return;
		if (row.type === "card") return openWork(row.card.workId);
		if (row.hit.inLibrary) return openWork(row.hit.inLibrary.workId);
		close();
		void navigate({ to: "/c/$source/$kind/$sourceId", params: { source: row.hit.source, kind: row.hit.kind, sourceId: row.hit.sourceId }, viewTransition: true });
	};

	const runs = cmd.line?.tone === "run";

	// --- keyboard ---------------------------------------------------------------------------
	// One capture-phase listener owns the keyboard while the palette is open, so nothing on the
	// page underneath reacts. The latest state is read through a ref.
	const keys = {
		tab() {
			const a = actionRows[sel] ?? actionRows[0];
			if (mode === "actions" && a) return settleAction(a, prefix);
			if (mode === "title") return settleTitle(cmd.selected);
			if (mode === "amount") return takeSuggestion(suggestions[Math.max(0, amountIdx)]);
		},
		move(step: 1 | -1) {
			setMsg(null);
			if (mode === "empty" && step === 1) {
				setBrowsing(true);
				return setSel(0);
			}
			if (mode === "actions" || mode === "search") {
				const n = mode === "actions" ? actionRows.length : search.rows.length;
				// ↑ off the top of the full list puts the bar back to empty.
				if (mode === "actions" && browsing && !input.trim() && step === -1 && sel === 0) return setBrowsing(false);
				return setSel(Math.max(0, Math.min(n - 1, sel + step)));
			}
			if (mode === "title") return cmd.move(step);
			if (mode === "amount" && suggestions.length) {
				const next = amountIdx + step;
				setAmountPick(next < 0 ? null : (suggestions[Math.min(suggestions.length - 1, next)]?.text ?? null));
			}
		},
		enter() {
			const a = actionRows[sel] ?? actionRows[0];
			if (mode === "actions" && a) return settleAction(a, prefix);
			if (mode === "search") return openRow(search.rows[sel]);
			if (mode === "title") {
				if (cmd.selected?.type === "manual") return setManual(titleOfTyped());
				// ↩ does what the effect line says; when it can't run yet, it takes the picked row instead.
				if (runs) return void cmd.run();
				return settleTitle(cmd.selected);
			}
			if (mode === "amount" && runs) return void cmd.run();
		},
		back() {
			setMsg(null);
			if (title) {
				setTitle(null);
				setInput(title.title);
				setAmountPick(null);
				cmd.keep(title.row);
			} else if (action) {
				setAction(null);
				setInput(action.word);
				setDeclined(action.word);
			}
		},
	};
	const live = useRef({ mode, input, manual, keys, cmd, action, title });
	live.current = { mode, input, manual, keys, cmd, action, title };

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const s = live.current;
			if (s.manual !== null) return; // the Add Manually form handles its own keys
			if (e.isComposing) return;
			// ⌘Z right after a command (the bar is empty again) undoes it, while its pill is up.
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.shiftKey && s.mode === "empty" && s.cmd.undoLive) {
				e.preventDefault();
				e.stopPropagation();
				return s.cmd.undo();
			}
			if (e.metaKey || e.ctrlKey) return; // ⌘K closes through the Shell; ⌘A, ⌘C and the rest are the field's
			e.stopPropagation();
			const k = e.key;
			if (k === "Escape") {
				e.preventDefault();
				return close();
			}
			if (k === "Tab") {
				e.preventDefault();
				if (!e.shiftKey) s.keys.tab();
				return;
			}
			if (k === "ArrowDown" || k === "ArrowUp") {
				e.preventDefault();
				return s.keys.move(k === "ArrowDown" ? 1 : -1);
			}
			if (k === "Enter") {
				e.preventDefault();
				return s.keys.enter();
			}
			const field = inputRef.current;
			if (k === "Backspace" && !s.input && (s.action || s.title) && field?.selectionStart === 0) {
				e.preventDefault();
				return s.keys.back();
			}
			// Typing always goes to the field, even after a click in the panel took the focus away:
			// focus moves while the key is still down, so the character lands there.
			if (document.activeElement !== field && ((k.length === 1 && !e.altKey) || k === "Backspace")) field?.focus();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [close]);

	const onChange = (value: string) => {
		setMsg(null);
		setAmountPick(null);
		if (!action) {
			// An action word and a space settle the action chip (typed, or pasted with the rest of a command).
			const split = splitActionWord(value, prefixes);
			if (split && split.word.toLowerCase() !== declined?.toLowerCase()) return settleAction(split, split.rest);
			if (declined && !value.trimStart().toLowerCase().startsWith(declined.toLowerCase())) setDeclined(null);
		}
		setInput(value);
		setSel(0);
		if (!value) setBrowsing(false);
	};

	// Arguments typed straight after the title ("tbate 250 ", with the space): once the core has read
	// where the title ends, the title settles into its chip and the rest moves to the amount segment.
	useEffect(() => {
		const p = cmd.plan;
		const row = cmd.selected;
		if (mode !== "title" || !caretAtEnd || !/\s$/.test(input) || !p || p.titleEnd === null || !p.target || !row || row.type === "manual") return;
		const rest = p.text.slice(p.titleEnd).trim();
		if (rest) settleTitle(row, `${rest} `);
		// Only when a new plan arrives: typing alone never moves text between segments.
	}, [cmd.plan]);

	useLayoutEffect(() => {
		inputRef.current?.focus();
		scaleIn(panel.current, { from: 0.97, y: -4, duration: 170 });
	}, []);
	// A chip settling or going back keeps the caret in the field.
	useLayoutEffect(() => {
		inputRef.current?.focus();
	}, [action, title]);
	useEffect(() => {
		list.current?.querySelector("[data-on]")?.scrollIntoView({ block: "nearest" });
	}, [sel, cmd.selIdx, amountIdx, mode]);

	if (manual !== null) return <WorkForm initialTitle={manual} onClose={close} />;

	// --- the field ----------------------------------------------------------------------------
	let ghost: string | null = null;
	if (caretAtEnd) {
		if (mode === "actions" && input.trim()) {
			const typed = firstWord.trimStart();
			const word = actionRows[sel]?.word ?? "";
			if (word.toLowerCase().startsWith(typed.toLowerCase())) ghost = word.slice(typed.length) || null;
		} else if (mode === "title" && cmd.selected && cmd.selected.type !== "manual" && input.trim() && !/\s$/.test(input)) {
			// The picked title, while only the title has been typed.
			const typed = titleOfTyped();
			const full = rowTitle(cmd.selected);
			const p = cmd.fresh;
			const onlyTitle = !p || p.titleEnd === null || p.titleEnd >= p.text.trimEnd().length;
			// Initials or an abbreviation name a library match (" — The Beginning After the End"); a source's
			// fuzzy hit only completes when it starts like what's typed.
			const starts = full.toLowerCase().startsWith(typed.toLowerCase());
			if (onlyTitle && typed.toLowerCase() !== full.toLowerCase() && (starts || cmd.selected.type === "card")) ghost = starts ? full.slice(typed.length) : ` — ${full}`;
		} else if (mode === "amount" && input.trim()) {
			const first = suggestions[0];
			if (first?.text.toLowerCase().startsWith(input.toLowerCase())) ghost = first.text.slice(input.length);
			else if (cmd.plan?.ghost) ghost = cmd.plan.ghost.hint;
		}
	}
	const placeholder =
		mode === "title" ? "title" : mode === "amount" ? (amountHint(action!.action) ?? "") : action ? "" : "Type an action, or search…";
	const modeChip = mode === "search" ? (parsed.label ? `Search · ${parsed.label}` : "Search") : null;

	// --- the effect line ------------------------------------------------------------------------
	let line: Line | null = null;
	if (msg?.tone === "error") line = { tone: "error", text: msg.text };
	else if (mode === "title" || mode === "amount") line = cmd.line ?? { tone: "ask", text: "" };
	else if (mode === "empty" && msg && ownLine) line = { tone: "done", text: msg.text, undo: cmd.undoLive };

	// --- the list -------------------------------------------------------------------------------
	const body: ReactNode[] = [];
	let lastGroup = "";
	const heading = (group: string) => {
		if (group === lastGroup) return;
		lastGroup = group;
		if (group) body.push(<GroupHeading key={`g-${group}`}>{group}</GroupHeading>);
	};

	if (mode === "actions") {
		actionRows.forEach((row, i) =>
			body.push(
				<ActionRowView key={row.action} row={row} on={i === sel} onHover={() => i !== sel && setSel(i)} onClick={() => settleAction(row, prefix)} />,
			),
		);
	} else if (mode === "search") {
		search.rows.forEach((row, i) => {
			heading(row.group);
			const on = i === sel;
			body.push(
				<TitleRowView
					key={row.type === "card" ? `c-${row.card.entryId}` : `h-${row.hit.source}:${row.hit.sourceId}`}
					row={row}
					on={on}
					right={on ? <span className="text-text-2">↩ Open</span> : rowStanding(row)}
					onHover={() => i !== sel && setSel(i)}
					onClick={() => openRow(row)}
				/>,
			);
		});
		if (search.sources.searching) body.push(<Quiet key="searching" pulse>Searching sources…</Quiet>);
		else if (!search.rows.length && parsed.text) {
			body.push(
				<Quiet key="none">
					Nothing called “{parsed.text}”. To add something, start with <span className="text-text-2">add</span>: add {parsed.text}
				</Quiet>,
			);
		}
		if (search.failed.length > 0 && !search.sources.searching) body.push(<Quiet key="failed">{search.failed.map((g) => `${g.name}: ${g.error}`).join(" · ")}</Quiet>);
	} else if (mode === "title") {
		cmd.rows.forEach((row, i) => {
			heading(row.group);
			const on = i === cmd.selIdx;
			const standing = row.type === "manual" ? null : rowStanding(row);
			body.push(
				<TitleRowView
					key={row.type === "card" ? `c-${row.card.entryId}` : row.type === "hit" ? `h-${row.hit.source}:${row.hit.sourceId}` : "manual"}
					row={row}
					on={on}
					right={
						<>
							{standing}
							{on && <Cap>Tab</Cap>}
						</>
					}
					onClick={() => settleTitle(row)}
				/>,
			);
		});
		if (cmd.search && cmd.sources.searching && cmd.rows.length > 0) body.push(<Quiet key="searching" pulse>Searching sources…</Quiet>);
	} else if (mode === "amount" && suggestions.length) {
		heading(amountHeading(action!.action));
		suggestions.forEach((s, i) =>
			body.push(<SuggestionRowView key={s.text} s={s} on={i === amountIdx} tab={i === Math.max(0, amountIdx)} onClick={() => takeSuggestion(s)} />),
		);
	}
	// Scoped to movies or games without the key: say so, rather than quietly finding nothing.
	const keyScope = mode === "search" ? parsed.kinds : mode === "title" ? (cmd.search?.kinds ?? null) : null;

	return (
		<div data-dialog data-palette className="fixed inset-0 z-[60] flex items-start justify-center bg-black/20 pt-[12vh]" onMouseDown={close}>
			<div
				ref={panel}
				role="dialog"
				aria-label="Command bar: type an action, or search"
				onMouseDown={(e) => e.stopPropagation()}
				className="frosted w-[min(660px,calc(100%-60px))] overflow-hidden rounded-[14px] text-text shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),inset_0_0_0_0.5px_rgba(255,255,255,0.1),0_30px_80px_rgba(0,0,0,0.5)]"
			>
				<Field
					input={inputRef}
					value={input}
					action={action}
					title={title}
					placeholder={placeholder}
					ghost={ghost}
					mode={modeChip}
					onChange={onChange}
					onCaret={setCaretAtEnd}
				/>
				{line && (
					<EffectLine
						line={line}
						subject={cmd.subject}
						busy={cmd.busy}
						onRun={() => (cmd.selected?.type === "manual" ? setManual(titleOfTyped()) : void cmd.run())}
					/>
				)}
				{(body.length > 0 || keyScope) && (
					<div ref={list} className="max-h-[min(420px,56vh)] overflow-y-auto border-t border-line p-1.5 empty:hidden">
						{body}
						<KeyHint
							scope={keyScope}
							className="px-2.5 pb-1 pt-2 text-[11px] text-text-3"
							onOpenSettings={() => {
								close();
								void navigate({ to: "/settings" });
							}}
						/>
					</div>
				)}
			</div>
		</div>
	);
}
