import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { noteMention, pasteIsNote, readNote, readPick, splitActionWord, titleWords } from "../../shared/command";
import type { CommandAction, HitRef } from "../../shared/rpc";
import { clipImageInput } from "../lib/clips";
import { rememberHit } from "../lib/hits";
import { libraryMetaQuery } from "../lib/kinds";
import { api } from "../rpc";
import { closeOverlay } from "../lib/motion";
import { restoreFocus, scaleIn, VEIL } from "./Dialog";
import { KeyHint } from "./KeyHint";
import { WorkForm } from "./WorkForm";
import { ALL_ACTIONS, matchActions } from "./palette/actions";
import { EffectLine, type Line } from "./palette/EffectLine";
import { Field, type FieldElement } from "./palette/Field";
import { ActionRowView, Cap, GroupHeading, Quiet, rowKind, rowStanding, rowTitle, SuggestionRowView, TitleRowView, type Row, type TitleRow } from "./palette/rows";
import { rowRef, SeriesButton, SeriesPick, useAddSeries, useSeriesCounts } from "./palette/SeriesPick";
import { amountHeading, amountHint, amountSuggestions, type Suggestion } from "./palette/suggest";
import { useCommand, type ActionChip, type TitleChip } from "./palette/useCommand";
import { pictureIn, pictureProblem, rowWork, useNote, type Attachment, type CardRow, type NoteWork } from "./palette/useNote";
import { useNoticeBoard, useRunner, type BarMessage } from "./palette/useRunner";
import { parsePaletteQuery, useSearch } from "./palette/useSearch";

// The ⌘K bar (SPEC "Command palette"). Empty, it's only the field. Typing either starts a command
// with an action word, or searches: the list under the field shows the actions that fit what's typed
// and, once nothing does, search results (a search never changes anything; ↩ opens). A command is
// typed as plain words, and the field shows it as segments: the action, then the title, then the
// amount (palette/Field). Under the field, the effect line says what ↩ will do (palette/EffectLine),
// from the core's plan. After a command the bar clears and stays open; Esc closes it.
//
// `note` is looser (palette/useNote): after its chip, everything typed is the note, on as many lines
// as it takes; @ and a few letters attach a work, and a pasted or dropped picture goes with it.
// Opened on a work's page, that work starts attached. Pasting a picture, several lines, a link or
// something too long to be a title into the empty bar makes it a note at once (pasteIsNote).
//
// Keys inside the bar: Space or Tab settles the action, Tab (or ↩ on a row) the title, ↑ ↓ choose a
// row, ↩ runs (or takes the row, when the command can't run yet), Backspace in an empty segment puts
// the last chip back to edit, ⌘Z undoes the last command. In a note, ⇧↩ starts a new line, ↑ ↓ move
// through its lines unless an @ lists titles, and Backspace at its very start takes off the last
// chip. No letter key acts on a row.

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
	| "amount"
	/** After the note chip: the note itself. */
	| "note";

const sameTitle = (a: string, b: string) => titleWords(a).join(" ") === titleWords(b).join(" ");

/** The work page the main window is on (/work/:workId), whose work a note starts attached to. */
const WORK_PATH = /^\/work\/([^/]+)$/;

/** A picture copied together with its own link (a browser's Copy Image) is the picture; with real words it's the words. */
const onlyALink = (text: string) => /^\s*\S+:\/\/\S+\s*$/.test(text);

