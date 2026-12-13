// The command bar's grammar (⌘K): "read tbate 250", "watched severance +3", "finish dune 4.5 mar 2019",
// "add blood meridian". Typed with plain spaces as `action title arguments`; `note` is the one action
// without a title: everything after it is the note's words (readNote, pasteIsNote, noteMention).
// Plain functions shared by the core, which resolves a command against your library and runs it
// (src/core/command.ts), and the window, which needs to know when the bar is a command and how to
// complete the action word.
//
// Nothing here knows your library. Titles contain numbers ("86", "Blade Runner 2049"), so where the
// title ends is decided by the core: it tries the longest title first and reads the words after it
// with parseArgs, which says whether they look like arguments at all.
import { localDate, MONTH_NAMES, parseDateInput } from "./dates";
import type { CommandAction, Kind, Status, Unit } from "./rpc";

/** Every word a command can start with. The verb isn't checked against the medium: "read" a show works. */
export const ACTION_WORDS: Readonly<Record<string, CommandAction>> = {
	read: "log",
	watch: "log",
	watched: "log",
	play: "log",
	played: "log",
	listen: "log",
	listened: "log",
	log: "log",
	finish: "finish",
	finished: "finish",
	done: "finish",
	complete: "finish",
	start: "start",
	begin: "start",
	rate: "rate",
	love: "love",
	unlove: "unlove",
	add: "add",
	save: "save",
	queue: "queue",
	backlog: "add",
	hold: "hold",
	pause: "hold",
	drop: "drop",
	caught: "caught",
	open: "open",
	delete: "delete",
	del: "delete",
	remove: "delete",
	// A note for the Commonplace: whatever follows is its words, as typed, and nothing is a title.
	note: "note",
};

/**
 * Actions that add a title from the sources when nothing in your library matches. Everything else
 * (read, rate, hold, drop, delete…) is about something you already have, so it only ever looks in
 * your library: typing "read be" must not list every book in existence.
 */
export const ADDING_ACTIONS: ReadonlySet<CommandAction> = new Set(["add", "start", "finish", "queue", "save"]);

/** The status a command moves an entry to, for the actions that are just a status. */
export const ACTION_STATUS: Partial<Record<CommandAction, Status>> = {
	queue: "backlog",
	save: "backlog",
	add: "backlog",
	hold: "on_hold",
	drop: "dropped",
	caught: "caught_up",
	start: "in_progress",
	finish: "completed",
};

// Title Case, as the rest of the app writes statuses (src/ui/lib/format.ts has the window's copy).
export const STATUS_NAME: Record<Status, string> = {
	in_progress: "In Progress",
	caught_up: "Caught Up",
	on_hold: "On Hold",
	revisit: "Revisit",
	hiatus: "Hiatus",
	dropped: "Dropped",
	backlog: "Backlog",
	completed: "Completed",
};

/** 9 → "★★★★½" (ratings are stored in half stars, 2–10). */
export const stars = (rating: number): string => "★".repeat(Math.floor(rating / 2)) + (rating % 2 ? "½" : "");

// --- reading the text ------------------------------------------------------------------------

export interface CommandWord {
	text: string;
	/** Where it starts in the bar's text. */
	at: number;
}

export interface CommandWords {
	action: CommandAction;
	/** The action word as typed, "Watched". */
	word: string;
	/** A kind prefix typed before or after the action word ("mg: read berserk", "add mg: berserk"). */
	kind: Kind | null;
	/** Where the title starts in the text (after the action word and any prefix). */
	restAt: number;
	/** The words after the action word (and prefix), with their places in the text. */
	words: CommandWord[];
	/** The text ends in a space: its last word is finished. */
	trailingSpace: boolean;
}

const PREFIX = /^([a-z]{1,3}):\s*/i;

/**
 * The bar is a command when its first word is an action word followed by a space ("read ", not
 * "read"), so a search that merely starts like one ("Reader") stays a search. A kind prefix may come
 * first or right after the action word. Null when the text isn't a command.
 */
