// The only hosts the app may contact for source lookups (see docs/SPEC.md, "Security").
// Every request goes through src/core/net/http.ts, which checks each URL and each redirect hop here.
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
	// anime/manga source hosts: added in M2 (spec decision 2)
];

export function isAllowedHost(host: string, allowed: readonly string[] = ALLOWED_HOSTS): boolean {
	const h = host.toLowerCase();
	return allowed.some((a) => (a.startsWith("*.") ? h.endsWith(a.slice(1)) : h === a));
}