export function Palette({ onClose }: { onClose: () => void }) {
	const navigate = useNavigate();
	const qc = useQueryClient();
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
	// The grey completion only shows with the caret at the end; a note's @ reads up to the caret.
	const [caretAtEnd, setCaretAtEnd] = useState(true);
	const [caret, setCaret] = useState(0);
	// A note's chips after its own: works and a picture, in the order they were added.
	const [attachments, setAttachments] = useState<Attachment[]>([]);
	// The note came from a paste, not the word: Backspace at its start can hand it back as plain text.
	const [pasted, setPasted] = useState(false);
	// An @ Esc put away (where it starts), so it stays plain text.
	const [dismissedAt, setDismissedAt] = useState<number | null>(null);
	const [dropping, setDropping] = useState(false);
	// The title whose series is open in place of the list.
	const [seriesOf, setSeriesOf] = useState<HitRef | null>(null);
	// The main window shows a confirmation as the pill (components/Notices.tsx); the floating bar's
	// window has no pill, so the bar says it itself.
	const [ownLine] = useState(() => typeof document !== "undefined" && !document.querySelector(".notices"));
	const inputRef = useRef<FieldElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	// What had the keyboard when the bar opened (read before the field takes it).
	const opener = useRef(typeof document !== "undefined" ? document.activeElement : null);
	const list = useRef<HTMLDivElement>(null);
	// Where the caret goes once the field shows the next value (a note settling, an @ taken).
	const pendingCaret = useRef<number | null>(null);

	const meta = useQuery(libraryMetaQuery);
	const prefixes = meta.data?.prefixes ?? {};
	const parsed = parsePaletteQuery(input, prefixes);
	// A kind prefix typed before the first word ("mg: "): kept in front when the action settles.
	const lead = /^\s*([a-z]{1,3}):\s*/i.exec(input);
	const prefix = lead && prefixes[lead[1]!.toLowerCase()] ? lead[0] : "";
	const firstWord = input.slice(prefix.length);

	const isNote = action?.action === "note";
	const actionRows = action ? [] : browsing && !input.trim() ? ALL_ACTIONS : matchActions(firstWord);
	const commandMode: Mode = action ? (title ? "amount" : "title") : !input.trim() ? (browsing ? "actions" : "empty") : actionRows.length ? "actions" : "search";
	const mode: Mode = isNote ? "note" : commandMode;

	// The work page the bar was opened on, in the main window (the floating bar is on /bar).
	const path = useRouterState({ select: (s) => s.location.pathname });
	const pageWorkId = WORK_PATH.exec(path)?.[1] ?? null;
	const pageWork = useQuery({ queryKey: ["work", pageWorkId], queryFn: () => api.getWork({ workId: pageWorkId! }), enabled: pageWorkId !== null });
	const w = pageWorkId ? pageWork.data?.work : null;
	const contextWork: NoteWork | null = w ? { workId: w.id, title: w.title, kind: w.kind, thumb: w.cover.thumb } : null;

	// --- what happens ---------------------------------------------------------------------------
	const close = onClose;
	/** A plain dismissal (Esc, a click outside): the bar fades out. Closing for a result or a command is immediate. */
	const dismiss = () => closeOverlay(onClose);
	const openWork = (workId: string) => {
		close();
		void navigate({ to: "/work/$workId", params: { workId }, viewTransition: true });
	};
	const focusInput = () => inputRef.current?.focus();
	// Each picture taken gets its own number (see Attachment).
	const pictureSeq = useRef(0);
	const clear = () => {
		setAction(null);
		setTitle(null);
		setInput("");
		setAmountPick(null);
		setBrowsing(false);
		setDeclined(null);
		setSel(0);
		setAttachments([]);
		setPasted(false);
		setDismissedAt(null);
	};

	const runner = useRunner({ onRan: clear, setMsg, openWork, focusInput });
	const pick = mode === "search" && readPick(input);
	const search = useSearch(input, prefixes, mode === "search" && !pick);
	const cmd = useCommand({ action: isNote ? null : action, title, input, amount: amountPick, prefixes, runner });
	const note = useNote({ on: isNote, word: action?.word ?? "note", body: input, attachments, caret, dismissedAt, runner });

	// Titles that can be added show how many are in their series, and open it.
	const offersSeries = mode === "search" || (mode === "title" && ["add", "save", "queue"].includes(action!.action));
	const titleRows = !offersSeries ? [] : mode === "search" ? search.rows : cmd.rows.filter((r): r is TitleRow => r.type !== "manual");
	const seriesCount = useSeriesCounts(titleRows);
	const notices = useNoticeBoard();
	const addSeries = useAddSeries((text, opts) => (ownLine || !notices ? setMsg({ text, tone: opts?.tone === "error" ? "error" : "done" }) : notices.notify(text, opts)));
	const seriesButton = (row: Row) =>
		offersSeries && row.type !== "manual" ? <SeriesButton count={seriesCount(row)} title={rowTitle(row)} onOpen={() => setSeriesOf(rowRef(row))} /> : null;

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

	/**
	 * The bar becomes a note: `body` in the field, the page's work attached (when the bar was opened
	 * on one) and a picture, if it came with one. `fromPaste`: no word was typed.
	 */
	const startNote = (word: string, body: string, opts: { picture?: string; fromPaste?: boolean } = {}) => {
		const chips: Attachment[] = contextWork ? [{ type: "work", work: contextWork }] : [];
		if (opts.picture) chips.push({ type: "picture", id: ++pictureSeq.current, data: opts.picture });
		setAction({ word, action: "note" });
		setTitle(null);
		setInput(body);
		setAttachments(chips);
		setPasted(Boolean(opts.fromPaste));
		setDismissedAt(null);
		setSel(0);
		setBrowsing(false);
		setDeclined(null);
		setMsg(null);
		pendingCaret.current = body.length;
	};

	/** Settles the action chip; what's left (a kind prefix, the rest of a pasted command) becomes the title segment. */
	const settleAction = (a: { word: string; action: CommandAction }, rest: string) => {
		if (a.action === "note") return startNote(a.word, rest);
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
	const titleOfTyped = () =>
		(action?.action === "queue" || action?.action === "save") && cmd.fresh?.search ? cmd.fresh.search.query : parsePaletteQuery(input, prefixes).text;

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
		rememberHit(qc, row.hit);
		void navigate({ to: "/c/$source/$kind/$sourceId", params: { source: row.hit.source, kind: row.hit.kind, sourceId: row.hit.sourceId }, viewTransition: true });
	};

	// --- a note's chips -------------------------------------------------------------------------

	/** The @ row taken: a work chip, and the @ and its letters gone from the words. */
	const attachRow = (row: CardRow | undefined) => {
		const m = note.mention;
		if (!row || !m) return;
		const before = input.slice(0, m.at);
		let after = input.slice(caret);
		// One space where the @ was, not two (and none at the very start).
		if ((!before || /\s$/.test(before)) && /^ /.test(after)) after = after.slice(1);
		setInput(before + after);
		setAttachments([...attachments, { type: "work", work: rowWork(row) }]);
		pendingCaret.current = before.length;
		note.reset();
		setMsg(null);
	};

	const removeAttachment = (i: number) => {
		if (!attachments[i]) return;
		setAttachments(attachments.filter((_, j) => j !== i));
		setMsg(null);
		focusInput();
	};

	/**
	 * A pasted or dropped picture: in a note it's attached (a new one takes the old one's place, at
	 * the end: a note keeps one); on the empty bar, or over a search, the bar becomes a note with it
	 * (the search's words as its words). Inside another command it means nothing, and the line says so.
	 * It's read once, here, and kept as the data: URL ↩ sends.
	 */
	const takePicture = (file: File) => {
		const problem = pictureProblem(file);
		if (problem) return setMsg({ text: problem, tone: "error" });
		if (action && mode !== "note") return setMsg({ text: "A picture goes in a note: Esc, then paste it into the empty bar, or start with note.", tone: "error" });
		clipImageInput(file).then(
			({ data }) => live.current.keys.placePicture(data),
			() => setMsg({ text: "Couldn't read that picture.", tone: "error" }),
		);
	};

	const runs = mode === "note" ? note.runs : cmd.line?.tone === "run";

	// --- keyboard ---------------------------------------------------------------------------
	// One capture-phase listener owns the keyboard while the palette is open, so nothing on the
	// page underneath reacts. The latest state is read through a ref.
	const keys = {
		tab() {
			const a = actionRows[sel] ?? actionRows[0];
			if (mode === "actions" && a) return settleAction(a, a.action === "note" ? "" : prefix);
			if (mode === "title") return settleTitle(cmd.selected);
			if (mode === "amount") return takeSuggestion(suggestions[Math.max(0, amountIdx)]);
			if (mode === "note") return attachRow(note.selected);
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
			if (mode === "note") return note.move(step);
			if (mode === "amount" && suggestions.length) {
				const next = amountIdx + step;
				setAmountPick(next < 0 ? null : (suggestions[Math.min(suggestions.length - 1, next)]?.text ?? null));
			}
		},
		/** → past the last letter opens the picked row's series. Answers whether there was one. */
		series() {
			const row = mode === "search" ? search.rows[sel] : cmd.selected;
			if (!offersSeries || !row || row.type === "manual" || seriesCount(row) < 2) return false;
			setSeriesOf(rowRef(row));
			return true;
		},
		enter() {
			if (pick) {
				close();
				return void navigate({ to: "/pick", search: { ask: input.trim() } });
			}
			const a = actionRows[sel] ?? actionRows[0];
			if (mode === "actions" && a) return settleAction(a, a.action === "note" ? "" : prefix);
			if (mode === "search") return openRow(search.rows[sel]);
			if (mode === "title") {
				if (cmd.selected?.type === "manual") return setManual(titleOfTyped());
				// ↩ does what the effect line says; when it can't run yet, it takes the picked row instead.
				if (runs) return void cmd.run();
				return settleTitle(cmd.selected);
			}
			if (mode === "amount" && runs) return void cmd.run();
			if (mode === "note") {
				if (note.selected) return attachRow(note.selected);
				if (runs) return void note.run();
			}
		},
		/** Esc: an @'s list goes away first (the @ stays as typed); otherwise the bar closes. */
		escape() {
			if (mode === "note" && note.mention) return setDismissedAt(note.mention.at);
			dismiss();
		},
		/** Whether Backspace at the very start of the field takes a chip off rather than a character. */
		backTakesChip() {
			if (mode === "note") return attachments.length > 0 || !input || (pasted && !/\n/.test(input));
			return !input && Boolean(action || title);
		},
		back() {
			setMsg(null);
			if (mode === "note") {
				if (attachments.length) return removeAttachment(attachments.length - 1);
				// A paste that wasn't meant as a note: its words go back to being plain text.
				const back = input || action!.word;
				setAction(null);
				setInput(back);
				setDeclined(input ? (/^\s*(\S+)/.exec(input)?.[1] ?? null) : action!.word);
				setPasted(false);
				pendingCaret.current = back.length;
				return;
			}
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
		paste(e: ClipboardEvent) {
			const data = e.clipboardData;
			const text = data?.getData("text/plain") ?? "";
			const picture = pictureIn(data);
			if (picture && (!text.trim() || onlyALink(text))) {
				e.preventDefault();
				return takePicture(picture);
			}
			// Into the empty bar, something that's plainly a note becomes one, with no word typed.
			if (!action && !input.trim() && pasteIsNote(text)) {
				e.preventDefault();
				const typed = readNote(text);
				return startNote(typed?.word ?? "note", (typed?.body ?? text).replace(/\r\n?/g, "\n").trim(), { fromPaste: !typed });
			}
			// Anything else pastes as usual, into the field even when a click had taken the focus from it.
			const field = inputRef.current;
			if (field && document.activeElement !== field && text) {
				e.preventDefault();
				field.focus();
				if (mode === "note") setInput(input + text);
				else onChange(input + text);
			}
		},
		/** The picture, read: attached to the note, or the start of one (state as it is now, after the read). */
		placePicture(data: string) {
			if (mode === "note") {
				setAttachments([...attachments.filter((a) => a.type !== "picture"), { type: "picture", id: ++pictureSeq.current, data }]);
				return setMsg(null);
			}
			if (!action) startNote("note", input.trim(), { picture: data, fromPaste: true });
		},
		drop(e: DragEvent) {
			e.preventDefault();
			setDropping(false);
			const picture = pictureIn(e.dataTransfer);
			if (picture) takePicture(picture);
			else if (e.dataTransfer.files.length) setMsg({ text: "Only a picture can go in a note: PNG, JPEG, WebP or GIF.", tone: "error" });
			focusInput();
		},
	};
	const live = useRef({ mode, manual, seriesOf, keys, runner, note });
	live.current = { mode, manual, seriesOf, keys, runner, note };

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const s = live.current;
			if (s.manual !== null || s.seriesOf) return; // the Add Manually form and an open series handle their own keys
			if (e.isComposing) return;
			// ⌘Z right after a command (the bar is empty again) undoes it, while its pill is up.
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.shiftKey && s.mode === "empty" && s.runner.undoLive) {
				e.preventDefault();
				e.stopPropagation();
				return s.runner.undo();
			}
			if (e.metaKey || e.ctrlKey) return; // ⌘K closes through the Shell; ⌘A, ⌘C, ⌘V and the rest are the field's
			e.stopPropagation();
			const k = e.key;
			const note = s.mode === "note";
			if (k === "Escape") {
				e.preventDefault();
				return s.keys.escape();
			}
			if (k === "Tab") {
				e.preventDefault();
				if (!e.shiftKey) s.keys.tab();
				return;
			}
			if (k === "ArrowDown" || k === "ArrowUp") {
				// In a note the arrows move through its lines, unless an @ is listing titles.
				if (note && !s.note.rows.length) return;
				e.preventDefault();
				return s.keys.move(k === "ArrowDown" ? 1 : -1);
			}
			if (k === "Enter") {
				// ⇧↩ (or ⌥↩) starts a new line in a note.
				if (note && (e.shiftKey || e.altKey)) return;
				e.preventDefault();
				return s.keys.enter();
			}
			const field = inputRef.current;
			if (k === "ArrowRight" && !e.shiftKey && !e.altKey && field && field.selectionStart === field.value.length && s.keys.series()) return e.preventDefault();
			if (k === "Backspace" && field?.selectionStart === 0 && field.selectionEnd === 0 && s.keys.backTakesChip()) {
				e.preventDefault();
				return s.keys.back();
			}
			// Typing always goes to the field, even after a click in the panel took the focus away:
			// focus moves while the key is still down, so the character lands there.
			if (document.activeElement !== field && ((k.length === 1 && !e.altKey) || k === "Backspace")) field?.focus();
		};
		// Pastes anywhere in the window while the bar is open are the bar's (a picture, or a note).
		const onPaste = (e: ClipboardEvent) => {
			if (live.current.manual === null && !live.current.seriesOf) live.current.keys.paste(e);
		};
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("paste", onPaste, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("paste", onPaste, true);
		};
	}, [close]);

	const onChange = (value: string) => {
		setMsg(null);
		setAmountPick(null);
		if (!action) {
			// An action word and a space settle the action chip (typed, or pasted with the rest of a command).
			// A note keeps everything after its word as typed.
			const split = splitActionWord(value, prefixes);
			if (split && split.word.toLowerCase() !== declined?.toLowerCase()) return settleAction(split, split.action === "note" ? (readNote(value)?.body ?? split.rest) : split.rest);
			if (declined && !value.trimStart().toLowerCase().startsWith(declined.toLowerCase())) setDeclined(null);
		}
		setInput(value);
		setSel(0);
		if (!value) setBrowsing(false);
	};

	/** Typing in a note: it's all words, nothing settles. */
	const typeNote = (value: string) => {
		setMsg(null);
		setInput(value);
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

	// An @ that Esc put away is forgotten once it's gone from the words.
	const anyMention = isNote ? noteMention(input.slice(0, caret)) : null;
	useEffect(() => {
		if (dismissedAt !== null && anyMention?.at !== dismissedAt) setDismissedAt(null);
	}, [anyMention?.at, dismissedAt]);

	useLayoutEffect(() => {
		inputRef.current?.focus();
		scaleIn(panel.current, { from: 0.97, y: -4, duration: 170 });
	}, []);
	// Closing gives the keyboard back to what had it before ⌘K (a field, the page), unless a page the
	// bar opened has taken it.
	const veil = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const prev = opener.current;
		const el = veil.current;
		return () => restoreFocus(prev, el);
	}, []);
	// A chip settling or going back keeps the caret in the field.
	useLayoutEffect(() => {
		inputRef.current?.focus();
	}, [action, title, seriesOf]);
	// The caret lands where it belongs once the field shows the new value.
	useLayoutEffect(() => {
		const at = pendingCaret.current;
		const el = inputRef.current;
		if (at === null || !el) return;
		pendingCaret.current = null;
		el.focus();
		el.setSelectionRange(at, at);
		setCaret(at);
		setCaretAtEnd(at === el.value.length);
	});
	useEffect(() => {
		list.current?.querySelector("[data-on]")?.scrollIntoView({ block: "nearest" });
	}, [sel, cmd.selIdx, amountIdx, note.selIdx, mode]);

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
		mode === "title"
			? "title"
			: mode === "amount"
				? (amountHint(action!.action) ?? "")
				: mode === "note"
					? "anything: words, a link, a picture"
					: action
						? ""
						: "Type an action, or search…";
	const modeChip = pick ? "Pick" : mode === "search" ? (parsed.label ? `Search · ${parsed.label}` : "Search") : null;

	// --- the effect line ------------------------------------------------------------------------
	let line: Line | null = null;
	if (msg?.tone === "error") line = { tone: "error", text: msg.text };
	else if (pick)
		line = {
			tone: "manual",
			text: "Open Pick · " + (pick.pool === "all" ? "Entire Backlog" : pick.pool === "saved" ? "Saved" : "Your plan") + (pick.length ? " · " + pick.length : ""),
		};
	else if (mode === "note") line = note.line;
	else if (mode === "title" || mode === "amount") line = cmd.line ?? { tone: "ask", text: "" };
	else if (mode === "empty" && msg && ownLine) line = { tone: "done", text: msg.text, undo: runner.undoLive };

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
				<ActionRowView
					key={row.action}
					row={row}
					on={i === sel}
					onHover={() => i !== sel && setSel(i)}
					onClick={() => settleAction(row, row.action === "note" ? "" : prefix)}
				/>,
			),
		);
	} else if (mode === "search" && !pick) {
		search.rows.forEach((row, i) => {
			heading(row.group);
			const on = i === sel;
			body.push(
				<TitleRowView
					key={row.type === "card" ? `c-${row.card.entryId}` : `h-${row.hit.source}:${row.hit.sourceId}`}
					row={row}
					on={on}
					right={
						<>
							{on ? <span className="text-text-2">↩ Open</span> : rowStanding(row)}
							{seriesButton(row)}
						</>
					}
					onHover={() => i !== sel && setSel(i)}
					onClick={() => openRow(row)}
				/>,
			);
		});
		if (search.sources.searching)
			body.push(
				<Quiet key="searching" pulse>
					Searching sources…
				</Quiet>,
			);
		else if (!search.rows.length && parsed.text) {
			body.push(
				<Quiet key="none">
					Nothing called “{parsed.text}”. To add something, start with <span className="text-text-2">add</span>: add {parsed.text}
				</Quiet>,
			);
		}
		if (search.failed.length > 0 && !search.sources.searching)
			body.push(<Quiet key="failed">{search.failed.map((g) => `${g.name}: ${g.error}`).join(" · ")}</Quiet>);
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
							{seriesButton(row)}
						</>
					}
					onClick={() => settleTitle(row)}
				/>,
			);
		});
		if (cmd.search && cmd.sources.searching && cmd.rows.length > 0)
			body.push(
				<Quiet key="searching" pulse>
					Searching sources…
				</Quiet>,
			);
	} else if (mode === "note") {
		// The titles an @ could mean: Tab or ↩ attaches the picked one.
		note.rows.forEach((row, i) => {
			heading(row.group);
			const on = i === note.selIdx;
			body.push(
				<TitleRowView
					key={`c-${row.card.entryId}`}
					row={row}
					on={on}
					right={
						<>
							{rowStanding(row)}
							{on && <Cap>Tab</Cap>}
						</>
					}
					onClick={() => attachRow(row)}
				/>,
			);
		});
	} else if (mode === "amount" && suggestions.length) {
		heading(amountHeading(action!.action));
		suggestions.forEach((s, i) =>
			body.push(<SuggestionRowView key={s.text} s={s} on={i === amountIdx} tab={i === Math.max(0, amountIdx)} onClick={() => takeSuggestion(s)} />),
		);
	}
	// Scoped to movies or games without the key: say so, rather than quietly finding nothing.
	const keyScope = mode === "search" ? parsed.kinds : mode === "title" ? (cmd.search?.kinds ?? null) : null;

	// A picture dragged over the bar (or anywhere around it) can be dropped on it.
	const dragOver = (e: DragEvent) => {
		if (!Array.from(e.dataTransfer.types).includes("Files")) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = "copy";
		if (!dropping) setDropping(true);
	};

	return (
		<div
			ref={veil}
			data-dialog
			data-palette
			data-overlay
			className={`fixed inset-0 z-[60] flex items-start justify-center pt-[12vh] ${VEIL}`}
			onMouseDown={dismiss}
			onDragOver={dragOver}
			onDragLeave={(e) => e.relatedTarget === null && setDropping(false)}
			onDrop={(e) => keys.drop(e)}
		>
			<div
				ref={panel}
				role="dialog"
				aria-label="Command bar: type an action, or search"
				onMouseDown={(e) => e.stopPropagation()}
				className={`frosted w-[min(660px,calc(100%-60px))] overflow-hidden rounded-[14px] text-text shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),inset_0_0_0_0.5px_rgba(255,255,255,0.1),0_30px_80px_rgba(0,0,0,0.5)] ${
					dropping ? "outline outline-2 -outline-offset-2 outline-accent/70" : ""
				}`}
			>
				{seriesOf ? (
					<SeriesPick
						key={`${seriesOf.source}:${seriesOf.sourceId}`}
						of={seriesOf}
						onBack={() => setSeriesOf(null)}
						onClose={close}
						onAdd={(name, ids) => {
							void addSeries(seriesOf, name, ids);
							setSeriesOf(null);
							clear();
							// The main window says the rest in its pill; the floating bar stays to say it itself.
							if (!ownLine) close();
						}}
					/>
				) : (
					<>
						<Field
							input={inputRef}
							value={input}
							action={action}
							title={title}
							note={isNote ? { attachments, onRemove: removeAttachment } : null}
							placeholder={placeholder}
							ghost={ghost}
							mode={modeChip}
							onChange={mode === "note" ? typeNote : onChange}
							onCaret={(atEnd, at) => {
								setCaretAtEnd(atEnd);
								setCaret(at);
							}}
						/>
						{line && (
							<EffectLine
								line={line}
								subject={mode === "note" ? note.subject : cmd.subject}
								busy={runner.busy}
								onRun={() =>
									mode === "note" ? (note.selected ? attachRow(note.selected) : void note.run()) : cmd.selected?.type === "manual" ? setManual(titleOfTyped()) : void cmd.run()
								}
							/>
						)}
						{mode === "empty" && !msg && (
							<div className="search-links">
								<button onClick={() => { close(); void navigate({ to: "/browse" }); }}>Browse ↗</button>
								<button onClick={() => { close(); void navigate({ to: "/import" }); }}>Import…</button>
							</div>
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
					</>
				)}
			</div>
		</div>
	);
}
