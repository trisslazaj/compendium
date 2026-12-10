<p align="center">
  <img src="assets/icon/icon-1024.png" width="128" alt="Compendium app icon">
</p>

<h1 align="center">Compendium</h1>

<p align="center">A media log for the Mac. Everything you watch, read and play, in one library.</p>

![Library](docs/screenshots/library.jpg)

**Add anything from one bar.** Movies, shows, anime, manga, books, games and albums.

![Command bar](docs/screenshots/bar.jpg)

**Rate in your own words.** Half stars, and a line for what each one means to you.

![Tiers](docs/screenshots/tiers.jpg)

**See what it adds up to.**

![Stats](docs/screenshots/stats.jpg)

**Keep the lines that stuck.**

![Commonplace](docs/screenshots/commonplace.jpg)

## Get it

Apple Silicon Macs. Download the ZIP from [Releases](https://github.com/trisslazaj/compendium/releases), move Compendium to Applications, then run this once (the app isn't signed by Apple):

```sh
xattr -dr com.apple.quarantine /Applications/Compendium.app
```

Most sources need no key. Movies need a free [TMDB key](https://www.themoviedb.org/settings/api) and games a free [IGDB key](https://dev.twitch.tv/console/apps); paste them into Settings.

Your library stays on your Mac, and Export Everything moves it to another one. No account, no server, no sync, no tracking.

## Build it

```sh
scripts/setup.sh     # the toolchain goes in .toolchain/, nothing system-wide
./hutch run dev
./hutch run build    # build/stable-macos-arm64/Compendium.app
```

All TypeScript: [Electrobun](https://electrobun.dev), React and SQLite. How it works is in [docs/SPEC.md](docs/SPEC.md); data sources are credited in [ATTRIBUTION.md](ATTRIBUTION.md).

MIT licensed.