export function readCommand(text: string, prefixes: Record<string, Kind> = {}): CommandWords | null {
	let i = text.length - text.trimStart().length;
	let kind: Kind | null = null;
	const lead = PREFIX.exec(text.slice(i));
	if (lead && prefixes[lead[1]!.toLowerCase()]) {
		kind = prefixes[lead[1]!.toLowerCase()]!;
		i += lead[0].length;
	}
	const m = /^(\S+)\s+/.exec(text.slice(i));
	const action = m ? ACTION_WORDS[m[1]!.toLowerCase()] : undefined;
	if (!m || !action) return null;
	let restAt = i + m[0].length;
	const after = PREFIX.exec(text.slice(restAt));
	if (after && prefixes[after[1]!.toLowerCase()]) {
		kind = prefixes[after[1]!.toLowerCase()]!;
		restAt += after[0].length;
	}
	const words: CommandWord[] = [];
	for (const w of text.slice(restAt).matchAll(/\S+/g)) words.push({ text: w[0], at: restAt + w.index });
	return { action, word: m[1]!, kind, restAt, words, trailingSpace: /\s$/.test(text) };
}

/**
 * The bar's action chip: the action word and what's left once it's taken off, a kind prefix typed
 * before it kept in front ("mg: read berserk" → read, "mg: berserk"). Null when the text isn't a command.
 */
export function splitActionWord(text: string, prefixes: Record<string, Kind> = {}): { action: CommandAction; word: string; rest: string } | null {
	const cmd = readCommand(text, prefixes);
	if (!cmd) return null;
	const pad = text.length - text.trimStart().length;
	const lead = PREFIX.exec(text.slice(pad));
	const before = lead && prefixes[lead[1]!.toLowerCase()] ? lead[0] : "";
	const at = text.indexOf(cmd.word, pad + before.length);
	const after = text.slice(at + cmd.word.length).trimStart();
	return { action: cmd.action, word: cmd.word, rest: before + after };
}

/**
 * A note typed in one go ("note the panel where Guts…"): everything after the word, exactly as typed
 * (spaces, quotes and line breaks included; nothing is a title or an amount). Null when the text
 * isn't a note.
 */
export function readNote(text: string): { word: string; body: string } | null {
	const m = /^\s*(\S+)\s/.exec(text);
	if (!m || ACTION_WORDS[m[1]!.toLowerCase()] !== "note") return null;
	return { word: m[1]!, body: text.slice(m[0].length) };
}

// --- notes: what a paste into the empty bar means ------------------------------------------------

/** Longer than this and pasted text isn't a title (the longest in a real 237-work library is 67). */
export const NOTE_PASTE_CHARS = 80;

/**
 * Whether text pasted into the empty bar is plainly a note rather than a search or a command: it has
 * a line break, a link, is longer than a title could sensibly be, or is a quotation in quote marks.
 * Short single-line text stays search or command text. Ends are trimmed first, so a copied line's
 * trailing newline doesn't count.
 */
export function pasteIsNote(raw: string): boolean {
	const text = raw.trim();
	if (!text) return false;
	if (/[\r\n]/.test(text)) return true;
	if (/\bhttps?:\/\/\S/i.test(text) || /(^|\s)www\.\S+\.\S/i.test(text)) return true;
	if (text.length > NOTE_PASTE_CHARS) return true;
	return /^(“[^”]+”|"[^"]+"|«[^»]+»|「[^」]+」|『[^』]+』)$/.test(text);
}

/**
 * An @ mention being typed in a note, from the start of the note to the caret: the @ (at the start,
 * after a space, or after punctuation such as "." or "(", never after a letter or digit, so an email
 * address isn't one) and what follows it, which must start with a letter or digit. Titles have
 * spaces, so the mention runs on until it stops naming anything (the core decides that). Null when
 * there's none.
 */
