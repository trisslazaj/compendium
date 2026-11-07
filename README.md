<p align="center">
  <img src="assets/icon/icon-1024.png" width="168" alt="Compendium app icon">
</p>

<h1 align="center">Compendium</h1>

<p align="center">A media log for macOS.</p>

<br>

Manga, manhwa, light and web novels, anime, shows, movies, books, comics, games and albums, all in one library. Rate in half stars, ♥ the ones that stuck, and see everything sorted into tiers.

- Search and add with covers from Kitsu, MangaUpdates, TVmaze, Open Library and MusicBrainz, no keys needed. TMDB, IGDB, Hardcover and Last.fm turn on once you add your own keys.
- Track chapters, volumes, episodes and seasons.
- Home, tiers, stats, and a diary of what you've been reading, watching and playing.
- Import from Letterboxd, a Backloggd paste or a plain-text list. Anything it can't match for sure waits on the Review screen.
- Stored locally in SQLite, with daily backups and a plain-text export. API keys stay in the macOS Keychain.

## Running it

Needs an Apple Silicon Mac.

```sh
scripts/setup.sh     # installs the toolchain into .toolchain/, nothing system-wide
./hutch run dev      # dev build, with its own data folder
./hutch run build    # release build: build/stable-macos-arm64/Compendium.app
```

`./hutch test` runs the tests and `./hutch run typecheck` checks types.

To move to a new Mac: clone, run setup, build, then restore your latest backup from the Import screen.

Built with [Electrobun](https://electrobun.dev), React and SQLite.

## License

MIT
