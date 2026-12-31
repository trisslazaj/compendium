import { datePrecision, formatDate, isDate } from "../../shared/dates";
import type { Kind, Status, Unit } from "../../shared/rpc";
import { kindLabel } from "./kinds";

export const STATUS_ORDER: Status[] = ["in_progress", "caught_up", "hiatus", "on_hold", "revisit", "dropped", "backlog", "completed"];

/** The Library's tabs. Eight statuses fold into four: caught up and hiatus count as in progress; revisit and dropped as on hold. */
export type LibraryTab = "all" | "active" | "paused" | "backlog" | "completed";
export const LIBRARY_TABS: { id: Exclude<LibraryTab, "all">; label: string; statuses: Status[] }[] = [
	{ id: "active", label: "In Progress", statuses: ["in_progress", "caught_up", "hiatus"] },
	{ id: "paused", label: "On Hold", statuses: ["on_hold", "revisit", "dropped"] },
	{ id: "backlog", label: "Backlog", statuses: ["backlog"] },
	{ id: "completed", label: "Completed", statuses: ["completed"] },
];
export const tabForStatus = (s: Status): LibraryTab => LIBRARY_TABS.find((t) => t.statuses.includes(s))?.id ?? "all";

// Title Case, like the rest of the Mac: tabs, section headings, menus.
export const STATUS_LABEL: Record<Status, string> = {
	in_progress: "In Progress",
	caught_up: "Caught Up",
	on_hold: "On Hold",
	revisit: "Revisit",
	hiatus: "Hiatus",
	dropped: "Dropped",
	backlog: "Backlog",
	completed: "Completed",
};

// Kind labels, verbs and default units live in the kind registry: see lib/kinds.ts.

export const UNIT_LABEL: Record<Unit, string> = {
	episode: "Episode",
	chapter: "Chapter",
	volume: "Volume",
	page: "Page",
	track: "Track",
	none: "No progress",
};

/** "episodes", "chapters"… shared with the core, which counts them in the diary. */
export { UNIT_PLURAL } from "../../shared/kinds";

export const ROLES = ["author", "artist", "writer", "director", "creator", "studio", "developer", "publisher", "musician"] as const;

export const ROLE_LABEL: Record<string, string> = {
	author: "Author",
	artist: "Art",
	writer: "Writer",
	director: "Director",
	creator: "Creator",
	studio: "Studio",
	developer: "Developer",
	publisher: "Publisher",
	musician: "Artist",
};

/** 9 → "★★★★½", null → "" */
export function stars(rating: number | null | undefined): string {
	if (!rating) return "";
	return "★".repeat(Math.floor(rating / 2)) + (rating % 2 ? "½" : "");
}

/** "2005-04-13" → "13 Apr 2005", "2005-04" → "Apr 2005", "2005" → "2005". Lives with the other date rules. */
export { formatDate } from "../../shared/dates";

export function relativeDay(iso: string): string {
	const then = new Date(iso);
	const days = Math.round((Date.now() - then.getTime()) / 86_400_000);
	if (days <= 0) return "today";
	if (days === 1) return "yesterday";
	if (days < 30) return `${days} days ago`;
	return then.toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

/** Stable hue for placeholder covers, from the title. */
export function titleHue(title: string): number {
	let h = 0;
	for (const ch of title) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
	return h % 360;
}

/** "Manga · 1997", or just "Manga" when the year is unknown. */
export function kindYear(kind: Kind, year: number | null | undefined): string {
	return year ? `${kindLabel(kind)} · ${year}` : kindLabel(kind);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "2026-11-04" or an ISO timestamp → "Nov 4" this year, "Nov 4, 2025" otherwise. An entry date
 * known only by its month or year reads "Nov 2025" or "2025" (JavaScript would read "2025" as 1 Jan).
 */
export function shortDate(d: string | null | undefined, now = new Date()): string {
	if (!d) return "";
	if (isDate(d) && datePrecision(d) !== "day") return formatDate(d);
	const date = d.length <= 10 ? new Date(`${d}T12:00:00`) : new Date(d);
	if (Number.isNaN(date.getTime())) return "";
	const md = `${MONTHS[date.getMonth()]} ${date.getDate()}`;
	return date.getFullYear() === now.getFullYear() ? md : `${md}, ${date.getFullYear()}`;
}

/** Capitalised relative day for lists and Quick Look: Today, Yesterday, 3 days ago, Last week, Nov 4. */
export function relDay(iso: string | null | undefined, now = new Date()): string {
	if (!iso) return "";
	const then = iso.length <= 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
	const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const days = Math.round((startOf(now) - startOf(then)) / 86_400_000);
	if (days <= 0) return "Today";
	if (days === 1) return "Yesterday";
	if (days < 7) return `${days} days ago`;
	if (days < 14) return "Last week";
	if (days < 45) return `${Math.round(days / 7)} weeks ago`;
	return shortDate(iso, now);
}

/** "Friday, November 6" */
export function longToday(now = new Date()): string {
	return now.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" });
}

/** "1 work", "3 works" */
export function plural(n: number, one: string, many = `${one}s`): string {
	return `${n} ${n === 1 ? one : many}`;
}

/** Now's title: the biggest type that keeps a title to two lines, or three at the smallest. */
export function titleSize(title: string, room: number): number {
	const longest = Math.max(...title.split(/\s+/).map((w) => w.length));
	return [52, 44, 37].find((px) => title.length * px * 0.46 <= room * 1.7 && longest * px * 0.52 <= room) ?? 30;
}
