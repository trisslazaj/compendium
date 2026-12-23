import { ACTION_WORDS, COMPLETION_ORDER } from "../../../shared/command";
import type { CommandAction } from "../../../shared/rpc";

// What the ⌘K bar offers before an action is chosen: one row per action, with a few plain words on
// what it does and an example to copy. The words themselves (and their synonyms) are the grammar's,
// in src/shared/command.ts; this only says them in English.

export interface ActionRow {
	action: CommandAction;
	/** The word the row puts in the action chip: the one being typed, or the action's usual word. */
	word: string;
	does: string;
	example: string;
}

/** Each action's usual word, what it does, and the rest of an example after the word. In the full list's order. */
const ABOUT: { action: CommandAction; word: string; does: string; rest: string }[] = [
	{ action: "log", word: "read", does: "log where you’re up to", rest: "tbate 250" },
	{ action: "finish", word: "finish", does: "mark it completed, with stars and a date", rest: "dune 4.5 2019" },
	{ action: "start", word: "start", does: "mark it in progress", rest: "mr robot" },
	{ action: "queue", word: "queue", does: "put it on your plan", rest: "dark age" },
	{ action: "save", word: "save", does: "keep it for later", rest: "drive because of the soundtrack" },
	{ action: "add", word: "add", does: "put it in your Backlog", rest: "blood meridian" },
	// No title and no amount: whatever follows is the note, and @ attaches a work.
	{ action: "note", word: "note", does: "keep anything in the Commonplace", rest: "what a panel @berserk" },
	{ action: "rate", word: "rate", does: "give it stars", rest: "dune 4" },
	{ action: "love", word: "love", does: "give it a ♥", rest: "frieren" },
	{ action: "hold", word: "hold", does: "put it on hold", rest: "one piece" },
	{ action: "drop", word: "drop", does: "mark it dropped", rest: "berserk" },
	{ action: "caught", word: "caught", does: "mark it caught up", rest: "one piece" },
	{ action: "open", word: "open", does: "open its page", rest: "dune" },
	{ action: "unlove", word: "unlove", does: "take its ♥ away", rest: "frieren" },
	{ action: "delete", word: "delete", does: "remove it from your library", rest: "dune" },
];

/** Logging reads best with a title that fits the verb. */
const LOG_REST: Record<string, string> = {
	watch: "severance +3",
	watched: "severance +3",
	play: "hades",
	played: "hades",
	listen: "blonde",
	listened: "blonde",
};

function rowFor(action: CommandAction, word: string): ActionRow {
	const about = ABOUT.find((a) => a.action === action)!;
	const rest = action === "log" ? (LOG_REST[word.toLowerCase()] ?? about.rest) : about.rest;
	return { action, word, does: about.does, example: `${word.toLowerCase()} ${rest}` };
}

/** Every action, for ↓ on the empty bar. */
export const ALL_ACTIONS: ActionRow[] = ABOUT.map((a) => rowFor(a.action, a.word));

/**
 * The actions a partly typed first word could be, best first: one row per action, named by the word
 * it completes to ("fi" → finish, "wa" → watched). A whole word typed comes first as itself ("done").
 * Empty when no action starts like it, or the word is finished (a space after it): that's a search.
 */
export function matchActions(typed: string): ActionRow[] {
	const word = typed.trimStart();
	const t = word.toLowerCase();
	if (!/^\p{L}+$/u.test(t)) return [];
	const rows: ActionRow[] = [];
	const exact = ACTION_WORDS[t];
	if (exact) rows.push(rowFor(exact, word));
	for (const w of COMPLETION_ORDER) {
		const action = ACTION_WORDS[w]!;
		if (w.startsWith(t) && !rows.some((r) => r.action === action)) rows.push(rowFor(action, w));
	}
	return rows;
}
