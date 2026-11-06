import type { Kind, Status, Unit } from "../../shared/rpc";

export const STATUS_ORDER: Status[] = ["in_progress", "caught_up", "on_hold", "revisit", "hiatus", "dropped", "backlog", "completed"];

export const STATUS_LABEL: Record<Status, string> = {
	in_progress: "In progress",
	caught_up: "Caught up",
	on_hold: "On hold",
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
	light_novel: "Light novel",
	web_novel: "Web novel",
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
