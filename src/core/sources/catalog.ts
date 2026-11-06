import type { Kind } from "../kinds";
import type { SecretAccount } from "../secrets";

// What the Settings page shows for each data source. The adapters themselves arrive in M2–M4.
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
}

export const SOURCES: SourceInfo[] = [
	{
		id: "tmdb",
		name: "TMDB",
		covers: ["movie", "show"],
		keys: [{ account: "tmdb_token", label: "API Read Access Token" }],
		getKeyUrl: "https://www.themoviedb.org/settings/api",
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
	},
	{
		id: "hardcover",
		name: "Hardcover",
		covers: ["book", "comic", "web_novel", "light_novel"],
		keys: [{ account: "hardcover_token", label: "API token (read:catalog)" }],
		getKeyUrl: "https://hardcover.app/account/api/keys/new?scope=read:catalog",
	},
	{
		id: "lastfm",
		name: "Last.fm",
		covers: ["album"],
		keys: [{ account: "lastfm_api_key", label: "API key" }],
		getKeyUrl: "https://www.last.fm/api/account/create",
		note: "Only used for browsing music by tag.",
	},
	{ id: "kitsu", name: "Kitsu", covers: ["anime", "manga", "manhwa", "manhua", "light_novel"], keys: [] },
	{ id: "tvmaze", name: "TVmaze", covers: ["show"], keys: [], note: "Shows without a TMDB key. Data CC BY-SA, from tvmaze.com." },
	{ id: "musicbrainz", name: "MusicBrainz + Cover Art Archive", covers: ["album"], keys: [] },
	{ id: "openlibrary", name: "Open Library", covers: ["book", "comic"], keys: [] },
	{ id: "mangaupdates", name: "MangaUpdates", covers: ["web_novel", "manga", "manhwa", "manhua", "light_novel"], keys: [] },
];
