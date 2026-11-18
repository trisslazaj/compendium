// "Where to Find" (docs/SPEC.md): places that might have a work, each one a search link made from
// the work's title. Nothing is fetched or checked: a place is a name and a URL with {title} in it,
// and picking one opens that search in your browser. The list is a setting (find_places), so the
// ones below are only where a new library starts; Settings → Where to Find edits it.

import type { Kind } from "./rpc";

export interface FindPlace {
	/** As the menu shows it: "JustWatch". Unique, whatever the capitals. */
	name: string;
	/**
	 * The search link. {title} is replaced by the work's title; {creator} and {year} are there too
	 * (empty when unknown). %s works like {title}, as in a browser's custom search engines.
	 */
	url: string;
	/** The kinds it's offered for. Empty means every kind. */
	kinds: Kind[];
}

/** What a link is made from. */
export interface FindSubject {
	title: string;
	creator?: string | null;
	year?: number | null;
}

const SCREEN = ["movie", "show", "anime"];
const COMICS_JP = ["manga", "light_novel"];
const WEBTOONS = ["manhwa", "manhua"];

/** Where a new library starts: shops, libraries and official readers, by kind. */
export const DEFAULT_FIND_PLACES: FindPlace[] = [
	{ name: "JustWatch", url: "https://www.justwatch.com/us/search?q={title}", kinds: SCREEN },
	{ name: "Crunchyroll", url: "https://www.crunchyroll.com/search?q={title}", kinds: ["anime"] },
	{ name: "MANGA Plus", url: "https://mangaplus.shueisha.co.jp/search_result?keyword={title}", kinds: ["manga"] },
	{ name: "VIZ", url: "https://www.viz.com/search?search={title}", kinds: ["manga"] },
	{ name: "BookWalker", url: "https://global.bookwalker.jp/search/?word={title}", kinds: COMICS_JP },
	{ name: "WEBTOON", url: "https://www.webtoons.com/en/search?keyword={title}", kinds: WEBTOONS },
	{ name: "Tapas", url: "https://tapas.io/search?q={title}", kinds: WEBTOONS },
	{ name: "Royal Road", url: "https://www.royalroad.com/fictions/search?title={title}", kinds: ["web_novel"] },
	{ name: "Webnovel", url: "https://www.webnovel.com/search?keywords={title}", kinds: ["web_novel"] },
	{ name: "Open Library", url: "https://openlibrary.org/search?q={title}", kinds: ["book"] },
	{ name: "Project Gutenberg", url: "https://www.gutenberg.org/ebooks/search/?query={title}", kinds: ["book"] },
	{ name: "Bookshop.org", url: "https://bookshop.org/search?keywords={title}", kinds: ["book"] },
	{ name: "WorldCat", url: "https://search.worldcat.org/search?q={title}", kinds: ["book", "comic"] },
	{ name: "Hoopla", url: "https://www.hoopladigital.com/search?q={title}", kinds: ["comic"] },
	{ name: "Steam", url: "https://store.steampowered.com/search/?term={title}", kinds: ["game"] },
	{ name: "GOG", url: "https://www.gog.com/en/games?query={title}", kinds: ["game"] },
	{ name: "IsThereAnyDeal", url: "https://isthereanydeal.com/search/?q={title}", kinds: ["game"] },
	{ name: "Bandcamp", url: "https://bandcamp.com/search?q={title}%20{creator}", kinds: ["album"] },
	{ name: "Apple Music", url: "https://music.apple.com/us/search?term={title}%20{creator}", kinds: ["album"] },
	{ name: "Spotify", url: "https://open.spotify.com/search/{title}%20{creator}", kinds: ["album"] },
	{ name: "Web Search", url: "https://duckduckgo.com/?q={title}", kinds: [] },
];

const SLOT = /\{title\}|\{creator\}|\{year\}|%s/g;

/** Does the link have somewhere for the title to go? */
export const hasTitleSlot = (url: string) => /\{title\}|%s/.test(url);

/** Only web links: a place can never open a file or another app. */
export const isWebUrl = (url: string) => /^https?:\/\/[^\s/]+/i.test(url);

/** The search link for one work at one place, or null when the place's URL isn't a web link. */
export function findUrl(place: Pick<FindPlace, "url">, subject: FindSubject): string | null {
	const template = place.url.trim();
	if (!isWebUrl(template)) return null;
	const fill: Record<string, string> = {
		"{title}": subject.title.trim(),
		"%s": subject.title.trim(),
		"{creator}": subject.creator?.trim() ?? "",
		"{year}": subject.year ? String(subject.year) : "",
	};
	const url = template.replace(SLOT, (slot) => encodeURIComponent(fill[slot] ?? ""));
	// A missing creator or year leaves a stray encoded space at the end of the search.
	return url.replace(/(?:%20|\+)+(?=$|[&#])/g, "");
}

/** The places offered for a kind, in the list's order. */
export const placesFor = <P extends Pick<FindPlace, "kinds">>(places: readonly P[], kind: Kind): P[] =>
	places.filter((p) => !p.kinds.length || p.kinds.includes(kind));