export function noteMention(beforeCaret: string): { at: number; query: string } | null {
	const m = /(^|[\s.,;:!?()[\]{}"“”‘’'«»—])@([\p{L}\p{N}][^\n@]{0,59})$/u.exec(beforeCaret);
	if (!m) return null;
	return { at: m.index + m[1]!.length, query: m[2]! };
}

/**
 * Every action word, in the order a partial first word completes to them: the common verbs first,
 * so "re" is read (not remove) and "d" is drop (not delete, which you'd rather type out).
 */
export const COMPLETION_ORDER = [
	"read",
	"watched",
	"played",
	"listened",
	"finish",
	"start",
	"rate",
	"love",
	"add",
	"save",
	"queue",
	"hold",
	"drop",
	"caught",
	"open",
	"note",
	"log",
	"done",
	"backlog",
	"pause",
	"begin",
	"unlove",
	"complete",
	"finished",
	"watch",
	"play",
	"listen",
	"delete",
	"del",
	"remove",
];

/**
 * Tab's completion while the first word is still being typed: "fi" → "finish ". Two letters at least,
 * so a one-letter search keeps Tab for the scope. A whole action word just gains its space. Null when
 * the text isn't the start of an action word.
 */
export function completeAction(text: string, prefixes: Record<string, Kind> = {}): { accept: string; hint: string } | null {
	const pad = text.length - text.trimStart().length;
	const lead = PREFIX.exec(text.slice(pad));
	const typed = text.slice(pad + (lead && prefixes[lead[1]!.toLowerCase()] ? lead[0].length : 0));
	if (!/^[a-z]{2,}$/i.test(typed)) return null;
	const word = COMPLETION_ORDER.find((a) => a.startsWith(typed.toLowerCase()));
	if (!word) return null;
	const hint = word.slice(typed.length);
	return { accept: `${text}${hint} `, hint };
}

// --- the arguments after the title -------------------------------------------------------------

export type CommandPosition =
	/** A place in the work: "250", "ch 250", "s2e4". `unit` only when one was typed. */
	| { type: "at"; value: number; season: number | null; unit: Unit | null }
	/** "+3": that many more units. */
	| { type: "more"; count: number };

export interface CommandArgs {
	position?: CommandPosition;
	/** As stored: 2–10, ★ to ★★★★★ in half stars. */
	rating?: number;
	/** As stored: "2019", "2019-03" or "2019-03-04". */
	date?: string;
	/** What's wrong with an argument, in plain words ("That's in the future."). It still counts as one. */
	problem?: string;
}

const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const num = (s: string) => Number(s.replace(",", "."));
const UNIT_WORDS: Record<string, Unit> = {
	ch: "chapter",
	chapter: "chapter",
	ep: "episode",
	e: "episode",
	episode: "episode",
	vol: "volume",
	v: "volume",
	volume: "volume",
	p: "page",
	pg: "page",
	page: "page",
	track: "track",
	tr: "track",
};
const SEASON = new RegExp(String.raw`^(?:s|season)\s?(\d+)\s?(?:e|ep|episode)\.?\s?${NUMBER}$`);
const UNIT_AT = new RegExp(String.raw`^(${Object.keys(UNIT_WORDS).join("|")})\.?\s?${NUMBER}$`);

/** Positions go in whole or half steps and start above zero. */
function positionProblem(v: number): string | undefined {
	if (v <= 0) return "Positions start at 1.";
	if (Math.round(v * 2) !== v * 2) return "Positions go in whole or half steps, like 102.5.";
	return undefined;
}

/** "250", "+3", "s2e4", "ch 250", "v10": where progress goes. Null when the words aren't a position. */
function readPosition(words: string[]): CommandArgs | null {
	const s = words.join(" ").toLowerCase();
	let m = new RegExp(String.raw`^\+\s?${NUMBER}$`).exec(s);
	if (m) {
		const count = num(m[1]!);
		const problem = count > 10_000 ? "That's a lot at once. Type the position instead." : positionProblem(count);
		return { position: { type: "more", count }, problem };
	}
	m = new RegExp(`^${NUMBER}$`).exec(s);
	if (m) return { position: { type: "at", value: num(m[1]!), season: null, unit: null }, problem: positionProblem(num(m[1]!)) };
	m = SEASON.exec(s);
	if (m) {
		const season = Number(m[1]);
		const value = num(m[2]!);
		return { position: { type: "at", value, season, unit: "episode" }, problem: season < 1 ? "Seasons start at 1." : positionProblem(value) };
	}
	m = UNIT_AT.exec(s);
	if (m) return { position: { type: "at", value: num(m[2]!), season: null, unit: UNIT_WORDS[m[1]!]! }, problem: positionProblem(num(m[2]!)) };
	return null;
}

/**
 * "4.5", "4,5", "4½", "★★★★½" → a rating. `wide` lets any number through (rate); for finish a rating
 * has one or two digits, so "2019" stays a year. Null when the word isn't shaped like a rating.
 */
function readRating(word: string, wide: boolean): CommandArgs | null {
	let starsN: number | null = null;
	const m = new RegExp(wide ? String.raw`^(\d+)(?:[.,](\d+))?$` : String.raw`^(\d{1,2})(?:[.,](\d+))?$`).exec(word);
	if (m) starsN = num(word);
	else if (/^\d?½$/.test(word)) starsN = Number(word.slice(0, -1) || 0) + 0.5;
	else if (/^★{1,5}½?$/.test(word)) starsN = word.replace("½", "").length + (word.endsWith("½") ? 0.5 : 0);
	if (starsN === null) return null;
	// The tiers run from ★ (2) to ★★★★★ (10): half a star can't be stored.
	if (starsN < 1 || starsN > 5) return { problem: "Ratings go from 1 to 5 stars." };
	if (Math.round(starsN * 2) !== starsN * 2) return { problem: "Ratings go in half stars, like 4.5." };
	return { rating: starsN * 2 };
}

const isMonthWord = (w: string) => w === "sept" || (w.length >= 3 && MONTH_NAMES.some((n) => n.toLowerCase().startsWith(w)));

/** One word of a date: a year, a small number, a month's name, or a whole date like 2019-03-04 or 4/3/2019. */
function dateWordType(raw: string): "year" | "num" | "month" | "full" | null {
	const w = raw.toLowerCase().replace(/[,.]$/, "");
	if (/^\d{4}$/.test(w)) return "year";
	if (/^\d{1,2}$/.test(w)) return "num";
	if (/^[a-z]+$/.test(w) && isMonthWord(w)) return "month";
	if (/^\d{4}[-/.]\d{1,2}(?:[-/.]\d{1,2})?$/.test(w) || /^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}$/.test(w) || /^\d{1,2}\/\d{4}$/.test(w)) return "full";
	return null;
}

/** Yesterday, as a stored day, from today ("YYYY-MM-DD"). */
export function dayBefore(today: string): string {
	const [y, m, d] = today.split("-").map(Number);
	return localDate(new Date(y!, m! - 1, d! - 1));
}

/**
 * A date written the way parseDateInput reads them (2019 · Mar 2019 · 4 Mar 2019 · 2019-03-04), or
 * today / yesterday. Only words that look like a date count: a year, or a whole date, must be there,
 * so "finish dune 4" is a rating and never 4 o'clock. Null when the words aren't a date.
 */
function readDate(words: string[], today: string): CommandArgs | null {
	if (words.length === 1) {
		const w = words[0]!.toLowerCase();
		if (w === "today") return { date: today };
		if (w === "yesterday") return { date: dayBefore(today) };
	}
	if (!words.length || words.length > 3) return null;
	const types = words.map(dateWordType);
	if (types.includes(null)) return null;
	const anchors = types.filter((t) => t === "year" || t === "full").length;
	if (anchors !== 1 || (types.includes("full") && words.length > 1) || types.filter((t) => t === "month").length > 1) return null;
	const r = parseDateInput(words.join(" "), today);
	return r.ok ? { date: r.value } : { problem: r.error };
}

/** Two halves of the arguments, as one: the first problem wins. */
const both = (a: CommandArgs, b: CommandArgs): CommandArgs => ({ ...a, ...b, problem: a.problem ?? b.problem });

/**
 * finish: a rating and a date, both optional, in either order. A small number on either side is the
 * rating ("4 mar 2019" is ★★★★ in March, "2019 4" is ★★★★ in 2019); a reading with no problem wins,
 * so "12 mar 2019" is still the 12th.
 */
function readFinish(words: string[], today: string): CommandArgs | null {
	if (!words.length) return {};
	const options: CommandArgs[] = [];
	const first = readRating(words[0]!, false);
	const last = readRating(words[words.length - 1]!, false);
	if (first && words.length === 1) options.push(first);
	if (first && words.length > 1) {
		const d = readDate(words.slice(1), today);
		if (d) options.push(both(first, d));
	}
	if (last && words.length > 1) {
		const d = readDate(words.slice(0, -1), today);
		if (d) options.push(both(d, last));
	}
	const d = readDate(words, today);
	if (d) options.push(d);
	return options.find((o) => !o.problem) ?? options[0] ?? null;
}

/**
 * Reads the words after the title as the action's arguments. Null when they don't look like
 * arguments at all, so they must belong to the title. Arguments that look right but can't be used
 * (6 stars, a date in the future) come back with a problem, so the bar can say what's wrong.
 * `today` is "YYYY-MM-DD": dates after it are refused.
 */
export function parseArgs(action: CommandAction, words: string[], today: string): CommandArgs | null {
	switch (action) {
		case "log":
			return words.length ? readPosition(words) : {};
		case "finish":
			return readFinish(words, today);
		case "start":
			return words.length ? readDate(words, today) : {};
		case "rate":
			if (!words.length) return { problem: "Add a rating from 1 to 5 stars, like 4.5." };
			return words.length === 1 ? readRating(words[0]!, true) : null;
		default:
			return words.length ? null : {};
	}
}

// --- matching titles ---------------------------------------------------------------------------

/** "Frieren: Beyond Journey’s End" → ["frieren", "beyond", "journeys", "end"]: lowercase, no accents or punctuation. */
export function titleWords(s: string): string[] {
	return s
		.normalize("NFKD")
		.replace(/\p{M}+/gu, "")
		.toLowerCase()
		.replace(/['’`]/g, "")
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);
}

/** One typo at most: a letter missing, extra, wrong or two swapped (optimal string alignment). */
function oneTypo(a: string, b: string): boolean {
	if (Math.abs(a.length - b.length) > 1) return false;
	const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
	for (let j = 1; j <= b.length; j++) d[0]![j] = j;
	for (let i = 1; i <= a.length; i++) {
		for (let j = 1; j <= b.length; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
			d[i]![j] = v;
		}
	}
	return d[a.length]![b.length]! <= 1;
}

/**
 * Does a typed word name a title word? A start of it ("bla" for blade), or with `typo`, a word of four
 * letters or more one slip away. Numbers must match whole, so "blade runner 2" never reads as
 * Blade Runner 2049 and the 2 stays free to be a rating.
 */
function wordMatches(typed: string, word: string, typo: boolean): boolean {
	if (/^\d+$/.test(typed)) return typed === word;
	if (word.startsWith(typed)) return true;
	return typo && typed.length >= 4 && /^\p{L}+$/u.test(typed) && (oneTypo(typed, word) || oneTypo(typed, word.slice(0, typed.length)));
}

/** The typed words, in order, among the title's words (not necessarily next to each other). */
function inOrder(q: string[], t: string[], typo: boolean): boolean {
	let j = 0;
	for (const w of q) {
		while (j < t.length && !wordMatches(w, t[j]!, typo)) j++;
		if (j++ >= t.length) return false;
	}
	return true;
}

/**
 * How well what was typed names a title: 0 when it doesn't. The whole title is 100, its start 90,
 * its words in order 80 ("beginning end"), its initials 70 ("tbate", "aot"; 65 for the start of
 * them), the same words with a typo 60.
 */
export function titleScore(typed: string, title: string): number {
	const q = titleWords(typed);
	const t = titleWords(title);
	if (!q.length || !t.length) return 0;
	if (q.join(" ") === t.join(" ")) return 100;
	if (q.length <= t.length && q.every((w, i) => wordMatches(w, t[i]!, false))) return 90;
	if (inOrder(q, t, false)) return 80;
	if (q.length === 1 && q[0]!.length >= 2 && t.length >= 2) {
		const initials = t.map((w) => w[0]).join("");
		if (initials === q[0]) return 70;
		if (initials.startsWith(q[0]!)) return 65;
	}
	return inOrder(q, t, true) ? 60 : 0;
}

/** A complete Pick request navigates in either command bar. Other titles remain searchable. */
export function readPick(text: string) {
	const match = /^pick (?:something )?(?:(short|medium|long) )?from (?:(?:my|the) )?(queue|saved|backlog)$/i.exec(text.trim().replace(/\s+/g, " "));
	if (!match) return null;
	const length = (match[1]?.toLowerCase() ?? null) as "short" | "medium" | "long" | null;
	const pool = match[2]!.toLowerCase();
	return { length, pool: pool === "backlog" ? "all" as const : pool as "queue" | "saved" };
}
