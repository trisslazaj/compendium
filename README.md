<p align="center">
  <img src="assets/icon/icon-1024.png" width="128" alt="Compendium app icon">
</p>

<h1 align="center">Compendium</h1>

<p align="center">A media log for the Mac. Everything you watch, read and play, in one library.</p>

![Library](docs/screenshots/library.jpg)

Compendium keeps movies, shows, anime, manga, books, games and albums in one place, on your own Mac. Log what you're on, rate what you finish, and keep the thoughts worth keeping. There's no account and no feed: it's a log, not a social network.

### Add anything from one bar

⌘K searches your library and every source at once. The same bar adds things to your backlog and logs progress in a line: `read tbate 250`.

![Command bar](docs/screenshots/bar.jpg)

### Pick up where you stopped

Now opens on the last thing you touched, with one button for the next chapter or episode. Books and shows can be bookmarked by name: pick the chapter from a list, or read a book's contents from an EPUB on your Mac.

![Now](docs/screenshots/now.jpg)

### Line up what's next

The Backlog is one big whiteboard. Pull a line from one cover to the next, split it three ways, join it back together, run a thread off to the side, and scribble around it. Everything else you've saved waits on a shelf underneath, with the reason you wanted it: `save drive because of the soundtrack`. A series sits there as one pile, so sixteen books take the room of one.

![Backlog](docs/screenshots/backlog.jpg)

### Rate in your own words

Half stars, and a line for what each step means to you. ♥ is separate, for the ones that stuck.

![Tiers](docs/screenshots/tiers.jpg)

### See what it adds up to

What you finished each year, the genres and creators you keep coming back to, and odd facts like your longest wait after something came out.

![Stats](docs/screenshots/stats.jpg)

### Keep the lines that stuck

A thought, a quote or a picture, attached to the works it's about. Open a thread to write back to an earlier note or choose **This led me to…** to connect the next work. The map draws the links you make.

![Commonplace](docs/screenshots/commonplace.jpg)

### Also in it

- **Pick:** say what you're after ("something short from my backlog") and get one work back, with the reason it was chosen.
- **Browse** what's popular or new in each medium, and send it to the backlog in a click.
- **Import** from Letterboxd, a Backloggd paste or a plain-text list. Anything it isn't sure about waits for you to review.
- **A short sidebar:** five views. Tiers, Browse, Pick and Import open from ⌘K or from a link where you'd want them. ⌘B puts it away.
- **A dice** in Library, Browse and Backlog, for when you can't choose.
- **Dates as rough as you remember them:** a year, a month or a day.
- **Your own kinds** (podcasts, board games…), tier labels and groups, all editable in Settings.
- **A diary** of every episode, chapter and finish, day by day.

## Get it

Apple Silicon Macs. Download the ZIP from [Releases](https://github.com/trisslazaj/compendium/releases), move Compendium to Applications, then run this once (the app isn't signed by Apple):

```sh
xattr -dr com.apple.quarantine /Applications/Compendium.app
```

Most sources need no key. Movies need a free [TMDB key](https://www.themoviedb.org/settings/api) and games a free [IGDB key](https://dev.twitch.tv/console/apps); paste them into Settings and they're kept in your Keychain.

Your library is a SQLite file on your Mac, backed up daily. Export Everything puts it, covers and all, in one ZIP you can restore on another Mac. No server, no sync, no tracking.

## Build it

```sh
scripts/setup.sh     # the toolchain goes in .toolchain/, nothing system-wide
./hutch run dev      # dev build, with its own library
./hutch run build    # build/stable-macos-arm64/Compendium.app
./hutch run test
```

**Architecture.** TypeScript throughout. [Electrobun](https://electrobun.dev) hosts a Bun main process (SQLite, source adapters, backups) and a React UI in the system WKWebView, connected by a typed RPC channel. All outbound requests go through a single HTTP layer with a host allowlist. See [docs/SPEC.md](docs/SPEC.md) for the full specification.

Data comes from TMDB, IGDB, Kitsu, MangaUpdates, Open Library, Hardcover, TVmaze, MusicBrainz and Last.fm; see [ATTRIBUTION.md](ATTRIBUTION.md). MIT licensed.
