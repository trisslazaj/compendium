import type { Kind, Status, Unit } from "../../shared/rpc";

export const STATUS_ORDER: Status[] = ["in_progress", "caught_up", "hiatus", "on_hold", "revisit", "backlog", "completed", "dropped"];

/** The Library's tabs. Eight statuses fold into five: caught up and hiatus count as in progress, revisit as on hold. */
export type LibraryTab = "all" | "active" | "paused" | "backlog" | "completed" | "dropped";
export const LIBRARY_TABS: { id: Exclude<LibraryTab, "all">; label: string; statuses: Status[] }[] = [
	{ id: "active", label: "In Progress", statuses: ["in_progress", "caught_up", "hiatus"] },
	{ id: "paused", label: "On Hold", statuses: ["on_hold", "revisit"] },
	{ id: "backlog", label: "Backlog", statuses: ["backlog"] },
	{ id: "completed", label: "Completed", statuses: ["completed"] },
	{ id: "dropped", label: "Dropped", statuses: ["dropped"] },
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

export const KIND_LABEL: Record<Kind, string> = {
	movie: "Movie",
	show: "Show",
	anime: "Anime",
	manga: "Manga",
	manhwa: "Manhwa",
	manhua: "Manhua",
	light_novel: "Light Novel",
	web_novel: "Web Novel",
	book: "Book",
	comic: "Comic",
	game: "Game",
	album: "Album",
};

export const KINDS = Object.keys(KIND_LABEL) as Kind[];

export const UNIT_LABEL: Record<Unit, string> = {
	episode: "Episode",
	chapter: "Chapter",
	volume: "Volume",
	page: "Page",
	track: "Track",
	none: "No progress",
};

export const UNIT_PLURAL: Record<Unit, string> = {
	episode: "episodes",
	chapter: "chapters",
	volume: "volumes",
	page: "pages",
	track: "tracks",
	none: "",
};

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

/** "2005-04-13" → "13 Apr 2005", "2005-04" → "Apr 2005", "2005" → "2005" */
export function formatDate(d: string | null | undefined): string {
	if (!d) return "";
	const [y, m, day] = d.split("-").map(Number);
	const month = m ? new Date(2000, m - 1, 1).toLocaleString("en", { month: "short" }) : "";
	return [day, month, y].filter(Boolean).join(" ");
}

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
	return year ? `${KIND_LABEL[kind]} · ${year}` : KIND_LABEL[kind];
}

/** What you do with a kind: Read, Watched, Played, Listened to. */
export const VERB: Record<Kind, string> = {
	manga: "Read",
	manhwa: "Read",
	manhua: "Read",
	light_novel: "Read",
	web_novel: "Read",
	book: "Read",
	comic: "Read",
	anime: "Watched",
	show: "Watched",
	movie: "Watched",
	game: "Played",
	album: "Listened to",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-04" or an ISO timestamp → "Nov 4" this year, "Nov 4, 2025" otherwise. */
export function shortDate(d: string | null | undefined, now = new Date()): string {
	if (!d) return "";
	const date = d.length <= 10 ? new Date(`${d}T12:00:00`) : new Date(d);
	if (Number.isNaN(date.getTime())) return "";
	const md = `${MONTHS[date.getMonth()]} ${date.getDate()}`;
	return date.getFullYear() === now.getFullYear() ? md : `${md}, ${date.getFullYear()}`;
}

/** Capitalised relative day for lists and the status bar: Today, Yesterday, 3 days ago, Last week, Nov 4. */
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

/** The unit a new work of this kind counts in. */
export const DEFAULT_UNIT: Record<Kind, Unit> = {
	movie: "none",
	show: "episode",
	anime: "episode",
	manga: "chapter",
	manhwa: "chapter",
	manhua: "chapter",
	web_novel: "chapter",
	light_novel: "volume",
	comic: "volume",
	book: "none",
	game: "none",
	album: "none",
};

/** "Start Reread", "Start Rewatch"… for a finished entry. */
export const AGAIN: Record<string, string> = { Read: "Reread", Watched: "Rewatch", Played: "Replay", "Listened to": "Relisten" };
