import type { Status } from "../../shared/rpc";
import { normalizeText } from "./compendium";
import { matchKey, type ImportDraft } from "./match";

// Backloggd has no export, so you paste lists, one batch per status under a header line.
// See docs/SPEC.md, "Backloggd". Compendium never contacts Backloggd.

const HEADERS: [RegExp, Status][] = [
	[/^(played|completed|mastered|retired)$/, "completed"], // Retired: stopped a game with no ending
	[/^playing$/, "in_progress"],
	[/^(backlog|wishlist)$/, "backlog"],
	[/^shelved$/, "on_hold"],
	[/^abandoned$/, "dropped"],
];

/** "Played", "Played:", "Played (42)", "## Played 42 games" → the status, else null. */
function headerStatus(line: string): Status | null {
	const word = line
		.toLowerCase()
		.replace(/[:()]/g, " ")
		.replace(/\b\d+\b/g, " ")
		.replace(/\bgames?\b/g, " ")
		.trim();
	return HEADERS.find(([re]) => re.test(word))?.[1] ?? null;
}

const MARKER = /^(?:[-–—•◦*]|\d+[.)])\s+/;

/** Pulls a trailing rating off a line: "— 4.5", "- 9/10", "★★★★½", "\t4". Returns the half-star rating (2–10). */
export function takeRating(line: string): { rest: string; rating: number | null; warning: string | null } {
	let m = /\s*[—–\-:]?\s*(\d+(?:\.\d+)?)\s*\/\s*10\s*$/.exec(line);
	if (m) return finish(line.slice(0, m.index), Math.round(Number(m[1])), null);
	m = /\s*[—–\-:]?\s*(★+)(½)?\s*$/.exec(line);
	if (m) return finish(line.slice(0, m.index), m[1]!.length * 2 + (m[2] ? 1 : 0), null);
	// A bare number needs a separator, so "Persona 5" stays a title.
	m = /(?:\s+[—–-]\s*|\s*:\s*|\t+)(\d+(?:\.\d+)?)\s*$/.exec(line);
	if (m) {
		const v = Number(m[1]);
		// 0.5–5 is Backloggd's star scale; 6–10 can only be its 10-point display.
		if (v <= 5) return finish(line.slice(0, m.index), Math.round(v * 2), null);
		if (v <= 10) return finish(line.slice(0, m.index), Math.round(v), `Read ${m[1]} as ${m[1]}/10.`);
	}
	return { rest: line, rating: null, warning: null };
}

function finish(rest: string, rating: number, warning: string | null) {
	if (rating < 2) return { rest: rest.trim(), rating: 2, warning: "That rating was below ★, so it became ★." };
	if (rating > 10) return { rest: rest.trim(), rating: null, warning: "That rating was out of range, so it was left off." };
	return { rest: rest.trim(), rating, warning };
}

export function backloggdDrafts(text: string): ImportDraft[] {
	let status: Status = "completed"; // no header means played
	const drafts: ImportDraft[] = [];
	const seen = new Map<string, ImportDraft>();
	normalizeText(text)
		.split("\n")
		.forEach((rawLine, i) => {
			const line = rawLine.trim();
			if (!line) return;
			const header = headerStatus(line);
			if (header) {
				status = header;
				return;
			}
			const body = line.replace(MARKER, "");
			const { rest, rating, warning } = takeRating(body);
			const yearMatch = /\s*\((\d{4})\)\s*$/.exec(rest);
			const title = (yearMatch ? rest.slice(0, yearMatch.index) : rest).trim();
			if (!title) return;
			const key = matchKey(title);
			const dupe = seen.get(key);
			if (dupe) {
				dupe.warnings.push(`Also listed on line ${i + 1}.`);
				return;
			}
			const draft: ImportDraft = {
				lineNo: i + 1,
				raw: line,
				title,
				kind: "game",
				kinds: ["game"],
				year: yearMatch ? Number(yearMatch[1]) : null,
				status,
				rating,
				provisional: rating === null ? null : status === "completed" || status === "dropped" ? false : null,
				loved: false,
				progress: null,
				note: null,
				why: null,
				owned: false,
				timesCompleted: null,
				startedOn: null,
				finishedOn: null,
				warnings: warning ? [warning] : [],
				ref: null,
			};
			seen.set(key, draft);
			drafts.push(draft);
		});
	return drafts;
}
