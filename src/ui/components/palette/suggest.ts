import { stars } from "../../../shared/command";
import type { CommandAction, CommandPlan, Kind } from "../../../shared/rpc";
import { kindInfo } from "../../lib/kinds";

// The bar's last segment: what goes after the title (a position, stars, a date). Its placeholder says
// what belongs there, and the rows under it are values you can take with Tab, each with what it
// means. The words are the grammar's (src/shared/command.ts parseArgs); nothing here decides anything.

export interface Suggestion {
	/** What Tab types into the segment. */
	text: string;
	/** The stars it gives, set apart in the accent as stars are everywhere. */
	stars?: string;
	label: string;
}

/** The amount segment's placeholder, or null for actions that take nothing after the title. */
export function amountHint(action: CommandAction): string | null {
	switch (action) {
		case "save":
		case "queue":
			return "because… (optional)";
		case "log":
			return "250, +3 or s2e4";
		case "finish":
			return "stars, and when";
		case "rate":
			return "1 to 5";
		case "start":
			return "when, if not today";
		default:
			return null;
	}
}

/** What the segment's rows are about, as their heading. */
export function amountHeading(action: CommandAction): string {
	return action === "log" ? "Where you’re up to" : action === "rate" ? "Stars" : action === "start" ? "When" : "Stars and when";
}

const RATINGS = [10, 9, 8, 7, 6, 5, 4, 3, 2];
/** 9 → "4.5", as typed. */
const typedRating = (r: number) => String(r / 2);

/**
 * The values to offer for what's typed so far: those that start like it. `next` is the plan's next
 * unit for logging; `rating` the entry's current one, so rate can say which it has now.
 */
export function amountSuggestions(action: CommandAction, typed: string, ctx: { kind: Kind; next: CommandPlan["next"]; rating: number | null }): Suggestion[] {
	const all: Suggestion[] = [];
	switch (action) {
		case "log": {
			if (ctx.next) all.push({ text: ctx.next.text, label: `${ctx.next.label}, the next one` });
			all.push({ text: "+3", label: "three more from where you are" });
			if (kindInfo(ctx.kind).unit === "episode") all.push({ text: "s2e4", label: "season 2, episode 4" });
			else if (kindInfo(ctx.kind).unit === "chapter") all.push({ text: "vol 10", label: "count in volumes instead" });
			break;
		}
		case "finish":
			all.push({ text: "today", label: "finished today" }, { text: "yesterday", label: "finished yesterday" });
			for (const r of [10, 9, 8]) all.push({ text: typedRating(r), stars: stars(r), label: "finished today" });
			all.push({ text: "4.5 mar 2019", stars: stars(9), label: "finished March 2019" });
			break;
		case "rate":
			for (const r of RATINGS) all.push({ text: typedRating(r), stars: stars(r), label: ctx.rating === r ? "its rating now" : "" });
			break;
		case "start":
			all.push({ text: "today", label: "started today" }, { text: "yesterday", label: "started yesterday" }, { text: "2019", label: "a year, a month or a day" });
			break;
	}
	const t = typed.trim().toLowerCase();
	return t ? all.filter((s) => s.text.toLowerCase().startsWith(t) && s.text.toLowerCase() !== t) : all;
}
