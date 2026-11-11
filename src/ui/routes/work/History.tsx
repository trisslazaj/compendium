import { useState } from "react";
import type { HistoryEvent, Kind, Progress, Status, Unit, WorkView } from "../../../shared/rpc";
import { StarText } from "../../components/Stars";
import { formatDate, shortDate, STATUS_LABEL, stars } from "../../lib/format";
import { kindInfo } from "../../lib/kinds";
import { LinkButton, localDay, Section } from "./parts";
import { progressShort } from "./progress";

// The entry's history as a diary at the bottom of the work page.

export interface DiaryRow {
	day: string; // YYYY-MM-DD, local
	label: string;
	text: string;
}

const quote = (v: unknown) => {
	const s = String(v ?? "").replace(/\s+/g, " ").trim();
	return `“${s.length > 60 ? `${s.slice(0, 57)}…` : s}”`;
};

/** One history event in a few words: "Read Ch. 42", "Rated ★★★★½", "Finished". */
export function phrase(e: HistoryEvent, kind: Kind, unit: Unit): string {
	switch (e.type) {
		case "created": {
			const s = (e.to as { status?: Status } | null)?.status;
			return s ? `Added as ${STATUS_LABEL[s]}` : "Added to your library";
		}
		case "status": {
			const to = e.to as Status;
			if (to === "completed") return "Finished";
			if (to === "in_progress") return "Started";
			if (to === "dropped") return "Dropped";
			if (to === "caught_up") return "Caught up";
			return `Moved to ${STATUS_LABEL[to] ?? String(to)}`;
		}
		case "progress": {
			const p = e.to as Progress | null;
			if (!p) return "Progress cleared";
			if (p.text) return `Progress: ${quote(p.text)}`;
			const short = progressShort(p, unit);
			return short ? `${kindInfo(kind).verb} ${short}` : "Progress cleared";
		}
		case "rating":
			return e.to === null ? "Cleared the rating" : `Rated ${stars(e.to as number)}`;
		case "provisional":
			return e.to ? "Rating marked provisional" : "Rating made final";
		case "loved":
			return e.to ? "Loved" : "Removed ♥";
		case "owned":
			return e.to ? "Marked owned" : "Marked not owned";
		case "note":
			return e.to ? `Note: ${quote(e.to)}` : "Cleared the note";
		case "why":
			return e.to ? `What it changed: ${quote(e.to)}` : "Cleared what it changed";
		case "dates":
			return datesPhrase(e.from, e.to);
		case "reread": {
			const pass = (e.to as { pass?: number } | null)?.pass;
			return pass ? `Started a reread (pass ${pass})` : "Started a reread";
		}
		default:
			return e.type;
	}
}

type Dates = { started?: string | null; finished?: string | null };

/** What a dates event changed: "Finish date: 2019", "Start date: 4 Mar 2019 · Cleared the finish date". */
function datesPhrase(fromRaw: unknown, toRaw: unknown): string {
	const from = (fromRaw ?? {}) as Dates;
	const to = (toRaw ?? {}) as Dates;
	const parts: string[] = [];
	for (const [key, name] of [["started", "start"], ["finished", "finish"]] as const) {
		const after = to[key] ?? null;
		if ((from[key] ?? null) === after) continue;
		parts.push(after ? `${name === "start" ? "Start" : "Finish"} date: ${formatDate(after)}` : `Cleared the ${name} date`);
	}
	return parts.join(" · ") || "Changed the dates";
}

/** Kinds where only the day's last event matters ("Read Ch. 40, 41, 42" is just "Read Ch. 42"). */
const LAST_WINS = new Set(["progress", "rating", "provisional", "loved", "owned", "note", "why", "dates"]);

/**
 * The entry's history as diary lines, newest day first. Same-day events merge into one line,
 * in the order they happened; repeated edits of the same thing keep only the last.
 */
export function historyDiary(events: HistoryEvent[], kind: Kind, unit: Unit, now: Date = new Date()): DiaryRow[] {
	const today = localDay(now);
	const yesterday = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
	const byDay = new Map<string, HistoryEvent[]>();
	// A date set automatically with a status change (finishing sets the finish date) adds nothing to "Finished".
	const statusAt = new Set(events.filter((e) => e.type === "status").map((e) => e.at));
	const chronological = [...events].filter((e) => !(e.type === "dates" && statusAt.has(e.at))).sort((a, b) => a.at.localeCompare(b.at));
	for (const e of chronological) {
		const day = localDay(new Date(e.at));
		byDay.set(day, [...(byDay.get(day) ?? []), e]);
	}
	const rows: DiaryRow[] = [];
	for (const [day, evs] of byDay) {
		const kept = evs.filter((e, i) => !LAST_WINS.has(e.type) || !evs.slice(i + 1).some((later) => later.type === e.type));
		const label = day === today ? "Today" : day === yesterday ? "Yesterday" : shortDate(day, now);
		rows.push({ day, label, text: kept.map((e) => phrase(e, kind, unit)).join(" · ") });
	}
	return rows.reverse();
}

export function HistoryDiary({ events, work }: { events: HistoryEvent[]; work: WorkView }) {
	const [all, setAll] = useState(false);
	const rows = historyDiary(events, work.kind, work.unit);
	const shown = all ? rows : rows.slice(0, 4);
	return (
		<Section title="History" count={events.length}>
			<div className="max-w-[640px]">
				{shown.map((r) => (
					<div key={r.day} className="flex gap-4 border-line py-2 text-[12.5px] [&+&]:border-t">
						<span className="w-[110px] shrink-0 text-text-3">{r.label}</span>
						<span className="min-w-0 flex-1"><StarText text={r.text} starClass="text-accent" /></span>
					</div>
				))}
			</div>
			{rows.length > 4 && <LinkButton onClick={() => setAll(!all)}>{all ? "Show Less" : "Show All"}</LinkButton>}
		</Section>
	);
}
