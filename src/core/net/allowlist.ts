// The only hosts the app may contact for source lookups (see docs/SPEC.md, "Security").
// Source requests go through src/core/net/sourceFetch.ts and cover downloads through src/core/net/images.ts;
// both check the URL and every redirect hop here, together with the hosts each adapter declares.
// Pasted cover URLs are the one exception: fetchUserImage accepts any https host, on an explicit user action.

export const ALLOWED_HOSTS: readonly string[] = [
	"api.themoviedb.org",
	"image.tmdb.org",
	"id.twitch.tv",
	"api.igdb.com",
	"images.igdb.com",
	"api.hardcover.app",
	"assets.hardcover.app",
	"openlibrary.org",
	"covers.openlibrary.org",
	"api.mangaupdates.com",
	"cdn.mangaupdates.com",
	"musicbrainz.org",
	"coverartarchive.org",
	"archive.org",
	"*.archive.org",
	"ws.audioscrobbler.com",
	"lastfm.freetls.fastly.net",
	// anime/manga (spec decision 2: Kitsu) and the keyless show fallback (TVmaze)
	"kitsu.app",
	"kitsu.io",
	"media.kitsu.app",
	"media.kitsu.io",
	"api.tvmaze.com",
	"static.tvmaze.com",
];

export function isAllowedHost(host: string, allowed: readonly string[] = ALLOWED_HOSTS): boolean {
	const h = host.toLowerCase();
	return allowed.some((a) => (a.startsWith("*.") ? h.endsWith(a.slice(1)) : h === a));
}

/** True when the URL is https and its host is on the list. */
export function isAllowedUrl(url: URL, allowed: readonly string[] = ALLOWED_HOSTS): boolean {
	return url.protocol === "https:" && isAllowedHost(url.hostname, allowed);
}
