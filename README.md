<img src="assets/icon/icon-1024.png" width="96" alt="">

# Compendium

One library for every medium: manga, manhwa, light and web novels, anime, shows, movies, books, games and albums, with covers, half-star tiers and ♥ as its own axis. A native macOS app; your data stays on your Mac.

**Status:** v1 first state: library, tiers, home, browse, stats, ⌘K search and add with real covers from Kitsu, TVmaze, MangaUpdates, Open Library and MusicBrainz (TMDB, IGDB, Hardcover and Last.fm unlock with your keys), COMPENDIUM/Letterboxd/Backloggd import with review, COMPENDIUM.md export and daily JSON backups. The full plan is in [docs/SPEC.md](docs/SPEC.md).

## Setup

Requires macOS on Apple Silicon (macOS 26 recommended; the app needs SQLite 3.45 or newer, which macOS provides).

```sh
scripts/setup.sh        # installs the toolchain into .toolchain/; touches nothing outside this folder
./hutch run dev         # dev build: uses its own data folder, never your real library
```

| Command | What it does |
|---|---|
| `./hutch run dev` | Dev build, rebuilt when files change |
| `./hutch run dev:hmr` | Dev build with instant UI reload |
| `./hutch test` | Tests (same Bun and SQLite as the app) |
| `./hutch run typecheck` | TypeScript check |
| `./hutch run build` | Release app in `build/stable-macos-arm64/Compendium.app` |
| `./hutch run preview` | Dev only: the UI in a normal browser at http://localhost:5173, backed by an in-memory database |
| `./hutch run seed` | Dev only: fill the dev library from `fixtures/private/compendium.txt` (your note, never committed) or the synthetic sample. `--reset` replaces it |

`./hutch` runs the repo-local copy of [Hutch](https://docs.electrobun.dev/electrobun/guides/hutch/), the toolchain for [Electrobun](https://electrobun.dev). `scripts/setup.sh` also installs [gitleaks](https://github.com/gitleaks/gitleaks) and turns on a pre-commit hook that blocks any commit containing something that looks like an API key.

## Where things live

- Your library: `~/Library/Application Support/io.github.trisslazaj.compendium/stable/` (dev builds use `…/dev/`)
- API keys: the macOS Keychain, service `io.github.trisslazaj.compendium` (dev builds: `….dev`)
- Nothing personal is ever written inside this repo.

## License

MIT
