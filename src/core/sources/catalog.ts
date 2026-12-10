import type { Kind } from "../kinds";
import type { SecretAccount } from "../secrets";

// What the Settings page shows for each data source: its keys in Sources, its credit in About.
export interface SourceKeyField {
	account: SecretAccount;
	label: string;
}

export interface SourceInfo {
	id: string;
	name: string;
	covers: Kind[];
	/** Keys the user pastes in. Empty for keyless sources. */
	keys: SourceKeyField[];
	getKeyUrl?: string;
	note?: string;
	/** The source's home page, linked from Settings → About. */
	site: string;
	/** What its terms ask us to say, shown under its name in About. */
	credit?: string;
}

/** TMDB's Terms §3 sentence, shown next to its logo. */
export const TMDB_NOTICE = "This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.";

export const SOURCES: SourceInfo[] = [
	{
		id: "tmdb",
		name: "TMDB",
		covers: ["movie", "show"],
		keys: [{ account: "tmdb_token", label: "API Read Access Token" }],
		getKeyUrl: "https://www.themoviedb.org/settings/api",
		site: "https://www.themoviedb.org",
		credit: TMDB_NOTICE,
	},
	{
		id: "igdb",
		name: "IGDB",
		covers: ["game"],
		keys: [
			{ account: "igdb_client_id", label: "Twitch Client ID" },
			{ account: "igdb_client_secret", label: "Twitch Client Secret" },
		],
		getKeyUrl: "https://dev.twitch.tv/console/apps",
		site: "https://www.igdb.com",
	},
	{
		id: "hardcover",
		name: "Hardcover",
		covers: ["book", "comic", "web_novel", "light_novel"],
		keys: [{ account: "hardcover_token", label: "API token (read:catalog)" }],
		getKeyUrl: "https://hardcover.app/account/api/keys/new?scope=read:catalog",
		site: "https://hardcover.app",
	},
	{
		id: "lastfm",
		name: "Last.fm",
		covers: ["album"],
		keys: [{ account: "lastfm_api_key", label: "API key" }],
		getKeyUrl: "https://www.last.fm/api/account/create",
		note: "Only used for browsing music by tag.",
		site: "https://www.last.fm",
		credit: "Powered by AudioScrobbler and Last.fm.",
	},
	{ id: "kitsu", name: "Kitsu", covers: ["anime", "manga", "manhwa", "manhua", "light_novel"], keys: [], site: "https://kitsu.app" },
	{
		id: "tvmaze",
		name: "TVmaze",
		covers: ["show"],
		keys: [],
		note: "Shows without a TMDB key. Data CC BY-SA, from tvmaze.com.",
		site: "https://www.tvmaze.com",
		credit: "Show data CC BY-SA 4.0.",
	},
	{
		id: "musicbrainz",
		name: "MusicBrainz + Cover Art Archive",
		covers: ["album"],
		keys: [],
		site: "https://musicbrainz.org",
		credit: "Album data CC0; covers from coverartarchive.org.",
	},
	{ id: "openlibrary", name: "Open Library", covers: ["book", "comic"], keys: [], site: "https://openlibrary.org" },
	{ id: "mangaupdates", name: "MangaUpdates", covers: ["web_novel", "manga", "manhwa", "manhua", "light_novel"], keys: [], site: "https://www.mangaupdates.com" },
];
