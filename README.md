<p align="center">
  <img src="assets/icon/icon-1024.png" width="168" alt="Compendium app icon">
</p>

<h1 align="center">Compendium</h1>

<p align="center">A media log for macOS.</p>

<br>

Manga, manhwa, light and web novels, anime, shows, movies, books, comics, games and albums, all in one library. Rate in half stars, ♥ the ones that stuck, and see everything sorted into tiers.

- Search and add with covers from Kitsu, MangaUpdates, TVmaze, Open Library and MusicBrainz, no keys needed. Movies need your own free TMDB key and games your own free IGDB key; nothing else finds them. Hardcover and Last.fm add more once you add theirs.
- Make it yours: start from a plain preset or the original one, add your own media kinds (podcasts, board games…), and rename tiers and groups in Settings.
- Track chapters, volumes, episodes and seasons. Dates can be as rough as you remember them: a year, a month or a day.
- Home, tiers you rank by dragging, stats, and a diary of what you've been reading, watching and playing.
- Import from Letterboxd, a Backloggd paste or a plain-text list. Anything it can't match for sure waits on the Review screen.
- Stored locally in SQLite, with daily backups and a plain-text export. Export Everything puts your whole library and its covers in one ZIP you can restore on another Mac. API keys stay in the macOS Keychain.

## Running it

Needs an Apple Silicon Mac.

```sh
scripts/setup.sh     # installs the toolchain into .toolchain/, nothing system-wide
./hutch run dev      # dev build, with its own data folder
./hutch run build    # release build: build/stable-macos-arm64/Compendium.app
./hutch run package  # release build zipped into artifacts/ to share (unsigned; prints the one step whoever opens it needs)
```

`./hutch test` runs the tests and `./hutch run typecheck` checks types.

The dev and release builds keep separate libraries and Keychain entries. To move a library between them, use Export Everything in one and Restore from a File… in the other.

To move to a new Mac: on the old one, Settings → Data → Export Everything…. On the new one, clone, run setup and build, open the app and choose Restore from a File… on the welcome screen (or later, on the Import screen). API keys don't travel, so paste them into Settings again.

Built with [Electrobun](https://electrobun.dev), React and SQLite.

## License

MIT
