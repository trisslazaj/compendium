# Compendium — Spec

Revision 23 · Dec 30, 2026 · trisslazaj · v1 plus kinds as data, presets, fuzzy dates, Export Everything, the Commonplace's notes and their map, Pick, Where to Find and Tiers as an index of your nine definitions, a design pass over every screen, About with every source's credit, Now, and a Backlog you plan on one big whiteboard

Revision 2 folds in a research pass over the Nov 5 draft. Tauri plugin source was read, keyless APIs were called live, image encoding was tested in a real WebKit view on the target Mac, and the whole spec was reviewed for gaps. **Items marked [Open] are undecided.** See [Open decisions](#open-decisions). [Changes from the Nov 5 draft](#changes-from-the-nov-5-draft) lists what moved and why. Revision 3 records the decisions made after that review: the app identifier, one group for light and web novels, one entry per work, a lossless COMPENDIUM export, and the native-layer language constraint. Revision 4 replaces Tauri with Electrobun, so the whole app is TypeScript, after a hands-on test; see [Platform layer](#platform-layer). Revision 5 keeps the toolchain inside the repo folder, makes the repo private until v1, and adds moving to a new Mac (see [Moving to a new Mac](#moving-to-a-new-mac)). Revision 6 settles the visual direction (decision 7): clean and Mac-native, with a clickable reference in `docs/design/`, and the doorway app icon in `assets/icon/`. Revision 7 brings the spec in line with the code after four more commits. The app is now meant to work for anyone who clones it (see [Goals](#goals) and [Non-goals](#non-goals)): kinds are data and you can add your own, a new library picks a preset, and tier labels, medium groups, abbreviations and palette prefixes are edited in Settings. It also adds the work page's related sections, a Diary page, drag to rank inside a tier, dates that can be just a year or a month with a "Roughly when?" pass, Export Everything with restore from a ZIP or JSON, a packaging script, and [Dev and stable builds](#dev-and-stable-builds). Promises the code doesn't keep yet are marked **[Not built yet]** instead of being removed. The Home view and Stats as a year in covers, proposed in `docs/design/`, are built, so this revision describes them as adopted. Revision 8 adds the Commonplace: notes (a quote, a thought, a pasted picture, a link) attached to any number of works, with their data (migration 006), core calls, backups and two new sidebar views, Commonplace and Map, whose screens are **[Not built yet]**; the views move to ⌘1–⌘9 and Settings to ⌘,. Revision 9 adds [Pick](#pick) (one work to start, chosen from your own ratings, on ⌘0) and Where to Find (search links by kind, on the work page and on Pick, edited in Settings). Revision 10 redraws [Tiers](#tiers) as one wall that fits the window, where a cover's size is its rating; a tier opens to full size in place. Revision 11 folds the Map into the [Commonplace](#commonplace): notes can be related to each other (migration 007), the Commonplace gets a second view, the map, which draws your notes and only the lines you made between them, and the computed graph of works (with its sidebar view, `/map`, `graph.ts` and `getGraph`) is gone. The views are ⌘1 to ⌘9 down the sidebar again: Browse is ⌘5 and Pick ⌘6. Revision 12 makes relating something you do by hand everywhere in the Commonplace: on the wall a note lists the notes it's related to and any two can be tied with a thread from a card's corner, and the map becomes one cluster of cards as big as what they say, with threads you can cut where they hang. Revision 13 turns the Commonplace's wall of cards into a list, one reading column with dates in the margin, so it no longer looks like the map (the toolbar says List | Map), and lets the map's cards be collapsed to a line each. Revision 14 redraws [Tiers](#tiers) again, as an index: your nine definitions in order under a header you can change ("How I rate things", with an engraving shaped by how your ratings fall), each opening to its works by medium, in your order, by title or by when you last rated them. It replaces revision 10's wall of covers sized by rating. Revision 15 records a design pass over every screen: the toolbar names the page, there is one page frame and three headings, covers are sized by their role, text that explained the app is cut, and a change moves things instead of swapping the screen. [Stats](#stats) is no longer a written portrait: it's one page of short lists in columns, the years as bars, a few odd facts and two shelves. [Tiers](#tiers) sets its scale in two columns beside a wave that follows the tier you're on, with three columns about how you rate under it. [Pick](#pick) shows the next best candidates under the pick, the Library's All tab leads with In Progress, the [work page](#work-detail) puts your record under the title, and export, backups and restore move from Import to Settings.

Revision 17 gives the Library a continuous wall with a shared heading and moves Backlog into its own sidebar view. Existing keyboard shortcuts stay in place. In Backlog, all earlier saves begin in Saved. Add to queue puts a work in Up next. Home shows the first five in order. Pick defaults to the queue when available and offers Saved only or the entire backlog. Starting a work releases its position.

Migration 008 keeps the queue on entries and the reason for saving on an attached Commonplace note. The reason stays searchable after starting. Write back creates a dated reply. This led me to… links a note to another work's reason, preserving existing words. Older links stay undirected. The reader opens over the current view and Escape returns to it.

Revision 18 splits Up next into parallel paths by medium. Migration 009 adds an optional custom path to each queued entry. Names last while at least one title uses them. Returning a work to Saved or starting it releases its place. Home takes one work from each path per round, up to five. Pick draws from each path's first matching unseen work and keeps other matches visible. Its chart draws from a specific path on click. Browse fits whole rows to the window. Each Commonplace note has its own Edit, Reply and link actions.

Revision 23 redraws [Now](#now) around one still picture that fills the page: the horizon, whose hills are drawn from what you've finished, the cover of what you're on, or a picture of your own. Continue, Lately and Up Next are rows of covers instead of lines of text, and each heading opens the rest of its row. It adds one setting (`backdrop`) and one folder, and no migration.

Revision 22 shows a series as one pile in the [Backlog](#stacks). Every title keeps its own entry and still counts; only how it's drawn changes. Search or Add can open a title's whole series to pick from, TMDB, IGDB and Hardcover say what's in one, and a small link beside Saved opens the Library on your backlog. Migration 013 adds it.

Revision 21 makes the [Backlog](#backlog)'s board a web as well as a tree. A line down still means "then"; a dotted line off a cover's side means "goes with", and neither end waits. An area's name is a text box you can move, widen and resize. Migration 012 adds both. The [sidebar](#screens-and-interactions) can be put away.

Revision 20 turns the Backlog into a board. Up next is no longer a ranked list per medium: it's a whiteboard where titles are joined by lines that split and join as you like, beside words, drawings and named areas (see [Backlog](#backlog)). Migrations 010 and 011 add the board, carry each old path over as a small tree and drop the queue's columns. Now and Pick read what could start next from the lines.

Revision 19 brings the body of the spec in line with revisions 17 and 18, which until now had only the notes above. Home is [Now](#now), the sidebar is five views under Search or Add, and the [Library](#library), the [Backlog](#backlog), [the thread reader](#the-thread-reader), the bookmark for [chapters and episodes](#chapters-and-episodes), [Pick](#pick)'s pools and the `save`, `queue` and `pick … from …` commands are described where they belong. It changes no behaviour. It found one thing the redesign dropped, the preset choice on first launch, which version 1.0.0 put back under the welcome (see [Now](#now)).

## Overview

Compendium is a native desktop app on your Mac that folds your Apple Notes COMPENDIUM, Letterboxd and Backloggd into one library. It covers manga, manhwa, manhua, light novels, web novels, anime, shows, movies, books, comics, games and albums. Every title is searchable with covers and metadata, whether or not it's in your library, and ratings use the ★/♥ scheme you already have.

It started as one person's app, and much of this spec still talks to that person ("your note", "your tiers"). Since revision 7 it is also meant to work for anyone who clones the repo: the author's own labels and abbreviations are one preset, offered next to a plain one when a new library starts (see [Presets](#presets)).

**The name.** Compendium, after the Apple Notes list it grows out of. The repo, binary and app are all `compendium`. In this spec, COMPENDIUM in capitals still means the old text format used for import and export.

## Goals

- One library for every medium, with covers: the COMPENDIUM and two websites become one app.
- Your ratings stay yours: half-star tiers with your labels, ♥ as its own axis, ranked within a medium, not across media.
- Adding anything takes a few keystrokes: Cmd+K, type, Enter.
- Progress is tracked in each medium's own unit: chapter, episode, volume, season.
- You can browse titles you haven't touched and send them to the backlog.
- Stats the text note can't give you.
- Dates can be as rough as you remember them: a year, a month or a day.
- Data lives on your machine. The repo can go public with zero secrets in it.
- Anyone who clones the repo can make it theirs without touching code: pick a preset on first run, add their own media kinds, and edit tier labels, medium groups, abbreviations and palette prefixes in Settings.
- Your whole library, covers included, moves to another Mac (or between the dev and release builds) as one file.

## Non-goals

- No accounts, social features, sync server or website.
- No automatic new-chapter detection, since that means scraping.
- No scraping of any site, including your own profiles.
- No mobile app and no AI features.
- Not a service. Each copy is one person's library on one Mac, built from the repo. Nobody hands out API keys: each person gets their own free keys (movies need TMDB and games need IGDB, because no keyless source covers them). Builds shared with `./hutch run package` are unsigned and not notarised, and the app never checks for updates.

## Stack and app shape

Compendium is a desktop app: a real .app in /Applications with a dock icon and its own window. Nothing runs in a browser tab, and there's no server to start. Every line of code is TypeScript.

It has three parts:

- **The window** shows the UI: React, drawn in macOS's built-in WebKit view.
- **The main process** runs the app's logic (`src/core`) on Bun: database, HTTP, files, Keychain and backups.
- **Electrobun** is the shell that ties them together. It creates the window, menus and dialogs, packages everything into a .app, and carries typed calls (RPC) between the window and the main process.

The UI talks only to `src/core`, through those typed calls. Electron is out because it bundles a whole Chromium into every app. Tauri is out because its native side is Rust. Python + Qt is out because packaging a Python app for macOS is painful.

| Layer | Choice | Notes |
|---|---|---|
| App shell | Electrobun 2.x, exact version pinned | Native Mac window with the system WebKit view, menus, dialogs, packaging. See [Platform layer](#platform-layer). |
| Runtime | Bun, bundled into the app and pinned with Electrobun | Runs `src/core` |
| UI | React 19 + TypeScript + Vite | Runs in the window. Vite builds it into the app's views. |
| Styling | Tailwind v4 | Design tokens live in one CSS file (`src/ui/theme.css`, `@theme` block). Tailwind v4 has no config file. |
| Server state | TanStack Query v5 | Wraps every RPC call: caching, loading states, retries |
| Routing | TanStack Router | Typed routes for Now, Library, Backlog, Tiers, Commonplace, Browse, Pick, Stats, Review, Import, Settings, Diary, Roughly when?, Work and the catalogue page |
| Lists | Hand-rolled (no package) | The Library's wall lays its covers out itself (`src/ui/lib/wall.ts`) and draws only the rows within a screen of the view, so thousands of entries stay light; the list draws every row |
| Database | SQLite via `bun:sqlite` | macOS's built-in SQLite (3.51 on macOS 26), with FTS5, JSON and math functions. Synchronous, one connection, real transactions. |
| Migrations | Numbered .sql files run by a TypeScript runner on startup | Files in `src/core/db/migrations/`. A `schema_version` table tracks what has run, and each file runs in one transaction. |
| HTTP | Bun's `fetch`, only through `src/core/net/http.ts` | The allowlist is checked on every request and every redirect hop |
| Files | Bun's file APIs | Covers, cache, exports, backups. Folders are picked with Electrobun's file dialog. |
| Secrets | macOS Keychain via `/usr/bin/security` | Secrets are passed on stdin, never as arguments |
| Thumbnails | macOS's `sips`, run from the main process | JPEG. WebKit can't encode WebP (tested on macOS 26.6). |
| Validation | zod | Every API response is parsed through a schema before it touches the DB |
| ZIP / CSV | fflate / small hand-written CSV parser | |
| Charts | Recharts | Restyled to the theme |
| Tests | `bun test` | Same Bun and same SQLite library as the app (see [Testing](#testing)) |
| Toolchain and packages | Hutch (Electrobun's toolchain manager) | Pins Electrobun, Bun and the SDK, and manages packages (`hutch.lock`) |

**Where data lives.** Electrobun keeps each build channel in its own folder under the app data dir. Release builds use `~/Library/Application Support/io.github.trisslazaj.compendium/stable/`:

- `compendium.db`
- `covers/full/` and `covers/thumb/`
- `cache/img/`: search and browse covers (LRU, 500 MB cap)
- `exports/`: `COMPENDIUM.md` and `entries.csv`
- `backups/`: JSON backups, until you choose a backup folder in Settings
- `snapshots/`: automatic DB copies taken before migrations
- `clips/`: the pictures in your notes (see [Commonplace](#commonplace)), named by the app
- `backdrop/`: the picture you chose for behind [Now](#now), if you did
- `compendium.db.bak-<timestamp>`: a copy of the database kept by each restore (never pruned)
- `tmp/`: scratch space, for example a restore unpacking a ZIP

The window reads these files through Electrobun's `appdata://` scheme (for example `appdata://covers/thumb/{id}.jpg`), which serves only this folder; `file://` URLs are blocked. Nothing is written inside the repo folder.

**Dev builds never touch your real library.** Dev builds run on the `dev` channel, which gets its own folder (`…/dev/`) with its own database, covers and exports (confirmed at M0: `…/io.github.trisslazaj.compendium/dev/`), and their own Keychain entries. See [Dev and stable builds](#dev-and-stable-builds).

**SQLite check.** The app checks at startup for SQLite 3.45 or newer with FTS5; the trigram tokenizer's accent folding needs 3.45. macOS 26 ships 3.51.

**Browser preview (dev only).** `./hutch run preview` runs the UI in a normal browser, so an agent driving a browser can check screens:

- Vite serves the UI.
- A Bun script runs the same `src/core` with a seeded in-memory database, and recorded fixtures instead of the network.
- The two talk over a dev-only local WebSocket that mimics the app's RPC.
- Its ports are `PREVIEW_UI_PORT` (Vite, 5173 unless set) and `PREVIEW_CORE_PORT` (the core, 5174), so several previews can run side by side, each against its own copy of a dev library (`PREVIEW_DATA_DIR`, a folder ending in `/dev`): `PREVIEW_UI_PORT=5273 PREVIEW_CORE_PORT=5274 PREVIEW_DATA_DIR=… ./hutch run preview`.

It is never shipped.

**Look (decision 7, decided).** Clean and Mac-native, like Music, Books and Photos: dark graphite (never pure black), one warm accent, and the covers carry all the colour. A work's `cover_color` tints the top of its detail page and its selection glow. Dark by default, light available. The tokens, components, motion and a clickable mock are in [docs/design/README.md](design/README.md); see also [Design brief](#design-brief).

**Target.** v1 builds for macOS on Apple Silicon only. Electrobun also builds for Windows and Linux, but those are not designed for now.

The only traffic that leaves your Mac is source lookups over HTTP, each through its rate limiter, plus one cover download when you paste a cover URL yourself.

## Design brief

This section is for anyone proposing UI or visual design. Everything outside it is behaviour, and the design must support that behaviour. How it looks is set by the reference in [docs/design/README.md](design/README.md), which also lists the changes the mock proposes to this spec (a Home view, Quick Look, Stats as a year in covers, and a few smaller ones). They are not adopted until this spec says so. Revision 7 adopts the Home view and Stats as a year in covers, because both are built; see [Now](#now) (Home's name since revision 17) and [Stats](#stats). Quick Look is built too, and described under [Quick Look](#quick-look). `DESIGN.md` and `PRODUCT.md` at the repo root, added with revision 17, give the current direction in a paragraph each; the mock predates them and still shows the older sidebar and Home.

**Character.** A personal library that reads as an index or as a wall of covers. It is quick from the keyboard without a key for every action: the ⌘K command bar records anything in one line ("read tbate 250"), a handful of keys move around (at most ten; see [Keyboard](#keyboard)), and everything else is a click away. It's for one person, so there is no onboarding funnel, no social chrome and no engagement patterns. Browse is a search tool, not a feed: it has no infinite scroll.

**Screens.**

- **Shell:** a left sidebar with Search or Add (the ⌘K command bar) over five views: Now, Library, Backlog, Commonplace and Stats. At the bottom: Unmatched titles (Review, there only while an import has left some), Settings, and a Hotkeys button (or `?`) that opens a small card over the current view with the app's keys and a command bar cheat sheet; it isn't a view. Tiers, Browse, Pick and Import have no sidebar item: they're reached from Stats, the command bar, the Backlog and Settings, and keep their ⌘-numbers (see [Screens and interactions](#screens-and-interactions)). The Cmd+K palette and a quiet status line for rate limiting and offline state work from every view.
- **Now:** one still picture behind the page, and over it the title you touched last (its cover, where you are, and the next thing to log), then rows of covers: Continue, Lately and Up Next, each heading a link to the rest. An empty library gets a welcome instead (see [Now](#now)).
- **Library:** one toolbar (a status popup with counts, a View popup for size and sort, a search field) over a quiet row with the All Media popup, the count and a dice. It opens as an index: a table sorted by title under letter headings. The other three views are a wall of covers: rows of uncaptioned covers edge to edge (posters 2:3, albums and square custom kinds 1:1), with the selected cover's title in one shared heading above the wall; the biggest size brings titles back under every cover.
- **Backlog:** one big whiteboard for the plan, with a small bar of tools at the bottom: covers joined by lines down (what comes next) and off to the side (what goes with it), words, drawings and named areas. Under it, Saved: a shelf of everything else kept for later, which you drag up from. A title can carry the reason you saved it.
- **Tiers:** your nine definitions in order under a header you can change, each opening to its works by medium, in your own order (drag to rank), then Unrated; see [Tiers](#tiers).
- **Commonplace:** an always-ready field to keep a note (words, a pasted picture, @ to attach works, "Relate to…" to point it at other notes), over a list of notes, newest first, your entries' notes and "what it changed" among them. A second view, the map, lays the same notes out by what you've related to what; see [Commonplace](#commonplace). A reader follows a note and what it led to, from anywhere; see [The thread reader](#the-thread-reader).
- **Diary and Roughly when?:** two pages with no sidebar item. The Diary is the whole history, day by day. Roughly when? gives undated finished entries a year or a month.
- **Cmd+K palette (the command bar):** empty, it is the field and two links, Browse and Import. Typing shows the actions that fit the first word, or, once none does, search results ("In your library", then each source); a search never changes anything. A command shows as chips (action, title, amount) with a line under the field saying exactly what ↩ will do.
- **Work detail:** a large cover and metadata. The entry panel holds status, progress stepper, rating with label, ♥, provisional, the "why" field, note, owned and dates. A "Start reread" action for completed entries. For something in the Backlog, the reason you saved it and the queue buttons sit under the panel. Below come the related strip and a history timeline. The page exists both for works in your library and for search hits that aren't.
- **Browse:** medium group, sort, filters, 30 results, and a "More" button.
- **Stats:** one page of short lists in columns, the years as bars, a few odd facts and two shelves of covers; see [Stats](#stats).
- **Import:** pick a source, then a review queue showing one item at a time: the raw line, its editable parsed fields, five candidate covers, and a progress bar. Ends with a commit summary.
- **Settings:** API keys, each with a Test button and an on/off state per source. Editors for tier labels, media kinds, medium groups, palette prefixes and import abbreviations, a "start again from a preset" row, the data and backup folders, Export Everything, and theme.
- **About:** the last group in Settings. The version, with SQLite, schema and database path folded under it, then "Data From": one row per source with what its terms ask us to say and a link to its site. The work page credits its own source.

**States to design.**

- First launch, with an empty library and zero API keys (some sources live, some locked): the welcome with Search or Add, Import, Restore from a File… and, under it, the preset choice (see [Now](#now)).
- Loading.
- An "offline" badge on search and browse.
- The rate-limit status line ("MusicBrainz is rate-limiting, 4 lookups queued"). It is never a modal.
- A source with no key.
- Errors.
- Card markers:
  - provisional rating: dashed cover border and `~★★★★`
  - a "why?" marker on 5★ entries with no "why"
  - ♥
  - a reread badge while rereading, and "×2" for things completed more than once
  - an in-library tick on search hits
  - a progress chip ("Ch. 249", "S4 E1", "Vol. 8.5")
- Focus: a visible focus ring on cards and fields (the command bar's own field excepted: the caret is its focus), and a visibly picked row in the palette. On cards the ring is the selection, and the arrow keys and the mouse move it together: pointing at a card selects it.

**Fixed constraints.**

- Card sizes and ratios as above, with titles at most 2 lines.
- Covers render only from local files.
- No modals for routine events.
- TMDB's approved logo sits beside its attribution sentence in About. Last.fm's terms ask for a "powered by AudioScrobbler and Last.fm" logo but no longer publish one, so About says it in text and links to Last.fm.

## Data model

The schema splits the catalog (`works`, titles that exist in the world) from your library (`entries`, your relationship to a title). That split makes browsing possible: a work can be cached and shown without being in your library.

Connection settings are set when the connection opens, never in a migration: foreign keys ON, WAL journal, 5 s busy timeout. The migration runner creates `schema_version` itself.

Migration `001_init.sql`, as it shipped. Later migrations change it: 004 removes the CHECK on `works.kind`, and 005 adds `entries.tier_rank` (both below).

```sql
-- One row per title, cached from a source or entered by hand.
CREATE TABLE works (
  id              TEXT PRIMARY KEY,            -- ULID
  kind            TEXT NOT NULL CHECK (kind IN ('movie','show','anime','manga','manhwa','manhua',
                    'light_novel','web_novel','book','comic','game','album')),
  title           TEXT NOT NULL,               -- display title, English when available
  alt_titles      TEXT NOT NULL DEFAULT '[]',  -- JSON array of strings: romaji, native, original
  year            INTEGER,
  creators        TEXT NOT NULL DEFAULT '[]',  -- JSON [{name, role}]; role: author|artist|director|studio|developer|publisher|musician|creator
  genres          TEXT NOT NULL DEFAULT '[]',  -- JSON array
  tags            TEXT NOT NULL DEFAULT '[]',  -- JSON array
  synopsis        TEXT,                        -- plain text; source HTML is stripped, never rendered
  country         TEXT,                        -- ISO country of origin when the source gives one
  total_units     INTEGER,                     -- episodes (shows: across all seasons) / chapters / volumes; NULL if unknown or ongoing
  unit            TEXT CHECK (unit IN ('episode','chapter','volume','page','track','none')),
  season_episodes TEXT,                        -- shows only: JSON array of episode counts per season, specials excluded
  release_status  TEXT CHECK (release_status IN ('releasing','finished','hiatus','cancelled','upcoming')),
  cover_url       TEXT,                        -- the source's full-size cover URL, kept so a restore can re-download it
  cover_file      TEXT,                        -- relative to covers/full/
  cover_color     TEXT,                        -- hex; from the source when present, else computed during thumbnailing
  overrides       TEXT NOT NULL DEFAULT '{}',  -- JSON: fields you edited by hand (incl. kind); a metadata refresh never overwrites them
  source          TEXT NOT NULL,               -- tmdb|igdb|hardcover|openlibrary|mangaupdates|musicbrainz|manual|<anime/manga source, TBD>
  source_id       TEXT,                        -- NULL for manual. Namespaced where a source has several ID spaces: TMDB 'movie:603' / 'tv:1399'
  source_url      TEXT,
  raw             TEXT,                        -- payload as fetched, so fields can be re-parsed later
  fetched_at      TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE (source, source_id)
);
CREATE INDEX works_kind ON works(kind);

-- Every known external ID for a work, so the same title from another source is recognised
-- (Open Library browse vs a Hardcover library work, a Last.fm release vs a MusicBrainz release-group).
CREATE TABLE work_ids (
  work_id   TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  source    TEXT NOT NULL,                     -- adapter ids plus e.g. isbn13, olid, mb_release
  source_id TEXT NOT NULL,
  PRIMARY KEY (source, source_id)
);
CREATE INDEX work_ids_work ON work_ids(work_id);

-- Your relationship to a work. Exactly one per work, so a rating has one source of truth.
CREATE TABLE entries (
  id                 TEXT PRIMARY KEY,
  work_id            TEXT NOT NULL UNIQUE REFERENCES works(id) ON DELETE CASCADE,
  status             TEXT NOT NULL CHECK (status IN ('backlog','in_progress','caught_up','on_hold',
                       'revisit','hiatus','dropped','completed')),
  progress_season    INTEGER,                 -- shows only
  progress_value     REAL,                    -- the last unit finished: 249, 8.5, 1
  progress_unit      TEXT CHECK (progress_unit IN ('episode','chapter','volume','page','track')),
                                              -- overrides works.unit (reading a manga by volume)
  progress_text      TEXT,                    -- when structure doesn't fit: 'progress on Stremio'
  rating             INTEGER CHECK (rating BETWEEN 2 AND 10), -- half-stars x2; NULL = unrated
  rating_provisional INTEGER NOT NULL DEFAULT 0,
  loved              INTEGER NOT NULL DEFAULT 0, -- the heart
  why                TEXT,                    -- 'what it changed', prompted at 5 stars
  note               TEXT,                    -- 'yes it's slop', 'RIP Miura'
  owned              INTEGER NOT NULL DEFAULT 0,
  times_completed    INTEGER NOT NULL DEFAULT 0, -- +1 on every move to completed; 2+ means reread or rewatched
  started_on         TEXT,                    -- YYYY-MM-DD, local calendar date
  finished_on        TEXT,                    -- YYYY-MM-DD, local calendar date
  origin             TEXT NOT NULL DEFAULT 'app'
                       CHECK (origin IN ('app','compendium','letterboxd','backloggd','restore')),
  status_changed_at  TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE INDEX entries_status  ON entries(status);
CREATE INDEX entries_updated ON entries(updated_at);

-- Named series and franchises: Red Rising, Cosmere, JJBA. From a source, or made by you. 013 adds to both tables.
CREATE TABLE series (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  source    TEXT,                             -- NULL for series you made
  source_id TEXT,
  UNIQUE (source, source_id)
);
CREATE TABLE series_members (
  series_id TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  work_id   TEXT NOT NULL REFERENCES works(id)  ON DELETE CASCADE,
  position  REAL,                             -- reading/watching order
  PRIMARY KEY (series_id, work_id)
);
CREATE INDEX series_members_work ON series_members(work_id);

-- Confirmed links: same story, different format (TBATE web novel <-> webcomic), or sequels.
CREATE TABLE work_links (
  from_work TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  to_work   TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  relation  TEXT NOT NULL CHECK (relation IN ('adaptation_of','sequel_of')),
  PRIMARY KEY (from_work, to_work, relation)
);

-- Links a source suggests, kept by source ID until you confirm (which fetches and stores the target work)
-- or dismiss (which keeps the row so the suggestion never comes back).
CREATE TABLE link_suggestions (
  work_id          TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  relation         TEXT NOT NULL CHECK (relation IN ('adaptation_of','sequel_of')),
  target_source    TEXT NOT NULL,
  target_source_id TEXT NOT NULL,
  target_title     TEXT,
  state            TEXT NOT NULL DEFAULT 'suggested' CHECK (state IN ('suggested','dismissed')),
  PRIMARY KEY (work_id, relation, target_source, target_source_id)
);

-- History. Rows are never edited; they are removed only together with their entry.
-- One row per changed field; values are JSON.
CREATE TABLE events (
  id         TEXT PRIMARY KEY,
  entry_id   TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN ('created','status','progress','rating','provisional',
               'loved','owned','why','note','dates','reread')),
  from_value TEXT,                            -- JSON, e.g. progress {"season":4,"value":1,"unit":"episode","text":null}
  to_value   TEXT,                            -- JSON
  origin     TEXT NOT NULL DEFAULT 'app' CHECK (origin IN ('app','import','restore')),
  at         TEXT NOT NULL
);
CREATE INDEX events_at    ON events(at);
CREATE INDEX events_entry ON events(entry_id, at);

-- Search, browse and details responses, so repeat lookups cost nothing.
CREATE TABLE api_cache (
  key        TEXT PRIMARY KEY,                -- sha256(source + endpoint + normalised params)
  body       TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Search/browse cover images on disk (LRU, capped at 500 MB). File sizes and access times live here,
-- because scanning folders for sizes is slow and APFS access times are unreliable.
CREATE TABLE img_cache (
  url          TEXT PRIMARY KEY,
  file         TEXT NOT NULL,                 -- relative to the image cache dir
  bytes        INTEGER NOT NULL,
  content_type TEXT,
  last_used_at TEXT NOT NULL
);
CREATE INDEX img_cache_lru ON img_cache(last_used_at);

-- Imports waiting to be reviewed and committed.
CREATE TABLE import_sessions (
  id           TEXT PRIMARY KEY,
  origin       TEXT NOT NULL CHECK (origin IN ('compendium','letterboxd','backloggd')),
  created_at   TEXT NOT NULL,
  committed_at TEXT
);
CREATE TABLE import_items (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES import_sessions(id) ON DELETE CASCADE,
  line_no    INTEGER NOT NULL,                -- items split from one line ('Ep. 183 / Ch. 61') share it
  raw_line   TEXT NOT NULL,
  parsed     TEXT NOT NULL,                   -- JSON of the parsed fields, including warnings[]
  candidates TEXT,                            -- JSON: top 5 matches with covers
  state      TEXT NOT NULL CHECK (state IN ('auto_matched','needs_review','resolved','skipped')),
  resolution TEXT,                            -- JSON {kind:'hit'|'manual'|'update'|'skip', hit?, manual?, targetEntryId?}
  entry_id   TEXT REFERENCES entries(id) ON DELETE SET NULL
);
CREATE INDEX import_items_session ON import_items(session_id, state);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);  -- value is JSON

-- Local full-text search over works. A standalone table with flattened text, kept in sync by triggers.
-- The trigram tokenizer gives substring and CJK matching; queries under 3 characters fall back to LIKE on title.
CREATE VIRTUAL TABLE works_fts USING fts5(
  work_id UNINDEXED, title, alt_titles, creators,
  tokenize = 'trigram remove_diacritics 1'
);
CREATE TRIGGER works_fts_ai AFTER INSERT ON works BEGIN
  INSERT INTO works_fts (work_id, title, alt_titles, creators) VALUES (
    new.id, new.title,
    (SELECT COALESCE(group_concat(value, ' '), '') FROM json_each(new.alt_titles)),
    (SELECT COALESCE(group_concat(value ->> '$.name', ' '), '') FROM json_each(new.creators)));
END;
CREATE TRIGGER works_fts_ad AFTER DELETE ON works BEGIN
  DELETE FROM works_fts WHERE work_id = old.id;
END;
CREATE TRIGGER works_fts_au AFTER UPDATE OF title, alt_titles, creators ON works BEGIN
  DELETE FROM works_fts WHERE work_id = old.id;
  INSERT INTO works_fts (work_id, title, alt_titles, creators) VALUES (
    new.id, new.title,
    (SELECT COALESCE(group_concat(value, ' '), '') FROM json_each(new.alt_titles)),
    (SELECT COALESCE(group_concat(value ->> '$.name', ' '), '') FROM json_each(new.creators)));
END;
```

Migration `002_defaults.sql` seeds these settings with `INSERT OR IGNORE`: `tiers`, `medium_groups`, `aliases`, `palette_prefixes` and `theme`. The values are the author's own, the same as the "The original" preset (see [Presets](#presets)).

**Settings keys.** Every value is JSON, validated with zod on read and on write (`src/core/settings.ts`):

| Key | Holds |
|---|---|
| `tiers` | Nine labels, one per rating from 2 to 10 |
| `medium_groups` | `[{id, name, kinds[]}]`, in order. A kind sits in one group at most |
| `aliases` | Import abbreviations, `{"JJK": "Jujutsu Kaisen"}` |
| `palette_prefixes` | `{"mg": "manga"}`, 1 to 3 letters each |
| `theme` | `"dark"` or `"light"` |
| `backup_dir` | The chosen backup folder, or null (then `backups/` in the data folder) |
| `custom_kinds` | Kinds you added (see [Kinds are data](#kinds-are-data)). Defaults to none |
| `preset` | The preset applied last, or null until you pick one |
| `global_bar` | The command bar from any app: `{enabled, shortcut: {modifiers, key}}`. Defaults to off, ⌃⌥K |
| `backdrop` | What's behind Now: `{show: "horizon" \| "cover" \| "picture", picture}`, where `picture` is a file name in `backdrop/` or null. Defaults to the horizon. One that can't be read is the horizon too |

`medium_groups` and `palette_prefixes` may only name kinds that exist, built-in or custom.

Migration `003_work_details.sql` (M1) adds what the detail page shows beyond the core fields:

```sql
ALTER TABLE works ADD COLUMN release_date TEXT;                 -- YYYY, YYYY-MM or YYYY-MM-DD
ALTER TABLE works ADD COLUMN details TEXT NOT NULL DEFAULT '{}'; -- JSON, kind-specific extras (below)
```

`details` is validated with zod. Every field is optional:

- `cast`: `[{name, character?}]` for movies, shows and anime (voice cast)
- `runtime_minutes`: movies
- `network`: shows
- `platforms`: games
- `tracks`: `[{n, title, seconds?}]` for albums
- `pages`: books
- `magazine`: manga serialisation

"Who made it" stays in `creators` with a role.

Migration `004_open_kinds.sql` rebuilds `works` without the CHECK on `kind`, so a kind can be any id the app knows (see [Kinds are data](#kinds-are-data)). SQLite can't drop a CHECK in place, so it is the table rebuild sqlite.org describes: create `works_new`, copy every row with its rowid, drop `works`, rename, and re-create the index and the full-text triggers exactly as 001 made them. Columns, defaults and the other CHECKs are unchanged.

- **Foreign keys off.** With them on, `DROP TABLE works` would cascade-delete every entry, event and link. A migration can be marked `foreignKeysOff` in the runner (`src/core/db/migrate.ts`), which switches foreign keys off outside a transaction, reads the setting back (and runs nothing if it didn't take), then runs the migration in one transaction.
- **Reference check.** The runner counts `PRAGMA foreign_key_check` rows before and after. If the migration would add any, it rolls back. Foreign keys are switched back on afterwards.

Migration `005_tier_rank.sql` adds your order inside a tier:

```sql
ALTER TABLE entries ADD COLUMN tier_rank REAL;  -- lowest first within one rating and one medium group; NULL = unranked
```

See "Order inside a tier" under [Rating system](#rating-system).

Migration `006_commonplace.sql` adds the Commonplace's notes (see [Commonplace](#commonplace)). The app calls each one a **note**; the code and the schema call it a **clip** (`clips`, `ClipView`, `createClip`), because `entries.note` already means the one-line remark on an entry, and that stays as it is.

```sql
CREATE TABLE clips (
  id         TEXT PRIMARY KEY,              -- ULID
  body       TEXT NOT NULL DEFAULT '',      -- plain text; a URL in it stays plain text
  image_file TEXT,                          -- a file name in clips/, made by the app; NULL when none
  image_w    INTEGER,                       -- the picture's size in pixels, read from its header
  image_h    INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (body <> '' OR image_file IS NOT NULL),
  CHECK (image_file IS NULL OR (ifnull(image_w, 0) > 0 AND ifnull(image_h, 0) > 0))
);
CREATE INDEX clips_created ON clips(created_at);

CREATE TABLE clip_works (
  clip_id     TEXT NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  work_id     TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  at_progress TEXT,                         -- JSON progress when attached, as events hold it; NULL without an entry or progress
  PRIMARY KEY (clip_id, work_id)
);
CREATE INDEX clip_works_work ON clip_works(work_id);

-- clips_fts: a standalone trigram table over body with three sync triggers, the same pattern as works_fts.
```

- **One kind of thing.** A note has no type anywhere, in the data or the screens: words, a picture, or both. A URL in the words stays plain text: no link previews, no network. It's attached to no work, one or several, in the order they were attached (`clip_works` rowid).
- **Stamps.** Attaching a work writes where its entry is at that moment into `at_progress`, in the shape events use for progress (`{"season":2,"value":4,"unit":"episode","text":null}`), with the unit it's counted in (the entry's own, else the work's, else the kind's), so "Ch. 249" still reads the same years later. NULL when the work has no entry or the entry has no progress. A stamp is never redone: editing a note leaves its links alone, and only a newly attached work is stamped, then.
- **Pictures.** PNG, JPEG, WebP or GIF, told apart by their first bytes (never a name or a declared type), at most 15 MB. The window sends the bytes as base64 (a `data:` URL is fine); the app names the file `<ULID>.<png|jpg|webp|gif>` in `clips/` and reads width and height from the header (a JPEG turned sideways by its EXIF orientation has its sides swapped), so a note can be laid out before its picture loads. The window loads it as `appdata://clips/<name>`, like covers.
- **Deleting.** Deleting a work drops its links; the note stays, unattached. Deleting a note deletes its picture; Undo (the last delete only) puts the row, its links, their stamps and the picture back exactly. Removing an entry from your library keeps the work, so the notes attached to it keep their links (and the command bar's Undo of that delete has nothing of theirs to restore).
- **Entry texts.** Every entry's note and "what it changed" also show in the list as read-only items, read live from `entries`, never copied into `clips`. Each has the entry's work as its one work, and is dated by the entry's latest `note` or `why` event (else its `updated_at`).
- **Search.** Clip bodies through `clips_fts`, falling back to LIKE under 3 characters, as for works; the entry texts with LIKE.

Migration `007_clip_relations.sql` lets notes point at each other (see [Commonplace](#commonplace), Related notes).

```sql
CREATE TABLE clip_relations (
  a          TEXT NOT NULL,                 -- a list item's id, as ClipView.id: a clip's id,
  b          TEXT NOT NULL,                 -- or 'entry_note:<entryId>' / 'entry_why:<entryId>'
  created_at TEXT NOT NULL,
  PRIMARY KEY (a, b),
  CHECK (a < b)
);
CREATE INDEX clip_relations_b ON clip_relations(b);
-- Two triggers: a deleted clip, or a deleted entry, takes its relations with it.
```

- **A pair, no direction.** A relation says two notes belong together; it isn't a link from one to the other. One row per pair, its ends stored in order (`a < b`), so a pair can't be kept twice, and each note lists the other (`ClipView.related`). It's optional: a note with none stands on its own.
- **Any two things in the list.** An entry's note and "what it changed" are in the list too and relate like any note, to yours and to each other. They aren't rows in `clips`, so the ends are list item ids in plain text, not foreign keys; the triggers and `src/core/clips.ts` keep them honest. Relating refuses a note that isn't there, and a note with itself.
- **Shown only while both ends are in the list.** An entry's text that's emptied hides the relations it has, and they're back if the text is. A deleted note's relations go with it, and Undo brings them back (except one to a note deleted since).
- **Not a change to either note.** Relating or unrelating moves neither note's `updated_at`.
- **Rows keep their order** (rowid): the order you related things in, which is the order a note lists them.

Migration `008_intent.sql` adds the reasons, `010_board.sql` the Backlog's board, `012_board_sides.sql` its side lines and text boxes, and `013_stacks.sql` its [stacks](#stacks) (see [Backlog](#backlog) and [The thread reader](#the-thread-reader)). 008 and 009 also kept a queue in two columns on `entries`; 011 drops them.

```sql
ALTER TABLE clip_works ADD COLUMN is_reason INTEGER NOT NULL DEFAULT 0 CHECK (is_reason IN (0,1));
CREATE UNIQUE INDEX one_reason_per_work ON clip_works(work_id) WHERE is_reason = 1;
ALTER TABLE clip_relations ADD COLUMN origin TEXT;    -- NULL = no direction; else a or b: the note the other came from

-- 010_board.sql
CREATE TABLE board_bits (                             -- words, a drawing, or a named area
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('text','pen','area')),
  x REAL NOT NULL, y REAL NOT NULL, w REAL, h REAL,
  text TEXT NOT NULL DEFAULT '', big INTEGER NOT NULL DEFAULT 0, points TEXT
);
CREATE TABLE board_nodes (                            -- a spot: a work, an idea, or nothing yet
  id TEXT PRIMARY KEY, entry_id TEXT UNIQUE REFERENCES entries(id) ON DELETE CASCADE,
  idea TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0,
  area_id TEXT REFERENCES board_bits(id) ON DELETE SET NULL, x REAL NOT NULL, y REAL NOT NULL
);
CREATE TABLE board_lines (                            -- a comes before b
  a TEXT NOT NULL REFERENCES board_nodes(id) ON DELETE CASCADE,
  b TEXT NOT NULL REFERENCES board_nodes(id) ON DELETE CASCADE,
  words TEXT NOT NULL DEFAULT '', PRIMARY KEY (a, b), CHECK (a <> b)
);

-- 012_board_sides.sql
ALTER TABLE board_lines ADD COLUMN side INTEGER NOT NULL DEFAULT 0 CHECK (side IN (0, 1)); -- 1: a and b go together, in any order
ALTER TABLE board_bits ADD COLUMN size REAL;          -- how big its words are; replaces `big`
ALTER TABLE board_bits ADD COLUMN name_x REAL;        -- an area's name, from the area's top left (and name_y, name_w)

-- 013_stacks.sql
ALTER TABLE series ADD COLUMN stacked INTEGER NOT NULL DEFAULT 1 CHECK (stacked IN (0, 1));         -- 0: taken apart
ALTER TABLE series_members ADD COLUMN by_hand INTEGER NOT NULL DEFAULT 0 CHECK (by_hand IN (0, 1)); -- yours wins over a source's
ALTER TABLE series_members ADD COLUMN set_name TEXT;  -- the part of a long series it's in: "The Farseer Trilogy"
ALTER TABLE works ADD COLUMN series_at TEXT;          -- when its source was asked which series it's in; NULL: not yet
ALTER TABLE board_nodes ADD COLUMN name TEXT NOT NULL DEFAULT '';
CREATE TABLE board_stacks (                           -- a stack's titles after the first, which is board_nodes.entry_id
  entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL REFERENCES board_nodes(id) ON DELETE CASCADE, position INTEGER NOT NULL
);
```

- **Order lives in the lines.** Nothing stores a rank or "next". A spot is ready when everything with a line into it is finished (side lines don't count), worked out by `Plan` in `src/shared/board.ts`, which the core and the window share. A work's own status says whether it's finished (Completed, Caught Up, On Hiatus and Dropped all let the plan move on), so finishing it anywhere moves the board along. Only an idea keeps its own `done`.
- **Changes, not copies.** The window sends what to put and what to drop (`BoardChange`), never the whole board, so a title added from ⌘K while the board is open isn't overwritten. The core refuses a line that would close a circle, and answers every change with the one that undoes it.
- **The old queue is carried over once,** between 010 and 011 (`carryQueue` in `src/core/board.ts`, called by `migrate.ts`): each path becomes a tree running down, works that shared a rank sit side by side, and a path you had named becomes an area. Restoring a backup from schema 9 or earlier does the same. It's plain SQL with only 010's columns, since the later ones don't exist yet when it runs.
- **A reason is a note with a role.** Nothing about the reason is stored on the entry: the note is a `clips` row like any other, and `is_reason` on its attachment says what it is. So it has a date, a place in the list and on the map, and relations. Editing the reason edits that note, and a second "This led me to…" to the same work adds a link without overwriting it.
- **Direction is opt-in.** `origin` is set only by a reply or "This led me to…" (`changeIntent`), to whichever end the thread came from. A pair related any other way keeps NULL and reads both ways as before, and a link that would reverse a direction is refused.
- **Backups carry all of it:** the reasons are columns on tables a backup already reads whole, and the four board tables are in both the JSON backup and Export Everything.

**Status meanings.** These map one-to-one to your COMPENDIUM sections.

| Status | Means | Example from your list |
|---|---|---|
| in_progress | Actively reading, watching or playing | Iron Gold, The Mentalist |
| caught_up | At the latest release, waiting for more | Sakamoto Days, Ch. 185 |
| on_hold | Paused by you | Game of Thrones, S4 E1 |
| revisit | You plan to restart it | Chainsaw Man Part 2, Ch. 1 |
| hiatus | The work itself is paused | Vagabond, Ch. 328 |
| dropped | Done with it, unfinished | Boruto |
| backlog | Watch, read or play later | Blood Meridian |
| completed | Finished | Morning Star |

**Rules.**

- **Transactions:**
  - Every write to `entries` and its `events` rows happen in one transaction.
  - A patch writes one event row per changed field.
  - Imports write events with `origin = 'import'`, and restores with `origin = 'restore'`.
- **Automatic dates** apply to in-app changes only, never to imports or restores:
  - Moving to `completed` sets `finished_on` to today's local date if it's empty.
  - Moving to `in_progress` sets `started_on` the same way.
- **Ratings:**
  - Ratings are allowed at any status.
  - A rating defaults to provisional while the entry is unfinished: backlog, in_progress, caught_up, on_hold, revisit or hiatus.
  - A rating on a dropped or completed entry is final by default.
  - `p` toggles provisional either way.
- **One entry per work.** Adding a work that's already in the library changes its entry's status instead of creating a duplicate.
- **Deleting:**
  - Deleting an entry deletes its history; the confirm dialog says so.
  - Deleting a work's entry leaves the work to garbage collection.
- **Garbage collection** runs on startup. It deletes a work only when no entry, series membership, confirmed link or note points at it, and `COALESCE(fetched_at, created_at)` is more than 30 days old. **[Not built yet]**: nothing deletes unused works today, so they stay in the database.
- **IDs and formats:**
  - IDs are ULIDs.
  - Timestamps are ISO 8601 UTC in exactly one format, `2026-11-06T12:00:00.000Z`, produced by one helper; never SQLite's `datetime('now')`.
  - Every JSON column is validated with zod on read.
- **Partial dates.** `started_on` and `finished_on` are local calendar dates in one of three shapes: `2019` (a year), `2019-03` (a month) or `2019-03-04` (a day). All the reading, checking, ordering and formatting goes through `src/shared/dates.ts`, used by both the main process and the window:
  - A date must exist (no 30 Feb) and must not be in the future. A year or month only counts as the future before it begins, so on 10 Nov 2026 `2026-11` is fine and `2026-12` isn't.
  - Plain string order is date order, with a year before its months and a month before its days (`2019` < `2019-01` < `2019-01-01`), so SQL's `ORDER BY finished_on` agrees with the code.
  - Shown as "2019", "Mar 2019" or "4 Mar 2019".
  - Date fields accept what people type: `2019`, `19`, `3/2019`, `Mar 2019`, `2019-03-04`, `4 Mar 2019`, `Mar 4, 2019`. An ambiguous `4/3/2019` asks for the month as a word.
  - Automatic dates are always a full day. Partial dates come from you, a "Roughly when?" pick, a backup or a COMPENDIUM file.

### Kinds are data

The 12 built-in kinds (movie, show, anime, manga, manhwa, manhua, light_novel, web_novel, book, comic, game, album) stay as they are. You can add your own, such as podcasts or board games. They live in the `custom_kinds` setting:

```ts
interface CustomKind {
  id: string;          // a-z, 0-9 and _, starting with a letter, at most 40 characters, never a built-in id. Stored in works.kind, so it never changes
  name: string;        // "Board Game"
  plural: string;      // "Board Games"
  unit: Unit;          // what a new work of this kind counts progress in
  verb: string;        // the diary verb: "Played", "Listened to"
  finishVerb?: string; // what finishing one is called in the diary; "Finished" when left out
  coverShape: 'portrait' | 'square';
}
```

- **One registry.** `src/shared/kinds.ts` is the one place that knows what a kind is called (singular, plural, a lowercase noun for sentences), its diary verbs, what a second pass is called (Reread, Rewatch, Replay, Relisten, else "Start Again"), its default unit, its cover shape and the role a hand-made work's first creator starts with. The built-ins are written the same way a custom kind is. The main process builds the registry from the built-ins plus `custom_kinds`, and the window gets the same list through `getLibraryMeta`. An id the registry doesn't know (a kind that was removed, a kind from an old backup) never throws: it gets plain info made from the id, so `board_game` reads as "Board Game".
- **Checked by the app, not the database.** Since migration 004 there is no CHECK on `works.kind`. Every write of a kind is checked against the registry first. Names and ids must be unique, including against the built-ins.
- **Removing.** A custom kind that works in your library still use can't be removed; move them to another kind first. Renaming, or changing its verb, unit or cover shape, is always fine, because works store only the id. A removed kind also leaves `medium_groups` and `palette_prefixes`.
- **Manual only.** No source searches a custom kind. Its works are added by hand, or a sourced work is moved there with the kind picker on the work page (saved as a hand edit).
- **The "Other" group.** A kind that no medium group lists (a new custom kind, until you place it) shows in a trailing "Other" group, made on the fly, in the Library, Tiers, Stats and the COMPENDIUM export. It appears only when something is in it, so nothing ever disappears. Because of that, no group of yours may be called "Other".
- **Travelling.** Custom kinds are settings, so JSON backups and Export Everything carry them. The COMPENDIUM export lists the custom kinds it uses on one `<!-- c-kinds:[…] -->` line, and each line of a custom kind carries its id in the hidden comment; importing that file into another library adds the kinds it doesn't have yet (see [Format additions](#compendium-parser)). A restored backup whose works use a kind its settings don't define gets that kind back as a plain custom kind you can rename.

## Rating system

A rating is stored as an integer from 2 to 10, counting half-stars, and ♥ is a separate boolean. ★ is how good the work is; ♥ is how much you loved it. Neither one affects the other.

The labels below are the author's own ("The original" preset). The "Plain" preset uses Masterpiece, Great, Very good, Good, Fine, Average, Bad, Very bad and Horrible instead.

| Stored | Shown | Label |
|---|---|---|
| 10 | ★★★★★ | changed something in me |
| 9 | ★★★★½ | great work, not just a great time |
| 8 | ★★★★ | excellent at what it's trying to be |
| 7 | ★★★½ | fun, not much to chew on |
| 6 | ★★★ | fine |
| 5 | ★★½ | passable |
| 4 | ★★ | only some redeemable moments, otherwise bad |
| 3 | ★½ | slop |
| 2 | ★ | disgrace to media |

The labels live in `settings` under the key `tiers` as JSON, so you can reword them without a migration. Settings → Tier Labels edits all nine in place (each 1 to 80 characters).

**Ranked within a medium.** The Tiers view never mixes media in one row. Each tier is split into medium groups. "The original" orders them like this ("Plain" puts Movies, Shows, Books, Games and Music first, then "Anime & Manga" and Light & Web Novels, with the same group ids):

| Group | Kinds |
|---|---|
| Manga & Anime | anime, manga, manhwa, manhua |
| Light & Web Novels | light_novel, web_novel |
| Books | book, comic |
| Shows | show |
| Movies | movie |
| Games | game |
| Music | album |

The mapping is stored in `settings` (`medium_groups`, shape `[{id, name, kinds[]}]`). The Library chips, Tiers rows, Stats groupings, Browse tabs, and COMPENDIUM export and import headers all read this setting, so regrouping is a settings change. Settings → Medium Groups edits it: rename, reorder, add or remove groups, and move a kind from one group to another. A kind sits in one group at most; kinds in none show under the trailing "Other" group (see [Kinds are data](#kinds-are-data)). A group's id is made from its name once and never changes, because Browse and its remembered filters use it.

### Presets

A preset is a named starting point for three settings: tier labels, medium groups and import abbreviations (`src/core/presets.ts`).

| Preset | Tier labels | Groups | Abbreviations |
|---|---|---|---|
| Plain | Masterpiece … Horrible | Movies and Shows first | none |
| The original | the author's, "changed something in me" … "disgrace to media" | Manga & Anime first | the author's (TBATE, JJBA …) |

- **New library.** Migration 002 seeds "The original", so that's what a library starts with. While the `preset` setting is null and there isn't a single entry, the welcome offers the choice (pointing at a preset previews its labels, and clicking applies it): see First launch under [Now](#now). A library with entries is never asked, so an existing library keeps its settings.
- **Start again.** Settings → Start Again from a Preset applies any preset later, after a confirm that shows what will change.
- **What applying changes.** It overwrites those three settings and records the `preset`. Nothing else changes: your library, custom kinds, palette prefixes, keys and theme stay. Your custom kinds keep their places: each joins the preset's group with the same id (or, failing that, the same name), or keeps its old group at the end if the preset has no match.

**How a work gets its kind.** Light and web novels share one group, so a wrong guess between those two only affects the kind filter, never where a work appears. The first rule that applies wins:

1. **Your override.** Kind is editable on the detail page (the kind picker at the top of the page, for works in your library), including moving a work to one of your custom kinds. The choice is saved in `works.overrides` and survives every metadata refresh.
2. **Import tokens.** `WN`, `(web novel)`, `LN`, `(light novel)`, `(manga)`, `(anime)` and similar on a COMPENDIUM line.
3. **Source signals.**
   - Hardcover `book_category_id`: 9 = web novel, 10 = light novel, 4 = comic, anything else = book.
   - TMDB movie vs tv.
   - Kitsu's manga `subtype` (manhwa, manhua, novel) and anime subtype.
4. **Heuristic for an ambiguous "novel"** (MangaUpdates type `Novel` can't tell the two apart): country of origin KR or CN → web_novel; JP with a light-novel imprint publisher → light_novel; otherwise web_novel. A kind from this rule shows as a guess on the palette row's badge, and you can change it on the detail page at any time.

**Provisional ratings.** A provisional rating, like TBATE at Vol. 8.5, shows as `~★★★★` with a dashed cover border. Stats leaves provisional ratings out of anything rating-based unless you count them (a line on the page, there only when you have any). When you mark the entry completed, Compendium asks once whether to keep or change the rating, then clears the flag.

**Tier checks.** These are the two tests from the conversation that started this project. They are light prompts, not blockers:

- Setting ★★★★★ opens a "What did it change?" field that saves to `entries.why`. Empty is allowed, but the card gets a small "why?" marker until you fill it.
- Setting ★★★★½ shows one line under the stars: "Would you hand this to someone who doesn't like the genre?" Nothing is stored; it's a nudge.

**Input.**

- **Mouse:** click the left or right half of a star. The left half of the first star gives ★ (2), because there is no half-star rating.
- **Keyboard,** once the stars have focus (a click, Tab, or the work page after a finish):
  - Right/left arrows move half a star. Right from unrated gives ★; left from ★ clears the rating.
  - `0` clears the rating, and Enter saves.
- **Elsewhere:** the ♥ button and the ⋯ menu's Rating Might Change (provisional) on the work page, or the command bar (`rate dune 4`, `love dune`). There are no letter keys for these.

**Order inside a tier.** Each tier row (one rating, one medium group) is in your own order. `entries.tier_rank` (migration 005) holds it: ranked entries come first, lowest rank first, then unranked ones alphabetically.

- **Moving:** drag a cover within its row. A cover can't leave its row, and Unrated stays in title order.
- **One write per move, usually.** Ranks are REAL, so a move writes the midpoint between the new neighbours. Moving into the unranked tail first ranks the unranked covers in front of the new spot, in the order they're shown. When neighbours are too close to split, the ranked part of the row is renumbered 1, 2, 3….
- **Not history.** A move writes no event and leaves `updated_at` alone, so it doesn't jump to the top of "Recently updated".
- **Changing the rating clears the rank**, so the entry joins its new tier unranked.
- **Travelling.** JSON backups and Export Everything carry `tier_rank` with the entry. The COMPENDIUM export lists RATINGS in your order and carries the exact rank in the hidden comment (`"rank"`), only on lines with a rating.

**Rereads.** Each work has exactly one entry, so its rating has one source of truth.

- **Start reread** (detail page, on a completed entry): sets the status to in_progress and clears progress. Rating, ♥ and note stay, and the rating stays final, not provisional.
- **Finishing again:** moving to completed adds 1 to `times_completed`, updates `finished_on`, and asks once whether to keep or change the rating. A changed rating replaces the old one; the old value stays in the history.
- **Cards:** a "Reread" badge while a reread is in progress, and "×2", "×3"… once something has been completed more than once.
- **History:** every pass is in the entry's events (status changes with dates), so nothing is lost.

**Parts.** Parts that a source lists as one work (Chainsaw Man Part 1 and Part 2) stay one work with one entry; progress just keeps counting. Parts that sources list separately (each JoJo part) are separate works.

## Sources

Each kind has one primary source and at most one fallback, and every source sits behind the same adapter interface. The rest of the app never knows which API a work came from.

```ts
export type Kind = 'movie' | 'show' | 'anime' | 'manga' | 'manhwa' | 'manhua'
  | 'light_novel' | 'web_novel' | 'book' | 'comic' | 'game' | 'album';
export type SourceId = 'tmdb' | 'igdb' | 'hardcover' | 'openlibrary' | 'mangaupdates'
  | 'musicbrainz' | 'lastfm' | 'kitsu' | 'tvmaze' | 'manual';
export type Unit = 'episode' | 'chapter' | 'volume' | 'page' | 'track' | 'none';
export type BrowseSort = 'trending' | 'popular' | 'top_rated' | 'new';

export interface CatalogHit {
  source: SourceId; sourceId: string; kind: Kind;
  kindFrom: 'source' | 'heuristic';           // drives the "guessed kind" badge
  title: string; altTitles: string[]; year?: number; country?: string;
  coverUrl?: string;                          // full size, for the library
  thumbUrl?: string;                          // small, for palette rows
  creators: { name: string; role: string }[];
}

export interface WorkDetails extends CatalogHit {
  synopsis?: string; genres: string[]; tags: string[];
  totalUnits?: number; unit: Unit; seasonEpisodes?: number[];
  releaseStatus?: 'releasing' | 'finished' | 'hiatus' | 'cancelled' | 'upcoming';
  coverColor?: string; sourceUrl: string;
  externalIds: { source: string; id: string }[];
  related: { relation: 'adaptation_of' | 'sequel_of'; source: SourceId; sourceId: string; title?: string }[];
  raw: unknown;
}

export interface BrowseQuery {
  kinds: Kind[]; sort: BrowseSort;
  genres?: string[]; tags?: string[]; formats?: string[];
  yearFrom?: number; yearTo?: number; cursor?: string;
}

export interface CallOpts { signal?: AbortSignal; priority?: 'interactive' | 'background' }

export interface SourceAdapter {
  id: SourceId;
  kinds: Kind[];
  needsKey: boolean;
  browseSorts: BrowseSort[];                  // unsupported sorts are disabled in the UI
  search(query: string, kinds: Kind[], opts?: CallOpts & { limit?: number }): Promise<CatalogHit[]>;
  details(sourceId: string, kind: Kind, opts?: CallOpts): Promise<WorkDetails>;
  browse?(q: BrowseQuery, opts?: CallOpts): Promise<{ hits: CatalogHit[]; cursor?: string }>;
  genres?(kind: Kind): Promise<string[]>;
  test?(): Promise<void>;                     // the Settings "Test" button
}
```

Since revision 7 the code splits the kind type in two: `Kind` is any kind id (a string, because custom kinds are data) and `BuiltinKind` is the union above. Source adapters only ever produce `BuiltinKind`. `SourceId` also includes `kitsu` and `tvmaze` (decision 2).

The search order per kind lives in `src/core/sources/registry.ts` (`SEARCH_ORDER`, `BROWSE_ORDER`):

| Kind | Primary | Fallback | Browse from |
|---|---|---|---|
| movie | TMDB | none | TMDB |
| show | TMDB | TVmaze (keyless) | TMDB, else TVmaze |
| anime | Kitsu | none | Kitsu |
| manga, manhwa, manhua, light_novel | Kitsu | MangaUpdates | Kitsu |
| web_novel | MangaUpdates | Hardcover (web-novel category), then manual | none of its own (the group browses Kitsu) |
| book, comic | Hardcover | Open Library | Open Library search |
| game | IGDB | none | IGDB |
| album | MusicBrainz + Cover Art Archive | none | Last.fm |
| custom kinds | none: added by hand | none | none |

**Kinds that need a key.** Movies (TMDB) and games (IGDB) have no keyless source, so without that key a search for them finds nothing at all. `src/core/keyNeeds.ts` works this out from the search order and the source catalog, without naming any kind, and the app says so in one quiet line: under API Keys in Settings, and in the palette, Browse and Find on Sources whenever the scope needs a key that's missing.

**Default unit per kind:**

| Kinds | Default unit |
|---|---|
| show | episode, with season |
| anime | episode |
| manga, manhwa, manhua, web_novel | chapter |
| light_novel, comic | volume |
| book | none; page is optional |
| movie, game, album | none |
| a custom kind | the unit you gave it |

**Progress chips:** `Ch. 249`, `Ep. 12`, `S4 E1`, `Vol. 8.5`, `p. 123`.

### Kitsu and TVmaze: anime, manga and keyless shows (decision 2)

AniList was the planned primary source and is dropped: its terms now ban list and tracker apps, media data included.

- **Kitsu** covers anime, manga, manhwa, manhua and light novels. Keyless JSON:API at `kitsu.app`, images on `media.kitsu.app` (older records still use the `kitsu.io` hosts). No documented rate limit, so 2 requests a second. Anime and manga ids are separate number spaces, stored as `anime:41084` or `manga:8`. The manga `subtype` decides the kind; oneshots and OEL count as manga.
- **MangaUpdates** is the fallback for manga, manhwa, manhua and light novels, and the primary for web novels (below).
- **TVmaze** finds shows until a TMDB key is added. Keyless, data CC BY-SA 4.0, at least 20 calls per 10 seconds per IP. The work page's link back is its credit.

### TMDB: movies and shows

- **Auth:** the v4 "API Read Access Token" from your TMDB account settings, sent as `Authorization: Bearer <token>` on v3 endpoints. Free for non-commercial use.
- **IDs:** movie and TV IDs are separate number spaces, so `source_id` is stored as `movie:603` or `tv:1399`. The same rule applies to cache keys and in-library checks.
- **Search:** `GET https://api.themoviedb.org/3/search/movie?query=&year=` and `GET /3/search/tv?query=&first_air_date_year=`.
- **Details:** `GET /3/movie/{id}?append_to_response=credits` and `GET /3/tv/{id}?append_to_response=credits`.
  - **Series:** a movie's `belongs_to_collection`, then `GET /3/collection/{id}`, by release date. Shows have none.
  - For shows, `seasons[].episode_count` (season 0, specials, excluded) goes into `works.season_episodes`. That's how the +1 button knows when S4 E10 rolls over to S5 E1.
- **Browse:**
  - Trending: `GET /3/trending/{movie|tv}/week`.
  - Popular: `GET /3/discover/{movie|tv}?sort_by=popularity.desc`.
  - Top rated: `sort_by=vote_average.desc&vote_count.gte=200`.
  - New: release date descending, up to today.
  - All with `with_genres` and year filters. Genre lists come from `GET /3/genre/{movie|tv}/list`.
- **Covers:**
  - `https://image.tmdb.org/t/p/w500{poster_path}` for full size.
  - `w342` for grid thumbnails (150 px cards at 2x).
  - `w92` for palette rows.
- **Anime overlap:** anime comes from Kitsu, so TMDB show search hides results with genre 16 (Animation) and `original_language = ja`.
- **Terms:**
  - TMDB data may not be cached longer than 6 months, so library works from TMDB get a rolling background refresh after 5 months, a few per launch.
  - Attribution uses the Terms §3 sentence: "This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB." It sits next to an approved TMDB logo, less prominent than the app's own branding.

### IGDB: games

- **Auth:** register an app at the Twitch developer console.
  - Exchange its ID and secret at `POST https://id.twitch.tv/oauth2/token?client_id=&client_secret=&grant_type=client_credentials`.
  - Tokens last about 60 days. Keep the token in the Keychain and its expiry in `settings`.
  - Refresh when less than a day is left, and retry once on a 401.
- **Requests:** `POST https://api.igdb.com/v4/games` with `Client-ID` and `Authorization: Bearer` headers. The body is Apicalypse:

```
search "elden ring";
fields name, first_release_date, cover.image_id, genres.name, themes.name,
  involved_companies.company.name, involved_companies.developer,
  platforms.abbreviation, summary, url, total_rating_count, game_type;
where game_type = (0, 8, 9, 10, 11);   // main game, remake, remaster, expanded game, port — confirm IDs against the game_types endpoint
limit 10;
```

- **Series:** a game's `collections`, taking the one with the most games, then every game in it by release date. IGDB lists everything that ever carried a name, so a game rated by fewer than 1 in 50 of the best-known one's raters, or not out yet, is only shown if you have it. Remasters, expanded games and ports (types 9, 10 and 11) share a row with the game they're of; a remake is a game of its own.
- **Browse:**
  - Popular: `where total_rating_count > 50; sort total_rating_count desc;`.
  - Top rated: `sort total_rating desc` with the same floor.
  - New: `where first_release_date > <90 days ago>; sort hypes desc;`.
  - Trending: IGDB's popularity primitives, if they hold up in M6; otherwise trending is disabled.
  - `& genres = (n)` filters by genre.
- **Covers:**
  - `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/{image_id}.jpg` (528×748) for full size.
  - `t_cover_small_2x` for palette rows.
  - When IGDB art is missing or blocked, try the Steam portrait linked by IGDB, then Twitch box art matching the same IGDB ID. Save the working URL and generate a local thumbnail.
  - Retry missing game covers once after a minute and on launch. Leave existing files and deliberate removals alone.
- **Rate limit:** 4 requests a second and at most 8 in flight.
- **Backloggd** is built on IGDB, so titles imported from it should match cleanly.

### Hardcover and Open Library: books, comics, web novels

**Hardcover**
- **Auth:**
  - A Personal Access Token with only the `read:catalog` scope, created at `https://hardcover.app/account/api/keys/new?scope=read:catalog`. Tokens expire on a date you pick.
  - Sent as `Authorization: Bearer <token>` to `POST https://api.hardcover.app/v1/graphql`. Strip a pasted "Bearer " prefix.
  - A 401 `invalid_token` means it expired or was revoked; Settings says so.
  - The Test button runs a 1-result search, not `me`, which needs another scope.
- **Policy:** Hardcover's docs say PATs are for tools you run yourself. That fits bring-your-own-keys for personal use. If Compendium is ever distributed for others to use, Hardcover auth should move to its OAuth device flow. Since revision 7 anyone may clone and build it, but each copy still runs on its owner's own token, which fits; see decision 14.
- **Rate limit:**
  - A burst of 10, refilled at 60 a minute, and 5,000 a day. Every top-level GraphQL field or alias costs one.
  - Search times out after 2 s.
  - A request with more top-level fields than the burst allows gets a non-retryable 403.
- **Search:** `search(query: $q, query_type: "Book", per_page: 10, page: 1) { results }`. `results` is Typesense JSON: `results.hits[].document`, with string IDs and flat top-5 `genres`/`moods`/`tags`, plus `results.found`. This shape comes from Hardcover's SDK; record a real fixture in the first session that has a key.
- **Details:** `books_by_pk(id:)` with:
  - `title`, `slug`, `release_year`, `pages`, `description`
  - `cached_image` (URL and dominant colour → `cover_color`)
  - `cached_tags` (JSON keyed by category: Genre, Mood, Tag, Content Warning)
  - `cached_contributors` (drop narrators and translators)
  - `cached_featured_series`
  - `book_category_id`, which sets the kind (see "How a work gets its kind")
- **Series:** `books { book_series { series { book_series } } }`, four books a request. A book can be in several (a trilogy, the long series around it, a publisher's list, a split French edition), so the one used is the longest that numbers its books 1, 2, 3… with none missing, is mostly by the same people, and is actually read. Each number is the book most people have, which leaves out translations and compilations. When smaller series cover all of a long one, one after another, they become its parts: The Realm of the Elderlings is 16 books in five.
- **Images:** served from `assets.hardcover.app`.

**Open Library (fallback, no key)**
- **User-Agent:** `Compendium/1.1.0 (https://github.com/trisslazaj/compendium; <contact email from Settings>)`. With a contact address the limit is 3 requests a second; without one it's 1.
- **Search:** `GET https://openlibrary.org/search.json?q=&fields=key,title,author_name,first_publish_year,cover_i,isbn&limit=10`.
- **Covers:** `https://covers.openlibrary.org/b/id/{cover_i}-L.jpg?default=false`, so a missing cover is a 404, not a blank image. The URL redirects through `archive.org` to `iaNNNN.us.archive.org`.
- **Browse:** `search.json` with a subject filter, `sort=trending|readinglog|rating|new` and a `first_publish_year` range. The subjects API can't sort and its comics results are noise, so it isn't used.

### MangaUpdates: web novels and manga fallback

- **Auth:** none. `POST https://api.mangaupdates.com/v1/series/search` with `{"search": "...", "perpage": 25}`.
- **Results** (confirmed against live responses):
  - `results[].record` has `series_id`, `title`, `url`, `image.url.original`/`thumb` with width and height, `type`, `year` (a string, may be empty) and `genres` as `[{genre}]`.
  - `hit_title` is the alias that matched.
  - Novel titles end in " (Novel)"; strip it.
- **Type values:** `type` has 18 values (Manga, Manhwa, Manhua, Novel, OEL, …). Novel doesn't separate light novels from web novels; see the kind heuristic.
- **Ranking:** multi-word search ranks poorly. Fetch 25, re-rank on the client by title-token match, and never auto-match a partial hit.
- **Coverage:** novels are listed only once they have a scanlation or an English licence. Original English web serials such as Shadow Slave are mostly missing, so those go to manual entry with the title prefilled.
- **Covers:** usually only about 160 px wide. Never upscale, and take the file extension from the content type.
- **Etiquette:**
  - Credit MangaUpdates.
  - Space requests and cache results.
  - Treat 412 like 429.

### MusicBrainz, Cover Art Archive and Last.fm: albums

- **What counts:** albums only. Primary type Album, excluding the secondary types Compilation, Live, Remix, DJ-mix, Demo and Mixtape/Street.
- **Search:**
  - Import: `GET https://musicbrainz.org/ws/2/release-group?query=releasegroup:"Yeezus" AND artist:"Kanye West" AND primarytype:album AND status:official&fmt=json&limit=10`.
  - Palette: `Yeezus AND primarytype:album`.
  - Results omit `secondary-types` when there are none.
  - The display artist is `artist-credit[].name` plus `joinphrase` ("Ye" vs "Kanye West").
- **Details:** `GET /ws/2/release-group/{mbid}?inc=artist-credits+genres+tags&fmt=json`. Albums have no progress: `unit = 'none'`.
- **Etiquette:** every request sends `User-Agent: Compendium/1.1.0 ( https://github.com/trisslazaj/compendium )`, and the app ceiling is 1 request a second. That limit is MusicBrainz's rule, not a suggestion.
- **Covers:**
  - `https://coverartarchive.org/release-group/{mbid}/front-500` for grids and full size, `front-250` for palette rows.
  - The URL redirects through `archive.org` to `*.archive.org`.
  - A 404 means no cover, so fall back to manual.
- **Browse (Last.fm, free API key):**
  - `GET https://ws.audioscrobbler.com/2.0/?method=tag.gettopalbums&tag=hip-hop&limit=50&page=1&api_key=&format=json`. Only the "popular" sort exists.
  - Each hit's `mbid` is usually a release ID.
  - Covers come from `https://coverartarchive.org/release/{mbid}/front-500`, never Last.fm's images, which its terms exclude.
  - Hits are resolved to a release-group lazily, on add or when the detail page opens: `/ws/2/release/{mbid}?inc=release-groups`, or by artist + title search when `mbid` is empty. The mapping is cached in `work_ids`.
- **Last.fm attribution:** a "powered by AudioScrobbler" badge linking to Last.fm, plus a link from each displayed album to `last.fm/music/{artist}/{album}`.
- **Not Spotify:** since February 2026, dev-mode apps need the owner on Premium, get one client ID and five users, and search returns at most 10 results. It adds nothing MusicBrainz doesn't.

### Manual

- **Fields:** title, kind, year, creators, unit, total units, episode counts per season for shows, and a cover.
- **Cover:** either a local image file or a pasted https URL, downloaded once by the main process (`fetchUserImage`, see Security).
- **Source:** these works get `source = 'manual'` and no `source_id`. Rematch can later give one a real source (see the core API).

## Covers, caching and rate limits

Anything in your library is stored on disk and works offline. Only search and browse go to the network, and both go through a cache and a per-source rate limiter.

**Covers.** All image work happens in the main process.

- **Adding a work:**
  - Download its full-size cover once to `covers/full/{work_id}.{ext}`, with `ext` taken from the content type.
  - Write a thumbnail to `covers/thumb/{work_id}.jpg` with macOS's `sips`: JPEG at quality 70, scaled to fit 300×450 (300×300 for albums). Sizes are read first (`sips -g pixelWidth -g pixelHeight`), so small covers are never upscaled.
  - Check that the output really is JPEG (its first bytes).
- **Cover colour:** when the source gives no `cover_color`, one is computed from a 16×16 BMP that `sips` makes from the cover. TypeScript reads its pixels and makes a bucketed, saturation-weighted pick.
- **No hotlinking:**
  - Library views read only local files, through `appdata://`.
  - Thumbnail URLs carry `?v={updated_at}` so a regenerated thumbnail shows up. Confirmed at M1: `appdata://` serves the file with the query string attached.
- **Search and browse covers:**
  - Downloaded by the main process through the HTTP layer into `cache/img/`, then shown through `appdata://`.
  - The cache is tracked in `img_cache`: LRU, 500 MB cap, evicted on startup and every hour.
  - Adding a work reuses a cached file only if it is the full-size URL; otherwise it downloads full size.

**Response cache (`api_cache`).**

| Call | TTL |
|---|---|
| Search | 24 hours |
| Browse and trending | 6 hours |
| Details | 30 days |

- **Expired rows:** still served when offline. Rows more than 7 days past expiry are pruned on startup.
- **Refresh** **[Not built yet]**: nothing refreshes a stored work's metadata today, neither in the background nor on demand. The TMDB 6-month rolling refresh (see TMDB) waits on this too.
  - Opening a library work whose `fetched_at` is older than 30 days refreshes it in the background.
  - A "Refresh metadata" button forces a refresh.
  - Only library works are refreshed, never the whole cache.
  - A refresh never overwrites fields in `works.overrides`.

**Rate limits.** One limiter per source, written as a small `RateLimiter` class:

- A token bucket (capacity and refill rate), plus an optional cap on requests in flight and an optional daily cap.
- A FIFO queue with priorities: interactive requests go before import and background work.
- `schedule()` takes an `AbortSignal`, so an aborted job leaves the queue without spending a token.

| Source | Ceiling | Basis |
|---|---|---|
| TMDB | 10 per second | Polite ceiling |
| IGDB | 4 per second, 8 in flight | Documented limit |
| Hardcover | burst 10, 1 per second, 5,000 per day | Documented limit |
| MusicBrainz | 1 per second | Documented rule |
| Cover Art Archive | 5 per second | No documented limit; polite |
| Open Library | 1 per second (3 with a contact User-Agent) | Documented |
| MangaUpdates, Last.fm | 1 per second | Polite ceiling |
| Kitsu, TVmaze | 2 per second | Kitsu documents no limit; TVmaze allows 20 per 10 s |

**Failures.**

- **Throttling signals:**
  - HTTP 429 (all sources)
  - 503 (MusicBrainz, Cover Art Archive)
  - 412 (MangaUpdates)
  - Last.fm error 29, which can arrive on HTTP 200
- **Retrying:** honour `Retry-After` (treat 0 as 1 s); otherwise back off 1 s, 2 s, then 4 s. Give up after 3 retries.
- **Queue backlog:** a quiet status line shows "MusicBrainz is rate-limiting, 4 lookups queued". No modal.
- **Typing in search:**
  - Input is debounced 250 ms.
  - Each new keystroke sends `cancel` for the previous search. The main process aborts its fetches (Bun's `fetch` throws a standard `AbortError`, verified) and drops its queued jobs from the limiters.
- **Offline:** Library, Tiers and Stats work fully. Search and Browse show cached results with an "offline" badge.

## Screens and interactions

The sidebar has Search or Add, which opens the Cmd+K palette, over five views: Now (⌘1), Library (⌘2), Backlog, Commonplace (⌘4) and Stats (⌘7). At its bottom are Unmatched titles (Review, ⌘8; there only while an import has left lines to decide, with their count), Settings (⌘,) and the Hotkeys button, which opens the Hotkeys overlay (see [Keyboard](#keyboard)) instead of a view.

**Putting it away.** The first button in the toolbar (⌘B, or View → Show or Hide Sidebar) slides the sidebar out and gives the page the whole window; it stays that way across launches (`src/ui/lib/sidebar.ts`, remembered on this Mac like the theme). While it's away, resting the pointer on the window's left edge or on that button brings it out over the page, and it slips back when you pick something or move off it.

Four views have no sidebar item but keep their keys and their place in the View menu:

- **Tiers** (⌘3): "Tiers ↗" in Stats' toolbar, and each bar of Stats' Ratings.
- **Browse** (⌘5): a link in the empty command bar, and the button on an empty Backlog.
- **Pick** (⌘6): the Backlog's dice, or `pick from saved` in the command bar.
- **Import** (⌘9): a link in the empty command bar, the welcome, and "Import a library ↗" in Settings.

While Tiers or Roughly when? is open the sidebar keeps Stats highlighted, Settings for Import, and Now for the Diary; Browse and Pick highlight nothing. There are also two pages reached from inside others (the Diary, from Now, and Roughly when?, from Stats and Import), a work detail page, and a catalogue page for search and browse hits. The command bar records anything from the keyboard; a few keys move around; everything else is a click.

### Now

`/` (⌘1). It was Home until revision 17, and the code still says so: `src/ui/routes/Home.tsx`, `getHome`, `src/core/home.ts`. The toolbar says Now and today's date.

- **The background** (`src/ui/components/Backdrop.tsx`) fills the page and stays put while it scrolls. It's only ever a background: nothing in it is labelled, pointed at or clicked, and screen readers skip it. "Background" in the toolbar chooses it (`src/core/backdrop.ts`):
  - **Horizon,** unless you say otherwise: a sun over five lines of hills (`src/ui/lib/horizon.ts`). The hills are everything you've finished, one rise each, higher the better you rated it; the far line has the first things you finished and the near one the latest. Something unrated is a middling rise, and something with no finish date counts as old. Past 34 on a line, neighbours share a rise. An empty library gets plain, gentle hills. The same library always draws the same picture.
  - **Cover Art:** the cover of whatever is in the banner. With nothing in progress, the horizon.
  - **Your Own Picture…:** any picture on your Mac. The app keeps a JPEG copy of its own, at most 2,880 px on the longest side, so the original can move or go. It stays when you switch to something else, "Choose Another…" replaces it, and it travels with backups.
  - Over a picture, the page fades toward the window colour behind the words, so they stay readable whatever the picture is.
- **Banner:** the most recently updated work in progress: the cover, kind and year, title, creator and where you are. For a book or a show, the name of the chapter or episode you finished last follows the number when it's known. The title takes the biggest size that fits between the cover and the sun. One primary button does the next thing and says what it records: "Log Ch. 30", "Log S4 E2" (the same +1 as the round + on a card, season rollover and the "last one" follow-up included), or "Mark Finished" (In Progress → Completed, with the usual rating follow-up) when the work doesn't count units, its progress is a note, or it's at the known end. Beside it, on a book or a show, is the bookmark (see [Chapters and episodes](#chapters-and-episodes)). The cover or the title opens the work page. The banner isn't part of the arrow-key selection. With nothing in progress it gives way to "What's next?", with links to the Backlog and to Search or Add.
- **Three rows of covers** under it, each with its title and one line. The covers are sized so that all of it fits an ordinary window. Each row's heading is the way to the rest.
  - **Continue** → the Library on its In Progress tab, every medium. The rest of what's in progress, most recently updated first, seven at most; when there are more, the number of works in progress stands beside the heading. The line is where you are, or the kind. Pointing at a cover shows one button on it: the bookmark on a book or a show, + (the next chapter, episode or volume) on anything else that counts, and ✓ (Mark finished) on what doesn't. Hidden when the banner is all there is.
  - **Lately** → the [Diary](#diary). The last three works you did something with in the past 30 days, once each. Not what's in progress, which is right above, or in the Backlog: a title you only saved isn't something you did. The line is your rating or, without one, what you did; the tooltip has the whole day in the diary's words. With none, it says "Nothing lately."; with no diary at all, Lately is hidden.
  - **Up Next** → the [Backlog](#backlog). Three works from its board (`upNext` in `src/core/home.ts`): first what something you finished has just opened, then what could start any time, then what comes right after something you're in the middle of, then whatever is the fewest steps away. One you could start has a Start button, with Undo; the others say what they come after. The tooltip is the reason you saved it. With nothing on the board there is no Up Next: a saved work isn't next until you plan it.
  - Lately and Up Next share a line. In a narrow window everything is four across and they stack.
- **A click opens** a work from any of these rows. The arrows and Space ([Quick Look](#quick-look)) work on them as on a wall.
- **First launch:** an empty library shows a welcome instead, over the same background: Search or Add (opens the palette), Import, and Restore from a File… (a JSON backup or an Export Everything ZIP, for a new Mac; no confirm, because there's nothing to replace and the core keeps a copy anyway). Under it sits the preset choice, "Pick a starting point": "Plain" or "The original", with the one the library is on marked ("The original" until you pick), previewed on hover and applied on click (`WelcomePresets` in `src/ui/components/Welcome.tsx`; see [Presets](#presets)). Revision 17 dropped it from the welcome and version 1.0.0 put it back (issue #45).

### Diary

- `/diary`: everything you've done in the app, day by day, newest first, in the same lines as Lately ("Read Ch. 42 · Loved · Rated ~★★★★½"; verbs follow the kind).
- **Paging:** whole days at a time (about 40 lines per page, never splitting a day), with "Show Earlier" for the next page.
- **Filter:** an All Media popup narrows it to one medium group, remembered while the app is open.
- **Imports aren't in it:** an import's hundreds of "added" rows aren't something you did that day. Date edits aren't either.

### Roughly when?

- `/roughly-when`: completed entries with no finish date (most of an imported list), newest release first, so you can give each a year or a month and Stats can place them. It's linked from Stats' undated line and from Import after a commit, whenever there are any.
- **Mouse:** click a year; the same year sits in the same spot on every row, so "same again" is a click straight below. The buttons cover the last ten years; a work that came out before that gets one more button, set apart on the left, for the year it came out (often the year you saw it). A month menu refines it, and Skip moves on.
- **Keys:** type a date ("2019", "19", "Mar 2019", "3/2019") and press ↩. Each row starts at the year picked last, so ↩ alone repeats it. ← → change the year, ↑ ↓ move between rows.
- **Rules:** never before the work's release year and never in the future. Each pick saves at once through the normal entry update, so it lands in the history as a `dates` event.

### Library

`/library` (⌘2). Code: `src/ui/routes/Library.tsx`, the wall's layout in `src/ui/lib/wall.ts`, the order in `listLibrary` (`src/core/library.ts`). (The heading was "Library (home)" while the Library was the first view.)

- **The toolbar** has a status popup, a View popup and a search field. There is no row of tabs any more.
  - **Status:** All works, then In Progress (with Caught Up and Hiatus), On Hold (with Revisit and Dropped), Backlog and Completed, each with its count. The counts follow the media popup and the search field.
  - **View:** Wall, Medium, Big (with titles) and Index, then the four sorts.
  - **Search** ("Title or reason"): filters the current status through `works_fts` (titles, alternative titles and creators; one or two letters match titles and alternative titles only), the same match as the command bar's "In your library". It also finds a work by the words of the reason you saved it for.
- **Under the toolbar,** one quiet row: the All Media popup (from `medium_groups`: All Media, each group, and each kind of a group with more than one), how many works are showing, and a dice that opens one of them at random.
- **It opens as the Index,** sorted by title: a table with thumbnail, title, kind, year, status, progress, rating, ♥ and updated, under a heading for each first letter (a leading "The", "A" or "An" is skipped, an accented letter goes with its plain one, and a title that starts with a digit or a sign goes under #). The row under the toolbar lists the letters in use; click one to jump to it. The Title, Year, Rating and Updated column headings choose the sort and flip it, as the View popup does. The letter headings are there only while the sort is Title.
- **The wall.** The other three views are covers in justified rows: every cover in a row is the same height and keeps its shape, and each full row is stretched or shrunk a little to run exactly from edge to edge, so posters make a plain grid and an album only nudges its own row's height. The last row keeps the row height above it and starts at the left. All works is one uninterrupted wall in the chosen order. A status that holds several (In Progress with Caught Up and Hiatus; On Hold with Revisit and Dropped) is split into a section per status under a small heading with its count, and the order runs inside each section. Switching status, sort, size or medium cross-fades the wall in place; covers slide only when the view you're on changes (an entry edited, bumped or removed).
  - **Wall** (rows about 144 px tall, 10 px apart) and **Medium** (about 186 px, 22 px apart): covers alone.
  - **Big** (about 255 px): the titles come back under every cover, two lines at most, with one fact under them and ♥, and the cover pills (progress chip, Reread or ×2, Why?).
  - **One heading says what's selected.** Above the wall, a serif heading and a wave (`src/ui/components/Wave.tsx`, a line per kind of thing showing). With nothing selected the heading is the order ("Recently updated", "By rating ↓") and the count. The selection follows the mouse and the arrows, and while a cover is selected the heading is its title, ♥ when loved, and one fact: the reason you saved it for something in the Backlog, the stars when sorted by rating, where you are in something you're following ("Ch. 249"), else kind and year. The selected cover also shows its pills when it's at least 120 px wide. Nothing floats over the wall, and nothing shows on other covers. (Until revision 17 the title was on a frosted plate under the selected cover.)
  - Changing the size keeps the selected cover (or, when it's off screen, the first cover on screen) in place, and the covers grow or shrink into their new places.
  - **Only the rows near the view are drawn** (a screen above and below, plus the selected cover, so it can morph into its page and back). At 2,000 works the wall keeps under 1,000 elements and scrolls at 60 fps.
- **Sort:** four, each with a natural direction; choosing the sort that's already on flips it, and the popup shows the direction with an arrow ("Sort by Rating ↓"). Works with nothing to sort by stay last in both directions.
  - **Title** (default): a leading "The", "A" or "An" (and leading punctuation) is skipped, and numbers compare as numbers ("Resident Evil 2" before "Resident Evil 10").
  - **Updated:** when you last changed the entry (an event: status, progress, rating, ♥, notes, dates). A metadata refresh changes the work, not the entry, and reordering in Tiers changes neither, so neither moves anything here. Ties (an import's batch) fall back to when it was added, then the title.
  - **Rating:** best first; ties follow your own order from the Tiers page (`tier_rank`), then ♥, then the title. Unrated last.
  - **Year:** the release year, newest first. Unknown years last.
  - Date Added was dropped: on a real library it was the import order (236 of 237 entries arrived in two imports), so it said nothing that Updated doesn't.
- **A click opens** a work's page, from the Index and the wall alike. Space on the selected one is [Quick Look](#quick-look). (Until revision 17 a click selected and a double-click opened.)
- **No status bar:** a card's full summary is in Quick Look and on the work page. Short confirmations and the rate-limit line float in a small pill at the bottom of the content, only while there's something to say.
- **Progress:**
  - +1 progress on hover for In progress and Caught up covers, or `+` on the selected one.
  - Half steps, for chapter and volume units only (Vol. 8.5): set them on the work page's progress, or with a command (`read berserk 300.5`).
  - +1 from no progress sets 1 and clears `progress_text`.
  - Shows roll over seasons using `season_episodes`. Past the last known season, the season increments and the episode resets to 1.
  - When progress reaches `total_units`, the notice offers "Mark Completed".

### Backlog

`/backlog`, in the sidebar under Library; it has no ⌘-number. Everything with the status Backlog is in one of two places: on **the board**, where you plan what to get to, or in **Saved**, the shelf under it. Data: migrations 008, 010 and 012 (see [Data model](#data-model)). Code: `src/ui/routes/Backlog.tsx`, `src/ui/components/board/` (`engine.ts` draws and handles the pointer, `layout.ts` places things, `Board.tsx` is the page around it), `src/shared/board.ts`, `src/core/board.ts`.

- **One board, as many threads as you like.** There are no separate plans to switch between.
- **A line down means "then".** It runs from one thing to what comes after it; anything can split into several and several can join into one, but never in a circle.
- **A dotted line off the side means "goes with".** Neither end waits for the other, so it can join a film to a game, or run off as a thread of its own.
- **Coming back:** it opens showing everything, then remembers where you were while the app is open.
- **A spot** holds a title, an idea in your own words ("something short and funny"), or nothing yet. A title has one spot.
- **What's next is bigger and brighter;** what's further down the line is smaller and dimmer. Something opens once everything before it is finished. There is no either/or setting.
- **By hand.** Every action is a plain click or drag, with no modifier keys, and a label by the pointer says what letting go will do ("After Drive", "Let go to cut it").
  - **The dots around a cover:** the one underneath for what's next, the ones at its sides for what goes with it. Click one for a new spot, or pull it onto another cover, or into space.
  - **A line:** drag it and the nearest end comes off, to drop on another cover or cut in empty space. Click it to put something in between, write on it, cut it, or switch it between an order and any order.
  - **A cover:** drag to move it, and it snaps level with its neighbours. Click for its menu: Open, Start, Mark finished, Add next, Add beside it, Select what follows, Why I saved it, Take off the plan. Its path back to the start lights up. Double-click opens the title.
  - **Empty space:** drag a box around several things for Join into one, Put in an area or Take off the plan; a "Join here" spot appears under them. Double-click makes a spot. Scroll to move around, pinch to zoom.
- **The bar of tools:** Title, Words, Draw (Erase appears beside it) and Area. An area is a named box: drag its edge or the dots on its corner to move it with what's in it, and it grows to keep it. Its name is a text box, like Words: drag it anywhere, pull its side to change the width and its corner to change the size, double-click to edit. It goes along when the area moves.
- **Saved** is where a work lands when it's added to the Backlog. Nothing is planned for you. Drag a cover up and it hooks onto what's nearest, goes beside a cover you drop it against, drops into a line or fills an empty spot; click it to put it on the board. Dragging a cover back down takes it off the plan. The All Media popup and the search (title or reason) narrow the shelf.
- **Finished titles stay,** small and faded, as a record of how you got there. "Hide finished" in the toolbar puts them out of sight, and "Show finished" brings them back.
- **Undo** (⌘Z, ⇧⌘Z or the toolbar) covers everything done on the board while it's open, Start and Mark finished included.
- **Tidy** lines the trees up and leaves each one where you put it.
- **At a glance:** zoomed out, titles fade and covers grow; pointing at one shows its title.
- **A faint grid** lies under everything and moves with it. Its squares stay large at any zoom, and nothing snaps to it.
- **The reason** is what made you save it, in your words. It is an ordinary [Commonplace](#commonplace) note attached to the work and marked as its reason, one per work. So it's in the Commonplace's list and map with everything else, it keeps its date and its replies after you start or finish the work, and the Library's search and Saved's find it. It shows wherever the work waits: under its cover on the board, in Now's Up Next, on Pick, in Quick Look and on its page (where it isn't repeated among the page's notes).
- **Dice:** the one in the toolbar lands on something on the board you could start. The one beside Saved opens [Pick](#pick) on that pool, or with a search opens one of the matches at random.
- **Keys,** all on what's selected: arrows move, Enter opens, Tab adds what's next, Delete takes it off, `0` shows everything, Esc lets go.
- **Elsewhere:** a Backlog work's page and its Quick Look have Add to plan or Take off your plan, Show on the board, Add reason and Follow thread. `save` and `queue` do it from the command bar (see [Command palette](#command-palette-cmdk-search-and-commands)); a title planned from there lands on its own, to the right of everything.
- **How it works** (bottom left) is a small card with six moving pictures. It opens by itself the first time.
- **See all ↗,** beside Saved's count, opens the [Library](#library) filtered to Backlog, what's on the board included. The Library is for looking through everything; this screen is for deciding what's next.

#### Stacks

A series is drawn as one **pile**: the next title to get to, up to two more peeking out behind it, and how many are left. It is only a way of drawing. Every title is its own entry and is counted as one everywhere. Code: `src/core/series.ts` and `src/ui/components/board/piles.ts` for Saved, `Plan` in `src/shared/board.ts` for the board.

- **On their own.** Two or more titles of one series waiting in Saved are a pile. Which series a work is in comes from its source, asked once per work in the background (`fillSeries`, on launch and after adding). Books, games and movies have that; anything else is stacked by hand. A failed lookup is tried again on the next launch.
- **Stack series,** a switch in Saved's header, turns the piles off. It only shows when there's something to stack.
- **In Saved,** clicking a pile opens it in place: its titles in order, with the ones you've finished or started alongside, faded. The header becomes the pile's, with its name (click to change it), Put it on the board, Split into its parts (a long series its source divides up), Take apart and Close. Drag one title out to take it out of the pile, or up to plan it alone. Drag the pile to plan all of it.
- **On the board** a stack is one spot, with one set of lines. Click it for its list: tick titles off, rename it, Split… it between any two titles, Take apart, Take off. A split leaves an empty spot between the halves for something else, and that spot offers to put the stack back together. Taken apart, the titles stand one after another. In a stack each title waits for the one before it, so Now and Pick only offer the next.
- **By hand.** Nothing for this is on screen until you're doing it. A cover's menu has "Stack all 5 Metal Gear Solid games" when others from its series stand with it (in the same area, or outside any); a box dragged round several things has "Stack them"; and dropping one cover onto the middle of another stacks the two, on the board, in Saved, or from Saved up to the board. What followed moves up, and the area they were in shrinks to fit.
- **Yours wins.** A stack you made beats what a source says, a name you gave stays, and a title you took out stays out.
- **Undo** covers all of it, with the rest of the board.

### Quick Look

Space on a selected cover (in the Library, Now, Tiers, Stats and Browse) opens a frosted panel over the page: the cover, kind and year, title, creator, a few facts (progress, updated, genres, finished), the synopsis. ← → move the selection and the panel follows, ↩ or a double-click opens the work page, Space, Esc or a click outside closes. It opens only when asked, so it doesn't break the no-modals rule. Code: `src/ui/components/QuickLook.tsx`, driven by `src/ui/lib/selection.ts`.

- **One row of edits**, for a work in your library: status (a popup of the eight statuses), the stars and ♥, the work page's own controls, saved through the same entry update (`useEntryActions`), so history is written the same way. Nothing else is editable here. The card behind updates while the panel stays open; in the Library the wall holds still until it closes (an edited card keeps its place even if it no longer belongs on the tab), then moves. Where a card does leave the page (Now's lists), the panel stays on its work.
  - **Finishing** something whose rating was provisional asks in the notice, "Finished Dune. Keep the rating?", with Change, which puts the focus on the panel's stars; no dialog opens.
  - **Five stars** with no "What did it change?" yet shows that question under the row with a link to the work page, where it's written.
  - **Clearing** a rating is the work page's way too: Clear next to the stars on hover, or 0 on focused stars.
  - A work that isn't in your library has no row.
- **Something in the Backlog** shows its plan in place of the facts and the synopsis: the reason you saved it, Add to queue (or Move to Saved), Add or Edit reason, and Follow thread ↗ (see [Backlog](#backlog)).
- **Keys:** no new ones. Tab moves through status, stars and ♥ and stays in the panel while it's open; a focused button keeps Space and ↩ for itself. Focus goes back where it was when the panel closes.
- **Motion,** like a Mac's Quick Look, from every cover grid: opening (240 ms), the cover zooms out of its card into the panel, drawn over everything, while the panel and a light veil fade in; closing (200 ms) plays it backwards and the cover lands on its card. The card's selection ring stays out of the zoom and eases back in once the cover has landed. A card that isn't on screen has nothing to zoom from or back to, so the panel just fades. ↩ from Quick Look morphs the panel's cover straight into the work page's. A reflow that would start while Quick Look is opening or closing waits for it. None of it under Reduce Motion. The panel's top stays put a little above the middle, so a longer synopsis, or an edit that adds a line, grows it downwards.

### Chapters and episodes

A bookmark for books and shows, so the place you save can be a named part and not only a number. Code: `src/ui/components/Bookmark.tsx`, `src/shared/contents.ts`, `getContents` in `src/core/sources/service.ts`.

- **Where:** a small bookmark button, "Chapters" on a book and "Episodes" on a show, on Now's frontispiece and Continue rows, and on the work page's entry row while the status is In Progress. On the work page the button shows the name of the part you're on once it's known.
- **The sheet** opens over the page under the work's title: a number field ("Last chapter read", or "Last episode watched" with a Season field) and Log, then the named parts of that season. Click one to set your place to it. Your place is the last part you finished, with a ✓ beside it; the sheet never points out the next one. If the entry counted something else (volumes, a note), a line says what logging will replace.
- **Where the names come from:**
  - **A show:** the episode list of the source it came from, for that season: TVmaze, or TMDB while its key is on. A TMDB show with a linked IMDb id can fall back to TVmaze through that id (never by title), so its episodes have names without the key.
  - **A book:** the chapter names you saved, else Open Library's table of contents when the book came from there.
  - **Only numbered lines count** (`numberedChapters`: "12. The Reaping", "Chapter 12: The Reaping"), so front matter and part headings can't shift a bookmark, and a number given two different names throws the whole list out.
  - No names is fine: the number field still works, under "No titles available here."
- **Your own contents, for a book:** "Read EPUB contents…" opens an EPUB on your Mac and reads only its package and navigation files, never the book's pages; nothing is uploaded or kept. "Paste numbered contents" takes one numbered title per line. Either way you see the list as text first and choose Save titles, and "Edit chapter names" changes it later. Only the numbers and names are stored, in the work's `details.chapters` (5,000 at most). An EPUB over 96 MB, or one with no numbered chapters, asks you to paste instead.

### Tiers

`/tiers` (⌘3). It has no sidebar item since revision 17: "Tiers ↗" in Stats' toolbar opens it, and so does each bar of Stats' Ratings, which opens it on that tier (`/tiers?rating=9` for ★★★★½: that tier is open and scrolled to, with the page's filters cleared). While it's open the sidebar keeps Stats highlighted.

- **How I rate things** shows all nine definitions in descending order, including empty tiers, then Unrated, in two columns read down the left and then the right (one column in a narrow window). Each line carries its stars and work count. The pencil on the header previews edits to its title and ending (set as one plain line), whether the wave shows and whether the count shows. Save keeps them with the library.
- **The wave** beside the title (`src/ui/components/Wave.tsx`, described under [Stats](#stats)) follows the tier under the pointer or the keyboard, else the open tier, else every rated work: a line per kind of thing in it, livelier the more there is, and still for an empty tier.
- **Under the scale, three columns** about how you rate (`src/ui/routes/tiers/Digest.tsx`, `tally.ts`). They follow the page's filters, a column with nothing to say isn't there, and everything named opens its work.
  - **By Medium:** each kind's average beside your average of everything, highest first, five rows at most. A thin bar runs from the middle of its track to the right when you rate the kind higher and to the left when lower. Kinds with fewer than three ratings are left out unless that leaves fewer than two.
  - **In Your Words:** three of the things you wrote, each beside its cover: the “why” of a five-star rating, else your note. A different three each day, works with different ratings first.
  - **Changed Your Mind:** the ratings you changed most recently (a rating event that replaced an earlier rating), one per work and only while it still has that rating, as what it had and what it has now. Five at most.
- Open a sentence to see its works under it, inside its own column, so only that column moves down. Every medium's covers are one block, in your order of media, with a hairline where one medium ends and the next begins. The covers are small (64 px wide at the least) and sized to the column, so a full row runs from one edge of it to the other. Edit the definition here or in Settings. In the five-star tier, selecting a work shows its saved “What did it change?” reflection under the block when present.
- In **My order**, drag covers within a medium to rank them. **Title** and **Recently rated** temporarily change the display order. The latter uses the last rating event, falling back to the entry’s creation date for works already rated when added.
- Filter by medium and ♥. Unrated collects completed works awaiting a rating. Provisional ratings use the dashed cover border.
- Select a cover for the usual arrow keys, Quick Look and work-page shortcuts. Click the heading again or press Esc to close a tier. The index remembers the open tier and filters during the session.

### Commonplace

`/commonplace` (⌘4). The data is migrations 006 and 007, and 008 for reasons and threads (see [Data model](#data-model)); the logic is `src/core/clips.ts`; the screen is `src/ui/routes/Commonplace.tsx` with its parts in `src/ui/components/clips/` (the map's in `clips/map/`). It has two views of the same notes, switched by **List | Map** in the toolbar: the list, for writing and reading back, and the map (`/commonplace?view=map`), for seeing how notes relate. The search and the work filter carry over from one to the other. (The list was a wall of cards until revision 13, and the code still says "wall" in places: `CLIP_KEYS.wall`, the composer's `wall` variant, "wall item" in `src/core/clips.ts`.)

- **What it's for:** a place to drop anything worth keeping, a quote, a thought, a pasted picture such as a manga panel, a link. It's one kind of thing, a note, with no types to choose, no title and no tags. Adding and reading back are the whole point, so both are one step.
- **The composer:** at the top, one borderless field that's always ready (it has the focus when the page opens): "Something worth keeping…". Type, paste text, paste a picture (⌘V) or drop a picture file anywhere on the page; ⌘↩ or Save keeps it, the field clears, and the note rises in at the top of the list. Under the field, a quiet line says "@ attaches a work · paste or drop a picture", with "Relate to…" and Save beside it.
- **Attaching works:** optional. Typing `@` opens a small list over your library (a bare `@` shows what you touched last; after it, a title search, the library's own); ↑ ↓ and ↩ (or Tab) pick, Esc dismisses. The pick becomes a chip under the words (tiny cover, title, and where your entry is now: the stamp it will get), and the `@query` text goes. Any number of works; × on a chip detaches it.
- **Related notes:** optional, like works. A relation has no direction: both notes show it. (A reply and "This led me to…" in [the thread reader](#the-thread-reader) are the one exception: the same relation, with the note it came from recorded.) Any number of notes, and an entry's note and "what it changed" can be related like any other. A note with no relations is simply on its own. There are three ways to relate two notes, and they all make the same thing:
  - **While writing:** "Relate to…" (in the composer's bar, and in a note being changed) opens a small list of your other notes with its own field, since a note has no title to type after a sign: with nothing typed it offers the newest, and typing searches them (the list's own search); ↑ ↓ and ↩ pick, Esc closes. Each row is the note's first words and, under them, what tells it apart ("Your take · Dune"). The pick becomes a chip beside the works' chips (the relation mark and the note's first words); × on a chip takes the relation away.
  - **By hand, in the list:** pointing at a note shows a relate button at its right. Click it and a thread comes out of the note and follows the pointer, with a word beside it ("Click the note it goes with"); the note under the pointer lights and the thread ties itself to its edge ("Relate to this note", or "Already related"); a click ties the two. Dragging from the button to the other note and letting go does the same in one move. Esc, or a click on anything that isn't a note, puts the thread away. From the keyboard: the button, then Tab to the other note and ↩. Both notes ring once when they're tied. (`useLinking.tsx`; the thread is drawn over the window, and the notes are found by the id their cell carries, so nothing re-renders while it moves.)
  - **By hand, on the map:** drag one note onto another, or click a note while "Relate to…" is open in the selected note's card (see The map).
  - **Taking one away** is at once, wherever it's done (× on a chip while editing, × on a row in the map's card, the scissors on a thread): the notice says "No longer related." with Undo.
- **The list:** every note, newest first, in one reading column, like a page of a commonplace book, loading more as you scroll (`NoteList.tsx`, `ClipRow.tsx`). It's deliberately not cards: the map is where notes are cards, and the two views shouldn't look alike.
  - **The column** is the words' measure (600 px, about 70 characters of the 17 px serif) with a margin to its left (92 px) and room for a note's buttons to its right; in a wide window the whole column sits in the middle. The composer sits over the words, not the margin, so what you write joins the column under it.
  - **Dates are in the margin.** Notes from around the same time share a section, and its date, as the app words dates ("Today", "3 days ago", "Last week", "Nov 12"), is written once beside its first note and stays in view while that section scrolls by. In a window too narrow for a margin (900 px or less), the date goes over its notes.
  - **A note** has no box: its picture at its own shape (up to 340 px wide, sized before it loads from the stored width and height; one taller than 1.6 times its width is cropped from the top), its words in the serif (a long one clamped to 14 lines with More), and one quiet line under them: each work's tiny cover, title and stamp (three, then "+2 more"). Links in the words open in your browser; there are no previews. Pointing at a note tints its row.
  - **The notes it's related to** are under that, each on a line: the relation mark and that note's first words, in the serif (three, then "and 2 more", which opens the note on the map). Pointing at a line rings the note it means, if it's on screen; a click goes to that note: the list scrolls it to the middle and it rings once, or, when it isn't in the list (further down than has loaded, or hidden by the search), it opens on the map.
  - **What a note offers** shows at its right while you point at it or it has the keyboard: Edit (your own notes only), show on the map (only when it's related to something), relate, and Delete (×, your own notes only). Their room is always kept, so nothing shifts. The line under the words ends in "Thread ↗" ("Follow thread ↗" once the note is related to something), which opens it in [the thread reader](#the-thread-reader).
- **Your entries' texts:** every entry's note and "what it changed" are in the list too, read live, so it isn't empty on the first day. They look like the rest; the line under the words says "Your take" or "What it changed" after the work, and "what it changed" is in italic, as on the work page. They're read-only here: clicking one opens its work.
- **Changing a note:** click it (or ↩ on it) and it becomes the composer in place: words, works, related notes, the picture (paste or drop a new one, × removes it). ⌘↩ or Save keeps it; Esc or Cancel puts it back. Delete is the × beside the note while you point at it, and Delete while editing. A note is changed at the size and in the place it's read, in a panel with an accent ring. There's no confirm: the notice says "Note deleted." with Undo (the last delete only).
- **Finding:** "Search notes" in the toolbar searches the words (`listClips`' query: notes through full-text search, entry texts with LIKE). `/commonplace?work=<id>` (the work page's "Open in Commonplace") keeps the list to one work: the scope bar says "Notes on" with the work's chip and an × for everything again, and the composer starts with that work attached. Empty states say what to do: "Nothing kept yet", "Nothing found", "No notes on Dune yet".
- **A picture, large:** click it. It opens over everything at its own size, up to the window; Esc, Space or a click closes it.
- **No keys of its own:** ⌘↩, Esc, ↑ ↓ and ↩ in the picker are how the fields work. Tab moves through the notes (newest first) and ↩ opens one. While a thread is out, ↩ on another note ties it and Esc puts it away.
- **Opening a link** goes through the core (`openClipLink`), which opens a URL only if it's really in that note's words (`src/shared/links.ts` reads links the same way on both sides), never any URL the window sends.
- **Elsewhere:** a work's own notes on its page, in reading order (see [Work detail](#work-detail)); a note there that's related to others says "2 related", which opens it on the map, and changing it there shows its chips. Now shows no notes, except the reason beside a work in Up Next.

**The map** (`/commonplace?view=map`; `src/ui/components/clips/map/`, one call `getClipMap`). The same notes, laid out by what you've related to what. **Every thread is one you tied**: nothing is computed from genres, people or titles, so the map is exactly as tight as you've made it. (It replaces the earlier Map view, a graph of works tied by what the app could work out: same people, same story, shared themes. That read as loose, and it sat apart from the notes it was meant to be about.)

- **A card is as big as what its note says.** Its width is one of four (168, 204, 240, 276), chosen from how much there is to read (a line break counts as most of a line; `noteShape` in `layout.ts`), and its height is whatever its words take: the window draws the card, measures it before painting, and lays the map out from the real sizes (heights are remembered while the app is open, so coming back lays out once). A few words (36 characters or fewer) are set larger; longer notes show up to 6, 9 or 11 lines. A picture keeps its own shape (between half and 1.15 times as tall as wide), with up to three lines under it. "What it changed" is in italic as elsewhere. A quiet foot has the first work's tiny cover and title ("+1" for more), or the date when it's on no work, and "Your take" or "What it changed" for an entry's text. The whole note is in its card when you select it.
- **One cluster.** Notes joined by relations make a thread. Each thread is laid out on its own: two notes side by side; more as a tree spread around the most related note, each branch given a slice of the circle as wide as it has ends (so a thread that's a tree has no crossing lines), then settled by a small simulation and separated as rectangles so nothing overlaps. Then everything is gathered round the middle: the threads first, the biggest at the centre, and the notes related to nothing after them in the list's order (so the newest are nearest the middle), each placed at the first free point of a spiral walked out from the centre, a little wider than tall like the window. A thread keeps a margin around its cards and along its lines, so a note beside it doesn't read as part of it and nothing ever sits on a line; a note on its own can still settle in the crook of a thread. There are no headings and no grid: with no relations yet, the map is the same cluster without threads. The layout is a pure function of the cards' sizes, the notes' order and the relations (`layout.ts`, `forces.ts`): no randomness, so the map looks the same every time. Sixty notes lay out in about 15 ms and 500 in about 0.1 s.
- **A thread** is one curve from the edge of one card to the edge of the other, with a small knot at each end. It hangs a little, like a string, more the further across it runs (a plumb one is straight). It keeps its weight on screen at any zoom. Point at a note and its threads turn the accent and the notes at their other ends get a thin accent ring; the same for the selected note.
- **Cutting a thread:** point at one (within 9 px) and it brightens and a small × appears halfway along it; it stays while the pointer is near the thread or the ×, so it can be reached. Click the × and the relation is gone, with Undo in the notice.
- **Collapsed cards.** A two-way switch bottom right, beside the zoom, shows each note in full or collapsed to one line: the work's tiny cover (or the note's picture, as a thumbnail) and the note's first words, cut at 224 px. Everything else is the same map (threads, relating by hand, cutting, the open note's card, search), laid out again from the smaller cards with every gap at 60%, so several times as many notes fit in a window; pointing at a collapsed note shows its words in a tooltip, and selecting it opens the whole note in its card as before. The cards slide to their new places and the map shows itself from where it opens. The choice is remembered on this Mac (`localStorage`, like the theme).
- **It opens on the whole map** when that leaves the cards at 45% or more of full size; a bigger one opens on its threads (all of them framed), or, before there are any, on its middle, the newest notes. Before the first relation there's one quiet line beside New Note: "Drag one note onto another to relate them." The camera and the selection are remembered while the app is open.
- **Relating by hand:** drag one note onto another. A dotted thread follows the pointer from the edge of the note you picked up; over another note it becomes solid and ties itself to that note's edge, and the note lights. Letting go relates them: the map is laid out again (cards slide to their places, 420 ms, the app's easing; none under Reduce Motion), the new thread fades in once they're there, both cards ring once, and the map frames the thread. Held near an edge, the map slides under the pointer, so a note can be carried to one that's off screen. Dropping on nothing does nothing; two already related say so. The other way: with "Relate to…" open in the selected note's card, click any note on the map ("Or click a note on the map." under the list; the notes show the copy cursor and ring as you point).
- **Click** a note to select it: its lines turn the accent, and a card opens top right in the menus' frosted material with the whole note (its picture, which opens large; its words, links working; its works), then **Related**: each related note as a row (first words, and what tells it apart), a click hopping to it, × taking the relation away; and "Relate to…", the same list the composer opens. Follow thread ↗ opens the note in [the thread reader](#the-thread-reader). Under that, Edit for a note of yours (the composer, in the card: words, works, related notes, picture, Delete), or "Open Dune" for an entry's text, which is changed on its work's page. A second click on the note, or ↩, does the same. The card closes with its ×, Esc, or a click on empty map, and the map pans so the selected note is never under it.
- **New Note** (top left) opens the composer in the card; saved, the note is on the map (in the thread of what it was related to, or on its own) and selected. A map kept to one work starts it attached to that work.
- **Moving around:** two-finger scroll pans, a pinch zooms (WebKit's gesture events and Chromium's ctrl+wheel both work), ⌘-scroll zooms with a mouse; dragging empty map pans. − / fit / + bottom right. Hovering a note turns its lines the accent.
- **Search and the work filter move nothing.** On the map, "Search notes" and `?work=<id>` keep the matching notes lit and dim the rest (matching by words, case and accents ignored), and the map flies to frame what's lit; clear the field and everything is lit again.
- **Keys:** no new ones. ← → ↑ ↓ hop to the nearest note that way (a related one counts as nearer, so the arrows tend to walk along a thread; with nothing selected, the first press picks the newest note of the biggest thread), ↩ opens, Esc closes the card. Tab moves through the cards; Space selects.
- **Drawing:** ordinary elements, not a canvas: the cards and an SVG of threads sit in one layer that the camera moves and scales, so text stays text. Threads are drawn under the cards. The thread you're dragging and the × that cuts one are drawn over the map in screen pixels, so they stay the same size at any zoom. Only the camera lives outside React state.
- **Empty:** "Nothing kept yet", as in the list.
- **Refreshing:** cached under the `clips` query key, so every note and entry change refreshes it.

### The thread reader

One note and what it led to, read top to bottom in a sheet over whatever view you're on; closing it leaves that view exactly as it was. Code: `src/ui/components/Thread.tsx` (`openThread`), `changeIntent` in `src/core/intent.ts`.

- **Opening it:** "Thread ↗" under any note in the Commonplace's list ("Follow thread ↗" once the note is related to something), "Follow thread ↗" in a note's card on the map, and beside a reason on a Backlog row, a work's page, Quick Look and Pick.
- **Direction.** A relation made in the Commonplace has no direction (see [Commonplace](#commonplace)). The reader makes two that do, and only these make a thread run one way: a reply, and "This led me to…". Relations without a direction stay as they are and show at the foot as "Related · …".
- **What it shows:** from the note you opened, back along what led to it (the first source at each step, stopping at a loop) and forward while there's only one way on, so a run of replies reads like a conversation. Each step is a cover (a knot, for a reply), the work's title, a stamp ("Saved" for a reason, else where you were, then the date), the picture and the words. Where a note has more than one way on, each is a line to choose ("Led to Dune →", "Reply · …"), and a note reached from more than one place offers "Also from …".
- **Reply** ("What do you think now?") writes a new dated note after the one you're on, on the same work. The earlier words stay as they were.
- **This led me to…** finds a title: your library first, then "Search sources for …" for something you don't have, which is added to the Backlog when you link it ("Save & link"). The link runs from the note to that work's reason. If the work has no reason yet, what you write here ("Why this one?", optional) becomes it, or "From Dune" when you write nothing; if it already has one, its words are kept and only the link is added.
- **Edit** on any step changes that note in place. An entry's "Your take" or "What it changed" is saved to the entry.
- **A link can't run both ways:** if one note already leads to another, linking back is refused ("These notes already lead the other way.").
- **Keys:** no new ones. ⌘↩ saves what you're writing; Esc cancels it, or closes the reader when nothing is being written. Done closes it too.

### Command palette (Cmd+K): search, and commands

The bar has two jobs, kept apart: **plain text searches**, and **everything that changes the library starts with an action word**. Code: `src/ui/components/Palette.tsx` and `src/ui/components/palette/`.

- **Empty:** the field, with the placeholder "Type an action, or search…", and two links under it, Browse ↗ and Import…, since neither has a sidebar item. No rows and no examples. ↓ opens the full list of actions, so they can be browsed without knowing any. The sidebar's Search or Add opens this same bar.
- **The first word:** as soon as something is typed, the list shows the actions it could start (one row per action: the word, a few words on what it does, a greyed example, such as "read · log where you're up to · read tbate 250"). The best match is picked and its rest shows in grey after the caret; Tab or ↩ takes it, and a whole action word followed by a space settles by itself. Text no action starts with is a search.
- **Search:** a quiet "Search" chip on the right of the field (with the kind, when a prefix narrows it). Your library answers instantly (local), the sources after 250 ms, in groups: "In your library", then one per source. ↩ opens the picked row: your work, or a hit's catalogue page, whose Add to Backlog / Start Now / Mark Completed buttons add it. Nothing in a search adds or changes anything; when nothing is found, a quiet line says to start with `add`.
- **Prefixes:** `m:` movie, `s:` show, `a:` anime, `mg:` manga, `mh:` manhwa, `mu:` manhua, `ln:` light novel, `wn:` web novel, `b:` book, `co:` comic, `g:` game, `al:` album (your Palette Prefixes setting). They narrow a search, or a command's title (`add b: blood meridian`). The longest matching prefix wins. With no prefix, a search fans out to every enabled primary source in parallel, 4 results per source, each through its limiter.
- **Rows:** thumbnail, title, year, kind badge (marked when guessed), main creator, and where it stands (status and progress, or a tick if it's already in your library).
- **A series:** a row whose title is in one ends in a small pile and a number. Click it, or press → with the caret at the end, and the series takes the bar's place: every title in order with a box to tick, the one you came from ticked already, the ones you have greyed out. A long series is listed by its parts, and a part's own box ticks all of it. Then Add 3, or Add all 16 ("Add the other 2" when you have some). The list itself stays at one row per title, and ↩ on a row still adds just that one. Code: `palette/SeriesPick.tsx`.
- **Adding:** fetches details first (cached 30 days). If details can't be fetched, the work is added from the search hit's fields and refreshed later. When the sources have nothing, the last row of `add`, `start` or `finish` opens Add Manually with the typed title.

**Commands.** The bar reads `action title amount`, typed with plain spaces, and shows it as up to three segments as you type. A settled segment becomes a chip: the action as a small accent pill (red for `delete`), then the title with its tiny cover (and its kind, when two titles in view are the same). The segment being typed is the field after them, and its placeholder says what belongs there: "title", then for the amount "250, +3 or s2e4" (logging), "stars, and when" (finish), "1 to 5" (rate), "when, if not today" (start). The chips are only ever turned back into text for the core (`planCommand`): once the title is a chip, the request also says where the title ends (`titleEnd`) and which work it is (`pick`), so the core reads exactly what the chips show.

| Typed | Records |
|---|---|
| `read tbate 250` | progress at Ch. 250: a bare number is a place in the work's unit; `ch 250`, `ep 3`, `vol 10`, `v10`, `s2e4` and half steps (chapters, volumes) work too |
| `watched severance +3`, `watched severance` | three more units; the next one, exactly as +1. With nothing to count, or already at the end, it finishes instead |
| `finish dune 4.5 mar 2019` | completed, ★★★★½, finished March 2019. Rating and date are optional, in either order; a date is a year, a month, a day, `today` or `yesterday`; none means today |
| `rate dune 4`, `love dune`, `unlove dune` | the rating (1 to 5 stars in halves: ½ star can't be stored, the tiers start at ★), the ♥ |
| `start mr robot [date]`, `add …`, `hold …`, `drop …`, `caught …`, `open …` | in progress (a finished work starts a reread), backlog, on hold, dropped, caught up, the work page |
| `save drive because of the soundtrack`, `save drive` | kept in the Backlog's Saved, with the reason as its note; a title you don't have yet is added from the sources first |
| `queue dark age`, `queue dark age because …` | the same, and on the board, by itself on the right |
| `pick from saved`, `pick something short from my queue` | nothing: ↩ opens [Pick](#pick) on that pool (`queue`, `saved` or `backlog`), with the length when one is given (`short`, `medium`, `long`) |
| `delete dune`, `del dune`, `remove dune` | out of your library, as the work page's Remove from Library: the entry and its history go; the stored work stays, and so do its notes in the Commonplace |
| `note what a panel @berserk` | a note in the Commonplace: everything after `note` is its words, as typed; `@` attaches a work (see **Notes** below) |

- **Words:** read, watch(ed), play(ed), listen(ed) and log all log progress, and the verb isn't checked against the medium; finish(ed), done, complete; start, begin; add, backlog; save; queue; hold, pause; delete, del, remove; note. Case doesn't matter, and the chip shows the word as typed. Logging progress on something in the backlog, on hold, dropped or to revisit also moves it to In Progress.
- **`save` and `queue`** are for the [Backlog](#backlog). Everything after the first `because` that follows the title is the reason, verbatim (a title that itself contains "because" is safe once it's settled). They only apply to something that's in the Backlog or not in your library at all: anything else says where it stands ("Already in your library · Completed"). A work keeps one reason, so a second `because` is refused ("Already has a reason. Edit it in Backlog."), and a command that would change nothing says so ("Already queued.", "Already saved. Add a reason with “because”."). Undo takes back exactly what the command did: the reason, the place in the queue, and the work itself if the command added it.
- **The title** is matched in your library first: titles, alt titles, your abbreviations, initials (`tbate`), one typo. A better match always wins. Among equally good ones (one title as a web novel and as a manga), the work the command can run on comes first, then, for a position, the one counted in that unit and closest below it (`read tbate 250` means the manga at Ch. 249, not the novel at Vol. 9 of 12), then in-progress and recently touched works. The rows under the field are the titles it could mean, best first, with cover, kind and where each stands; ↑ ↓ pick another. Titles contain numbers, so until the title is a chip the longest run of words that names a real title wins and the rest are arguments (`watched 86 3`, `finish blade runner 2049 4.5`, `rate persona 5 5`); a space after an argument settles the title chip and moves the arguments into the amount segment. Only three actions ever look beyond your library, because only they add things: `add` lists hits from the sources under your library's rows; `start` and `finish` do so only when nothing in your library matches (same debounce and prefixes). ↩ adds the chosen hit with that status, rating or date. Every other action (read and the other logging words, rate, love, hold, drop, caught, open, delete) is about something you already have and lists your library only.
- **The amount segment** lists values to take with Tab, each with what it means: for logging the next unit ("250 · Ch. 250, the next one"), `+3` and the other forms; for finish `today`, `yesterday` and ratings; for rate the star values (and which one it has now). ↑ ↓ pick one, and the effect line shows it before it's taken.
- **The effect line** sits right under the field once there's an action, and stays while the amount is typed: the cover, the title (with the kind when it's shared), and each change as before → after with the new value in the accent ("Ch. 249 → Ch. 250", "In Progress → Completed · ★★★★½ · finished Mar 2019", "Add to Backlog"), ending in ↩ when it can run. When it can't, the same line says why in plain words, with no ↩. For `delete` it's a warning in red that says what goes with the entry, and what doesn't ("Remove Dune from your library: its rating, entry notes and history go too; its 2 notes in the Commonplace stay": the entry's own Notes and "what it changed" go with it, the notes in the Commonplace stay attached to the work). It's the one line that takes a second line rather than be cut. Its words come from the plan (`CommandPlan.effect`, the same words as the one-line `preview`), which is a rolled-back dry run of the same entry calls ↩ makes, and ↩ runs only while the line is still the same.
- **Keys** (inside the bar, unlisted): a space after a whole action word, or Tab, settles the action (a space never completes a partial word, so a search like "star wars" stays a search); Tab (or ↩ on a picked row) settles the title; ↑ ↓ choose a row; ↩ runs whenever the effect line ends in ↩, and otherwise takes the picked row; Backspace in an empty segment puts the last chip back to edit (Backspace on the action word, then a space, searches for that text instead); Esc closes. Letters always type.
- **Undo:** after a command the bar clears to its empty state and stays open, and the confirmation pill has Undo (⌘Z while the field is empty), for the last command only, while the pill is up. The floating bar's window has no pill, so the bar shows the confirmation itself, with ⌘Z. The entry goes back exactly as it was (every column, dates, times completed, tier rank and `updated_at` included) and the events the command wrote are deleted: an undone typo isn't history. An entry the command added is removed; the stored work stays. Undoing a `delete` puts the entry and every one of its events back byte for byte, row ids included, and relinks the import items that pointed at it. Something else changing the entry since (or adding the work again, after a delete) blocks the undo. Undoing a note deletes it again (`deleteClip`, its picture too), unless it was edited since or is gone already; like every other command, there's no redo. Code: `src/shared/command.ts` (the grammar), `src/core/command.ts` (`planCommand`, `runCommand`, `undoCommand`), `palette/useRunner.ts` (↩ and Undo, shared by commands and notes).

**Notes.** `note` is the one action with no title and no amount, for the [Commonplace](#commonplace): anything worth keeping goes in as one kind of thing, with nothing to choose. Code: `palette/useNote.ts`, `planNote` in `src/core/command.ts`.

- **The words:** after the `note` chip, everything typed is the note, verbatim: spaces, punctuation, quotes, numbers ("note read tbate 250" keeps those words). The field grows to five lines and then scrolls; ⇧↩ (or ⌥↩) starts a new line and pasted line breaks stay. ↑ ↓ move through the lines.
- **Works, on purpose:** `@` and a letter or digit (at the start, after a space or after punctuation, never inside a word, so an email address isn't one) lists your library's titles as the title segment does (abbreviations, initials, one typo only when nothing matches better), the attached ones left out. Tab or ↩ on a row makes it a chip (tiny cover and title) and takes the `@…` out of the words. Several can be attached. Words that stop naming anything close the list, and the `@` stays plain text; Esc puts the list away without closing the bar. Opened on a work's page in the main window, that work starts attached. Elsewhere, and always in the floating bar, nothing is.
- **Chips:** works and a picture sit after the `note` chip in the order they were added; Backspace with the caret at the very start of the note takes the last one off (a hover × does too). With no chips and no words, Backspace puts `note` back as text, as for any action.
- **A picture:** ⌘V of a picture (PNG, JPEG, WebP or GIF, at most 15 MB) attaches it as a small thumbnail chip; a note keeps one, so a second replaces it. Dropping a picture file on the bar does the same. Copied together with real words (a selection from a document), the words win; with only its own link (a browser's Copy Image), the picture does. Its bytes are read once, as a `data:` URL, and go to the core only with ↩, never with the per-keystroke plan. Inside another command a picture means nothing, and the line says so.
- **Pasting into the empty bar** (`pasteIsNote`): a picture, or text with a line break, a link (`http://`, `https://`, `www.`), more than 80 characters (longer than any title; the longest in a real 237-work library is 67), or one quotation in quote marks, becomes a note at once, the content in place and the page's work attached, so copy, shortcut, paste, ↩ keeps it with no word typed. Pasted text that starts with `note` loses the word. Anything else (a title, `read tbate 250`) pastes as before. A picture pasted over a plain search makes a note of the search's words. Backspace at the start of a pasted single-line note hands it back as plain text.
- **The effect line:** the first words in quotes (a note that is one quotation keeps its own marks), "· with a picture", then "· on Berserk at Ch. 372" for each work, the position in the accent, where the work's entry is now (it's stamped on save), the kind named when two attached works share a title. "A picture" when it has no words. With nothing to keep it says "Type or paste anything worth keeping. @ attaches a work." While `@` lists titles, the line is the picked row's, "Berserk · attach to the note", and ↩ attaches. The line is a rolled-back `createClip` with the same words and works (a picture is planned as a flag), so a stamp that moved since stops ↩ as for any command.
- **↩** keeps it through `createClip`, the Commonplace's own call. The bar clears, the main window's pill and the floating bar's own line say "Saved to Commonplace" with Undo (⌘Z), and every view of notes refreshes (in the main window too, from the floating bar).

**From any app.** The palette can also open as a small floating bar over whatever app you're in, with a system-wide shortcut (⌃⌥K unless you change it). It's **off by default**, because it means Compendium listens for that shortcut in every app; turn it on in Settings → Command Bar. The bar is its own frameless, transparent, always-on-top window showing only the palette (the `#/bar` page of the same UI), made the first time you use it and then shown and hidden, on the screen with the pointer, a fifth of the way down. The shortcut again, Esc, or clicking elsewhere hides it. Opening something ("show me") brings the main window forward on that page; a command that records something leaves the main window where it is and refreshes its views. Done with Esc or the shortcut, focus goes back to the app you were in. macOS only passes keys pressed in other apps to Compendium once it's allowed under Privacy & Security → Accessibility; until then the shortcut works only while Compendium is in front. The logic is in `src/bun/globalBar.ts`, the Electrobun side in `src/bun/globalBarNative.ts`.

### Work detail

- **Layout:** large cover on the left, tinted by its `cover_color`. On the right: title, alt titles, kind (editable), full release date and release status, then "who made it" (creators grouped by role: author, artist, director, studio, developer, publisher, musician). Then media-specific sections, each shown only when there's data: cast (movies, shows, anime), seasons and episode counts (shows), episodes (anime), chapters and volumes (manga, novels), runtime (movies), network (shows), platforms (games), pages (books), tracklist (albums). Then genre chips with the tags as one quiet line under them (a dozen, then "+N more"), a synopsis collapsed to 4 lines, and a credit and link to the source page. The page's parts live in `src/ui/routes/work/`.
- **Order (revision 17):** top to bottom the page reads what this is, your record, then about it: kind, title and creator; your entry row and journal; the reason you saved it, with the queue buttons while it's in the Backlog (see [Backlog](#backlog)); your notes; "About this work", closed until you open it, with the genres, the synopsis and the link to the source; the cover strips; the source's facts; the history. A work that isn't in your library has no entry to show, so its genres, synopsis, source link and Where to Find sit open under the title. Text you typed is saved when you leave the page with its field still focused.
- **Routes:** stored works use `/work/:workId`. Search and browse hits use the catalogue page, `/c/:source/:kind/:sourceId`, which previews the hit without storing it; adding it stores it. A stored work that isn't in your library (a linked work you opened) shows Add to Backlog / Start Now / Mark Completed in place of the entry panel.
- **Entry panel:**
  - status
  - progress stepper (season + value + unit, or free text)
  - on a book or a show that's In Progress, the bookmark (see [Chapters and episodes](#chapters-and-episodes))
  - rating with its label next to the stars
  - ♥ and provisional
  - the "why" field at 5 stars
  - the entry's note, labelled "Your take" (one line about the whole thing; `entries.note`), and owned
  - started and finished dates, each a year, a month or a day, typed however comes naturally (see "Partial dates" under [Data model](#data-model))
- **Notes** (`src/ui/routes/work/Notes.tsx`), right under the entry panel, for any stored work: the [Commonplace](#commonplace) notes attached to it, in reading order (`clipsForWork`: not yet placed first, then by season and place, then date), each with its stamp in the margin ("Ch. 249"), its words and picture, the other works it's attached to and its date. On top, a one-line field that's always open, "Add a note at Ch. 249…" (where your entry is now, which is the stamp it will get): ↩ keeps it attached to this work (⇧↩ for a new line), a pasted or dropped picture comes along, and @ attaches more works. Click a note to change it in place, as in the list; × or Delete deletes it with Undo in the notice. "Open in Commonplace" shows the list kept to this work. "Your take" stays the entry's single line; Notes are as many as you like, along the way. The reason you saved the work isn't in this list: it's shown above it, with the entry.
- **Rereads:** a "Start reread" button once the entry is completed (the word follows the kind: Reread, Rewatch, Replay…); a badge while a reread is in progress.
- **Related** (`src/core/relations.ts`, one `getWorkRelations` call), under the media sections and above the history. Each section shows nothing when it has nothing:
  - **Series:** each series the work is in, as a strip of 96 px covers in reading order, the work itself dimmed in its place. Each cover shows your stars once it's finished and rated, else its status, or "Not in Library". A series of one shows nothing.
  - **More from <creator>:** other library works by the same people, at most two creators and 30 works each, oldest first, leaving out works already shown in a series or a link. A publisher never gets a strip. On the catalogue page it matches creator names alone.
  - **Adaptations** and **Prequels & Sequels:** confirmed links first, whichever way they point, each with Add to Backlog when it isn't in your library and a button to remove the link. Then the source's suggestions (a few, then "Show More"): Confirm fetches and stores the other work and links the two; Dismiss hides it for good (the row stays, marked dismissed, so it never comes back). Today Kitsu and MangaUpdates are the sources that suggest links.
- **Actions** (the ⋯ menu on the entry row):
  - **Add to Series…** (Series… once it's in one): put the work in a series at a position (fractions like 1.5 are fine, or none), move it, or take it out. Typing a name that matches none of your series makes a new one. A series you made that ends up empty is deleted.
  - **Edit Details…:** every field, for works you added by hand. Per-field overrides for sourced works **[Not built yet]**: the core records overrides, but the page only lets you change a sourced work's kind.
  - **Find on Sources…** (rematch): points this work at a source title; metadata and cover come from it, and your entry stays.
  - **Refresh metadata** **[Not built yet]**.
  - **Remove from Library…:** deletes the entry and its history, after a confirm.
- **History:** the entry's events as diary lines at the bottom, newest day first, same-day events merged into one line.
- **Esc** returns to wherever you came from.

### Browse

- **Controls:** a medium group, a sort (Trending, Popular, Top rated, New) and filters: genres or tags, year range, format. Sorts the source can't do are disabled.
- **Paging:** 30 results per page, assembled across source pages, with a "More" button. No infinite scroll. The grid fits whole rows to the window: covers widen a little so every row runs from edge to edge.
- **Cards:** an "in library" badge (matched through `work_ids`, falling back to normalised title + year + kind), and a round + that adds to the backlog. Opening a card (its catalogue page) offers the other statuses. A dice in the toolbar opens one of the results on the page at random.
- **Music:** a tag field with suggestions (hip-hop, k-pop, jazz, and so on), backed by Last.fm.
- **Light & Web Novels:** light novels browse through Kitsu; web novels have no browse source.
- **Memory:** the last filters used are remembered per medium group.

### Pick

"I want to watch a movie tonight." You say what you're after and get one work back, with the reason it was chosen. Code: `src/core/pick.ts` (the choice), `src/ui/routes/Pick.tsx`.

- **Where from** (a popup): Your Plan, Saved or the Entire Backlog; then Something I Paused (on hold, to revisit); An Old Favourite (finished, rated ★★★★ or more or given a ♥); Something New (not in your library: drawn from what Browse would show for that medium group, best-rated first where the source can sort that way). It opens on Your Plan when anything is on the board, else on the Entire Backlog.
- **From your plan,** the pick is drawn from what you could start now (everything before it is finished) and haven't been shown. Once those have been seen, or when everything is waiting on something, it goes further along. With nothing there that fits, the page says "Nothing on your plan here" and offers the Entire Backlog.
- **Narrowing** (popups): the medium group (All Media, except for Something New, which a source browses one group at a time), a genre (the ones that pool actually has, most common first), a length and a decade. They're remembered while the app is open.
- **Length** is Short, Medium or Long from whatever the work says about itself: a runtime (under 1h40, up to 2h20, longer), an album's running time, pages (under 250, up to 450), or episodes (13, 26), chapters (60, 200) or volumes (5, 15). A work that doesn't say (games, anything unknown) never fits a length, and the empty state says so. Something New has no length.
- **How it chooses.** No AI and nothing sent anywhere: arithmetic over your own ratings. Each genre, tag and creator gets a score from how you rated the works that have it, above or below your own average (a ♥ counts one half-star more), damped so one or two works count for little. A candidate's score is the mean of its genres, half the mean of its three best tags, and one and a half times its best creator (publishers don't count). An old favourite is scored by its rating, its ♥ and how long since you touched it. The pick is drawn from the best five (and anything tied with the fifth), better ones more often, so asking again gives variety.
- **The reason** is one or two true sentences: "From Denis Villeneuve, who made Blade Runner 2049 (★★★★★)." (a creator whose other work you rated ★★★★ or more), "You rate Crime and Thriller highly." (genres above your average on three works or more), "You left off at Ch. 42.", "You gave it ★★★★½.", or, with nothing else to say, how long it has waited.
- **The page:** a banner (cover, kind · year · length, title, creator and genres, the reason, two lines of synopsis; for something from the Backlog the reason is the one you saved it with, when it has one, with Follow thread ↗) and four buttons: the primary one starts it and opens its page (Start Now; Pick It Back Up; Start Rewatch/Reread/Replay, which is the usual reread; Add to Backlog for something new), Another, Open and Where to Find. A line under it says how many fit.
- **Or One of These:** under the pick, a shelf of the next best candidates: the next highest scores for a library pick, the rest of the source's page for Something New. Another moves the next pick's cover up from the shelf into the banner while the shelf closes the gap.
- **In the mix:** beside the pick, a wave and one bar per area or medium with how many of the fits it holds. Click a bar to draw the next match you haven't seen from it; one with none left is dimmed. Under the bars, for the Backlog: Show all (the Entire Backlog, with the narrowing cleared) and Edit plan ↗ (the Backlog).
- **Another** never repeats until every fit has been shown, then starts over (never with the one you just had). Any change to an entry draws again.
- **Keys:** none of its own; ⌘6 opens it. So do the Backlog's dice and `pick … from …` in the command bar, each with the pool already chosen.

### Where to Find

A menu of places that might have a work, on the work page and the catalogue page (next to the source line) and on Pick. Each place is a name, a search link and the kinds it's for; picking one opens that place's search for the title in your browser. Code: `src/shared/find.ts`, `src/ui/components/WhereToFind.tsx`.

- **Nothing is fetched or checked.** No scraping and no availability lookups: it's a link with the title in it.
- **The link** has `{title}` where the title goes (`%s` works too, as in a browser's custom search engines), plus `{creator}` and `{year}`. Only `http(s)` links are accepted, and the core builds the URL from the stored place: the window only says which place and which title.
- **The built-in list** is shops, libraries and official readers by kind (JustWatch, Crunchyroll, MANGA Plus, VIZ, BookWalker, WEBTOON, Tapas, Royal Road, Webnovel, Open Library, Project Gutenberg, Bookshop.org, WorldCat, Hoopla, Steam, GOG, IsThereAnyDeal, Bandcamp, Apple Music, Spotify) and a plain web search for every kind, custom ones included.
- **It's yours to edit** (setting `find_places`; Settings → Where to Find): rename, change the link or the kinds, remove, add your own, or Restore Defaults. The menu's last item, Edit Places…, goes there. The list travels with backups.

### Settings

Laid out like macOS System Settings: headed groups of rows, edited in place, each section in its own file under `src/ui/routes/settings/`. In order:

- **Appearance:** theme, dark by default, light available.
- **API keys:** each keyed source with its key fields, a link to get a key, a "Test" button, and On or "Off until every key is saved"; then the sources that need no key. A saved key is never shown again. One line under the heading says which kinds nothing else can find ("Movies need a TMDB key and games an IGDB key. Nothing else finds them."; see [Sources](#sources)).
- **Contact email** **[Not built yet]**: optional, for API User-Agents. Today requests send the app's User-Agent without one.
- **Editors.** The ones you rarely open are folded into rows of one group, each with a count; a row opens its editor in place. Each saves at once and, when something can't work, says why in one plain sentence instead of saving:
  - **Tier Labels:** the nine labels.
  - **Media Kinds:** the 12 built-ins (fixed) and your own: Add Kind… / Edit… with name (its id is made from the name once and shown, "Saved as podcast"), plural, diary verb, finish verb, what progress counts in, and cover shape. Remove is refused while works use the kind. See [Kinds are data](#kinds-are-data).
  - **Medium Groups:** rename, reorder (move up and down), add and remove groups, and click a kind to move it to another group or to none ("Other").
  - **Command Bar:** "Open the command bar from any app" (off by default) and its shortcut as key caps, with Change… to record a new one. A shortcut needs at least two of ⌃ ⌥ ⌘ and a letter, digit or Space, and can't be one the Mac already uses; one that can't be set up is refused and the old one stays. When macOS hasn't allowed Compendium under Accessibility, a line says so, with a button that opens that pane. Changes apply at once.
  - **Palette Prefixes:** 1 to 3 letters per kind; a prefix can mean only one kind.
  - **Import Abbreviations** (`aliases`): each abbreviation once, matched exactly.
  - **Where to Find** (`find_places`): each place's name, search link and kinds; names are unique, a link must be `http(s)` and contain `{title}` or `%s`. Restore Defaults brings the built-in list back. See [Where to Find](#where-to-find).
  - **Start Again from a Preset:** see [Presets](#presets).
- **Import a library ↗**, between the editors and Data, opens Import, which has no sidebar item. While Import is open the sidebar keeps Settings highlighted.
- **Data:**
  - The data folder, with "Reveal in Finder".
  - The backup folder: "Not chosen yet" (backups then go to `backups/` in the data folder) until you choose one with the system dialog; iCloud Drive is a good choice.
  - **Back Up Now** and the list of backups, each with "Restore…".
  - **Export:** COMPENDIUM.md, and Everything… (see [Export and backup](#export-and-backup)).
  - **Restore:** from a file you choose (a JSON backup or an Export Everything ZIP). These three moved here from Import in revision 15.
  - An "Also write to" export folder **[Not built yet]**.
- **This Build:** version and channel, SQLite version, schema version, the database path and the last pre-migration snapshot.

### Keyboard

**At most ten.** The app has ten keys at most, and that's the cap. It used to give every action its own letter (about seventy keys); the ⌘K command bar now records all of that in a line (`read tbate 250`, `rate dune 4`, `add blood meridian`), and since pointing at a cover selects it, a stray letter would have changed whatever the mouse rested on. A new action gets a command word, not a key.

| Key | Action |
|---|---|
| Cmd+K | Command bar |
| The system-wide shortcut (⌃⌥K by default) | Command bar from any app; listed only while it's switched on |
| Arrows, Enter | Move and open: cards, shelves, list rows, Quick Look, Roughly when?'s rows |
| Space | Quick Look |
| + | Next chapter or episode, on the selected card or the work page (`=` is the same key and works too) |
| Esc | Back, or close what's open (a focused field first, then an overlay, then back) |
| ? | Hotkeys |
| Cmd+Z | Undo the last command, in the command bar while its confirmation is up |
| Cmd+1 to Cmd+9 | Now, Library, Tiers, Commonplace, Browse, Pick, Stats, Review, Import |
| Cmd+[ / Cmd+] | Back / forward |

- Keys that are simply how a focused control works aren't counted: typing, Space and Tab to settle a segment, ↑ ↓ ↩ and Backspace in the command bar, ← → `0` ↩ Esc on focused stars, Cmd+Enter to leave a note, arrows in menus, Enter in fields and dialogs, the year field on Roughly when?. Cmd+N (File → Add Manually…), Cmd+B (View → Show or Hide Sidebar) and Cmd+, (Compendium → Settings…, the standard Mac key) stay in the menu bar, unlisted.
- Page keys never fire while a text field has focus, or while a menu, dialog or the palette is open.
- The numbers are the ones the views had while all nine were in the sidebar. They stayed when revision 17 cut the sidebar to five, so ⌘3, ⌘5, ⌘6 and ⌘9 open views with no sidebar item, and Backlog has no number.

**Hotkeys overlay.** `?` (anywhere but a text field) or the sidebar's Hotkeys button opens a small frosted card: the keys above, then "In the command bar": the shape `action media quantifier` and six commands to copy. Esc, `?` again or a click outside closes it; while it's open no page key fires behind it, and any menu command closes it. Its list is `src/ui/lib/shortcuts.ts`; a test fails if it grows past ten rows.

**Where shortcuts live.**

- Cmd+K, Cmd+1–9 and Cmd+, are items in the app's menu bar, the standard Mac pattern. Electrobun menu shortcuts are a single key with ⌘ implied (`accelerator: "k"`):
  - View → Command Palette ⌘K, Show or Hide Sidebar ⌘B
  - Compendium → Settings… ⌘,
  - View → Now ⌘1, Library ⌘2, Tiers ⌘3, Commonplace ⌘4, Browse ⌘5, Pick ⌘6, Stats ⌘7, Review ⌘8, Import ⌘9
  - View → Back ⌘[, Forward ⌘]
  - File → Add Manually… ⌘N
- Electrobun forwards menu clicks to the UI. In the spike, Cmd+1 didn't reach the page without a menu item.
- The menu also carries Quit and the standard Edit items (undo, cut, copy, paste, select all), which text fields need.
- The arrows, Enter, Space, `+`, Esc and `?` are handled in the page.

## Import

Three importers feed one review queue: COMPENDIUM text, Letterboxd export and Backloggd paste. Nothing touches your library until you press "Commit import". Every line ends up as an entry, a skipped item, or an item still waiting in the queue. Nothing is silently dropped.

### COMPENDIUM parser

**Input.** Two forms are accepted:

- the note pasted as plain text
- the `.md` file from Notes → File → Export as Markdown (macOS 26)

The parser is built and tested against your real note, captured into `fixtures/private/`, which is git-ignored.

**Normalisation first.**

- Unicode NFC.
- `\r\n` and U+2028 become `\n`.
- Non-breaking spaces become spaces, and zero-width characters are removed.
- Markdown heading markers (`#`), emphasis and backslash escapes are stripped.
- `–`, `--` and an unspaced `—` between a title and its progress become ` — `.

**Line kinds, in order of precedence:**

1. blank
2. ignored
3. tier header
4. status header
5. medium header
6. item
7. unknown (kept as a warning in the import summary)

A status or tier header resets the kind hint.

**Ignored lines:**

- divider rows of 10 or more `—`, `-` or `_`
- the `Letterboxd:` and `Backloggd:` header lines (their URLs are kept in settings for the export)
- the `COMPENDIUM` title line
- the legend line (`★ = how good it is   ♥ = how much I loved it`). It starts with ★, so it's checked before tier headers

**Section and status headers** (case-insensitive, after trimming):

| Header | Sets status |
|---|---|
| IN PROGRESS | in_progress |
| CAUGHT UP (prefix match; any text after it) | caught_up |
| On hold | on_hold |
| Revisit | revisit |
| Author hiatus | hiatus |
| Dropped | dropped |
| BACKLOG | backlog |
| RATINGS | completed |
| Unrated (under RATINGS) | completed, no rating |
| INCOMPLETE | Nothing; its sub-headers set the status |

**Tier headers** under RATINGS are lines starting with ★. The stored rating is 2 × (number of ★), plus 1 if ½ is present. So `★★★★½ — great work…` gives 9, `★½` gives 3 and `★` gives 2.

**Medium headers.** These set the kind hint. Every group name in `medium_groups` is a header, plus these aliases from the old note:

| Header | Kind hint |
|---|---|
| Manga & Anime | anime, manga, manhwa, manhua, light_novel, web_novel |
| Manga & web novels (prefix match, with or without / Anime) | manga, manhwa, manhua, web_novel, light_novel (+ anime) |
| Anime & TV | anime, show |
| Light & Web Novels | light_novel, web_novel |
| Books | book, comic |
| Comics | comic |
| Shows, Movies, Games, Music | show / movie / game / album |
| Anything else | All kinds; flagged for review |

**Item lines.** Any list marker is accepted: `- `, `– `, `• `, `◦ `, `* `, numbered, or tab-prefixed variants. A line with no marker inside a section is also treated as an item, with a warning. Each body is parsed in this order:

1. **Markers:** the hidden metadata comment, `♥`, an inline rating, `×N`, `(rereading)` and an indented "what it changed" line (see Format additions below).
2. **Trailing parentheticals:**
   - A kind word (manga, anime, web comic, WN, LN, web novel, light novel) narrows the kind hint. "Web comic" means manhwa.
   - A 4-digit year, or text that matches the start of an alt title ("Hunter x Hunter (2011)"), stays part of the title.
   - Anything else becomes `note`. If the note matches `\bown(ed)?\b`, `owned = 1` is also set.
3. **Split on ` — `, or a spaced hyphen ` - ` (the real note uses both: `Frieren - Ep. 4`):** the left side is the title, the right side is progress.
4. **Trailing kind tokens** on the left side: `… WN` means web_novel, `… LN` means light_novel.
5. **Progress patterns:**
   - `S(\d+)\s*E(\d+)`: season + episode.
   - `Ch\.?\s*([\d.]+)`: chapter.
   - `Ep\.?\s*(\d+)`: episode.
   - `Vol\.?\s*([\d.]+)`: volume.
   - `p\.?\s*(\d+)`: page.
   - Two values joined by ` / ` (`Ep. 183 / Ch. 61`) produce two items sharing a line number, one anime and one manga, flagged for review.
   - Anything else goes to `progress_text`.
6. **Multi-title warning:** a title containing ` and `, ` & ` or ` / ` gets a "may be several titles" warning, unless the whole title matches a candidate exactly. That covers `JJBA Part 7 and 8` but not Pride and Prejudice or Fate/Zero.

**Aliases.** Abbreviations expand before searching, from an editable `aliases` table in settings:

| Alias | Expands to |
|---|---|
| TBATE | The Beginning After the End |
| JJBA | JoJo's Bizarre Adventure |
| FMAB | Fullmetal Alchemist: Brotherhood |
| AoT | Attack on Titan |
| ORV | Omniscient Reader's Viewpoint |
| LOTM | Lord of the Mysteries |
| JJK | Jujutsu Kaisen |
| CSM | Chainsaw Man |
| Slime Tensei | That Time I Got Reincarnated as a Slime |

**Format additions (lossless).** The export keeps everything the app stores except event history, which lives in the JSON backup. Visible markers carry what you'd want to read; one hidden comment per line carries the rest.

- **Visible:**
  - a trailing `♥` for loved
  - an inline rating outside RATINGS: `— Vol. 8.5 ~★★★★` (`~` means provisional; without it the rating is final)
  - an `Unrated` sub-section under RATINGS
  - a kind token whenever a group holds more than one kind: `(manga)`, `(anime)`, `WN`, `LN`, `(comic)`, and a custom kind's name, such as `(podcast)`. Lines in the "Other" group always carry one.
  - `×2` after the title when something was completed more than once, and `(rereading)` while a reread is in progress
  - the "why" text as an indented line under its item: `  > what it changed: …`
- **Hidden:** a trailing HTML comment, invisible in Obsidian and other Markdown previews, such as `<!-- c:{"src":"tmdb","id":"movie:603","started":"2026-11-01","finished":"2019-03","owned":1,"unit":"volume","times":2} -->`. It holds the source and source ID, dates (a year, a month or a day), owned, progress unit and season, and times completed. Only when they're needed, it also holds the exact title, note, progress text or "why" (when the visible form wouldn't read back the same), a custom kind's id (`"kind"`, since the visible token only gives its name) and your order inside the tier (`"rank"`). A date in the comment that doesn't read is dropped on its own, with a warning on the line.
- **Custom kinds:** under the legend, one `<!-- c-kinds:[…] -->` line lists the custom kinds the file uses, with their names, units, verbs and cover shapes. Importing the file adds any your library doesn't have yet (on commit), and a sourced work you'd filed under a custom kind goes back under it.
- **Re-import rules:**
  - A line with a source ID in its comment matches that work directly: no search, no review.
  - Visible fields win over the comment (status from the section, rating, ♥, progress, note, why), so edits you make by hand in the file are respected. The comment only supplies fields that aren't visible.
  - Lines without a comment, such as your old note, go through normal parsing and matching.

In the current note (captured 2026-11-06 in `fixtures/private/`), ♥ appears only in the legend; no item uses it yet.

**Worked examples from your note:**

| Line | Under | Parsed |
|---|---|---|
| `- Chained Soldier — Ch. 173 (yes it's slop)` | CAUGHT UP | manga, caught_up, Ch. 173, note "yes it's slop" |
| `- Game of Thrones — S4 E1 (FUCK TV)` | On hold | show, on_hold, S4 E1, note "FUCK TV" |
| `- Berserk — Ch. 371 (RIP Miura ❤️‍🩹)` | Author hiatus | manga, hiatus, Ch. 371, note kept as written |
| `- Boruto — Ep. 183 / Ch. 61` | Dropped | two items (anime Ep. 183, manga Ch. 61), review |
| `- The Beginning After the End WN` | IN PROGRESS | web_novel, in_progress, no progress yet |
| `- Tokyo Ghoul (manga)` | ★★★★★ | manga, completed, rating 10 |
| `- Sun Eater (own book 1)` | BACKLOG, Books | book, backlog, owned, note "own book 1" |
| `- The Mentalist — progress on Stremio` | IN PROGRESS | show, in_progress, progress_text "progress on Stremio" |

### Matching and the review queue

- **Searching:** each parsed item searches the primary source for every kind in its hint. Where one source covers several of those kinds, that is one query, and the kind is worked out from the result. The top 5 candidates are kept, with covers.
- **Auto-match** requires all of these; everything else goes to `needs_review`:
  - exactly one candidate's normalised title equals the query (lowercase, punctuation stripped, compared against every alt title)
  - the candidate's kind is in the hint
  - its year is within 1 of the line's year, when the line has one
- **Fetching:** all details are fetched before commit, so the commit itself is DB-only.
- **Review screen:** one item at a time. The raw line sits on top with its parsed fields below, then 5 candidate cards, and a progress bar shows "34 of 112".
  - A candidate cover, Add by Hand and Skip are buttons; there are no letter keys.
- **Commit:**
  - Writes every auto-matched and resolved item as works + entries in one transaction.
  - Items still in `needs_review` stay in the session ("12 still need review") and can be committed later.
  - Imported entries get `origin` set to the import and no automatic dates. Only real dates from the source are kept (Letterboxd diary).
- **Duplicates within one import:** the same work appearing twice is merged into its one entry. The common case in the real note is a title under a status section that is also under RATINGS (Berserk under Author hiatus and under ★★★★★). That means "on hiatus, rated 5★": status and progress come from the status section, and the rating from RATINGS. Ratings imported from RATINGS are final, not provisional, unless marked `~`. A title in RATINGS only becomes completed. Matching ignores a trailing "Part N" (Chainsaw Man Part 2 is the same work as Chainsaw Man), keeping "Part 2" as a note.
- **Re-running is safe:**
  - An item whose work already has an entry shows "already in library", with Update and Skip.
  - Update overwrites status, progress, rating and ♥, never note or why.

### Letterboxd

- **Input:** the export ZIP from Settings → Data, an unzipped folder (Safari unzips downloads by default), or loose CSVs. `startImport` takes the path of a ZIP, a folder or a CSV, picked with the file dialog, and the main process reads it.
  - ZIPs are read with fflate `unzipSync`.
  - The files are UTF-8 CSV with CRLF line endings and sometimes a byte-order mark.
- **Files read:**
  - `watched.csv`, `ratings.csv`, `watchlist.csv` and `likes/films.csv`: `Date,Name,Year,Letterboxd URI`; ratings add `Rating`.
  - `diary.csv`: `…,Rating,Rewatch,Tags,Watched Date`.
- **Skipped:**
  - `deleted/` and `orphaned/`, which hold deleted content.
  - `reviews.csv` in v1.
  - Everything else (profile, comments, lists).
- **Merging:**
  - The Letterboxd URI is a boxd.it film link in watched, ratings, watchlist and likes. In diary it points to the diary entry, so diary rows join to films on Name + Year.
  - Rewatches are extra diary dates: `times_completed` is the number of distinct watch dates (at least 1).
- **Matching:**
  - Rows have no TMDB ID, so each film is matched by TMDB movie search on name + year. Auto-match when exactly one result's year is within 1.
  - Some rows are TV (miniseries, episodes), so with no movie match the search falls back to TMDB TV, giving kind `show`.
- **Mapping:**
  - Watched becomes completed; watchlist becomes backlog.
  - Ratings (0.5–5 in half steps) are doubled into half-stars. A Letterboxd 0.5 becomes 2 (your floor), with a warning.
  - Liked films get ♥.
  - The latest diary `Watched Date` becomes `finished_on`.
- **Check:** Blade Runner 2049 should land in the Movies row of your ★★★★★ tier.

### Backloggd

Backloggd has no data export (as of Nov 2026, it's an unreleased roadmap item), and copying a profile page gives titles only. Compendium never contacts Backloggd. Instead you paste lists, one batch per status, under a header line:

```
Played
Elden Ring — 5
Hades — 4.5
Backlog
Disco Elysium
```

- **Status headers:**
  - Played, Completed, Mastered or Retired → completed (Retired means you stopped a game that has no ending)
  - Playing → in_progress
  - Backlog or Wishlist → backlog
  - Shelved → on_hold
  - Abandoned → dropped
  - No header → completed
- **Rating (optional):** a number 0.5–5, stars, or `x/10`. Bare values 6–10 count as out of 10 when the "10-point" toggle is on, matching Backloggd's 10-point display option.
- **Matching:** titles come from IGDB, so auto-matching should be close to exact.
- **Check:** Elden Ring lands in the Games row of your ★★★★★ tier.

## Export and backup

The database file stays where it is. What leaves the app is a COMPENDIUM-format markdown file you can read anywhere, JSON backups you can restore from, and one Export Everything ZIP for moving the whole library (`src/core/backup.ts`, `src/core/zip.ts`). The COMPENDIUM export, Back Up Now and restore sit in the "Export and backups" part of the Import screen; Export Everything is in Settings → Data.

- **COMPENDIUM export.** Writes `exports/COMPENDIUM.md` in your layout:
  - the header links and legend, then the `c-kinds` line when the file uses custom kinds
  - IN PROGRESS
  - INCOMPLETE with its five sub-sections
  - BACKLOG
  - RATINGS from ★★★★★ to ★, with every medium group under every tier (plus "Other" when it has anything), each row in your order inside the tier, then Unrated
  - Empty groups are kept, as in your note. Lines read `- Title — progress (note)`, plus the markers in Format additions.
  - Titles are the canonical source titles.
- **CSV.** `exports/entries.csv`, written beside it on every export: one row per entry with its work's fields, for poking at in a spreadsheet.
- **Round-trip test.** Export, then parse, then compare against the seeded entries. A fake matcher resolves titles against the seeded works, so the test uses no network. It compares every entry field (status, progress, rating, provisional, ♥, why, note, owned, dates, times completed) and each work's kind, source and source ID. Only event history is out of scope. It's a `bun test` test, and it guards the parser and the exporter together.
- **Extra copy** **[Not built yet]**. An optional "Also write to" folder, such as your Obsidian vault, gets a copy on every export.
- **JSON backup.**
  - **File:** `compendium-backup-YYYY-MM-DD-HHmm.json` contains:
    - `{format_version, schema_version, app_version, exported_at}`
    - works (without `raw`, but with `cover_url` and `season_episodes`)
    - `work_ids`, entries (with `tier_rank`), series, series members, links, link suggestions, events, notes (`clips`, `clip_works` with their stamps, and `clip_relations`), the board (`board_nodes`, `board_stacks`, `board_lines`, `board_bits`) and settings (custom kinds and the chosen preset included)
    - never secrets: any setting whose name looks like a token, secret, password or API key is left out
  - **When:** on the first launch of each day, after each import commit, on quit, and from "Back Up Now".
  - **Where:** a backup folder you choose, such as iCloud Drive; until then, `backups/` in the data folder.
  - **Retention:** the newest backup of each of the last 30 days is kept.
  - **Manual covers:** covers of manual works are copied next to the backups in `covers-manual/`, since they can't be downloaded again.
  - **Pictures in notes:** copied next to the backups in `clips/`, for the same reason.
  - **Your picture behind Now:** copied next to the backups in `backdrop/`, likewise.
  - **Format:** `format_version` is still 1. Migrations 006, 007 and 010 only added tables: an older app refuses a backup from a newer schema anyway, a backup from before notes existed restores with none, and one from before the board has its queue carried over.
  - **On quit:** a `before-quit` handler holds the quit, writes the backup, then lets the app close. In the spike this worked for Cmd+Q and for SIGTERM.
- **Export Everything.** Settings → Data → Export Everything… writes one ZIP for moving the library:
  - `compendium-backup.json`: the full JSON backup, the same as a daily one.
  - `covers/full/<work id>.<ext>` and `covers/thumb/<work id>.jpg`: every cover the library uses, so a restore works offline straight away.
  - `clips/<name>`: every picture in a note.
  - `backdrop/<name>`: your picture behind Now, if you chose one.
  - Never secrets, the API cache or the search image cache.
  - **Where it goes:** Electrobun 2.0 has no save dialog, so it asks for a folder (opening in the backup folder) and names the file `compendium-export-YYYY-MM-DD.zip` itself (`…-2`, `…-3` when the name is taken). A native save dialog **[Not built yet]**.
  - It's written under a temporary name and renamed when complete, and covers are streamed one at a time, so memory stays flat. No ZIP64, so an export tops out at 4 GB and 65,535 files. Covers and pictures missing on disk are left out and counted in the message.
- **Snapshots.** Before any migration runs, `VACUUM INTO` writes a dated copy of `compendium.db` to `snapshots/`. The last 5 are kept.
- **Never sync the live database.** Don't put `compendium.db` itself in iCloud or Dropbox. Syncing an open SQLite file can corrupt it, which is why backups are JSON.
- **Restore.** It takes a JSON backup or an Export Everything ZIP, from three places: Settings → Data → Restore (a file you choose), its list of backups (each with "Restore…"), and "Restore from a File…" in Now's welcome on an empty library. Only one export or restore runs at a time.
  1. **Check the whole file first,** before anything changes: the backup's shape, every name in a ZIP (anything that could point outside it refuses the whole file), each cover's size and checksum, custom kinds, work ids and cover file names, notes' ids and picture names (and that each has words or a picture), and entry dates. A backup from a newer app or schema is refused; one from an older schema restores, filling the columns it has.
  2. **Keep the library as it is now, twice:** a `compendium-before-restore-….json` backup in the backup folder (listed under Restore, so a mistake is one click to undo) and a `VACUUM INTO` copy beside the live database as `compendium.db.bak-<timestamp>`, never pruned. The open database itself stays in use; it isn't moved aside.
  3. **Replace every row in one transaction,** so either all of it lands or none of it does. This Mac's backup folder choice is kept, never taken from the file. Imports waiting for review go with the library being replaced (the copy keeps them). A kind the works use but the backup's settings don't define comes back as a plain custom kind.
  4. **Covers:**
     - From a ZIP, the covers the backup's works use and the pictures its notes use (checked to be PNG, JPEG, WebP or GIF) are unpacked into `tmp/` and moved into place: offline, straight away.
     - From a JSON backup, the pictures its notes use are copied back from `clips/` beside it, and your picture behind Now from `backdrop/`.
     - From a JSON backup, manual covers are copied back from `covers-manual/` beside it, and every other missing cover re-downloads in the background from `cover_url` (three at a time, through the allowlist, image cache and rate limiters). The message says how many are on their way. The same pass runs at every launch, so a download that failed offline is tried again.
  5. **Thumbnails** are made for any full-size cover that came without one.

### Moving to a new Mac

The app, your data and your keys move separately:

1. **The app:** clone the repo from GitHub, run `scripts/setup.sh` (it downloads the toolchain into the repo folder), then `./hutch run build`, and copy `build/stable-macos-arm64/Compendium.app` to /Applications. Nothing needs to be installed on the new Mac first.
2. **Your data:**
   - **Export:** on the old Mac, Settings → Data → **Export Everything…**, pick a folder (a USB drive or iCloud Drive), and it writes `compendium-export-YYYY-MM-DD.zip` there. It holds the full JSON backup (works, entries, history, series, links, settings, custom kinds) plus every cover file.
   - **Restore:** on the new Mac, open the app. The empty library's welcome on Now has **Restore from a File…**; choose the ZIP. (Import → "Restore from a File…" does the same at any time, after a confirm.) Restoring a ZIP needs no network.
   - **Shortcut:** if your backup folder is in iCloud Drive, the latest daily backup is already there; restore from that JSON instead, and covers re-download in the background (that part needs the network).
   - **No preset question:** once the library has entries, Now doesn't offer presets; your restored settings stay.
3. **API keys:** never included in exports. Paste them into Settings again; there are five, and each can be regenerated on its source's website. Optionally they could travel inside the export, locked with a password you choose **[Open: decision 10]** **[Not built yet]**.

If you set up the new Mac with Apple's Migration Assistant, it copies the app's data folder and your login Keychain automatically, so steps 2 and 3 aren't needed.

**Sharing a build instead of building.** `./hutch run package` (`scripts/package.sh`) runs the release build and zips it into `artifacts/Compendium-<version>-macos-arm64.zip` with its SHA-256. The app isn't signed or notarised, so whoever downloads it moves it to /Applications and runs `xattr -dr com.apple.quarantine /Applications/Compendium.app` once (or uses System Settings → Privacy & Security → Open Anyway); the script prints these steps. An app you build yourself on the same Mac doesn't need this. The script has not been run yet.

### Dev and stable builds

`./hutch run dev` makes a dev build (Electrobun's `dev` channel); `./hutch run build` and `./hutch run package` make the release build (`stable`). They are separate libraries on the same Mac:

| | Dev build | Release build |
|---|---|---|
| Data folder | `~/Library/Application Support/io.github.trisslazaj.compendium/dev/` | `~/Library/Application Support/io.github.trisslazaj.compendium/stable/` |
| Keychain service | `io.github.trisslazaj.compendium.dev` | `io.github.trisslazaj.compendium` |

Each data folder has its own `compendium.db`, covers, exports, snapshots and, until you choose a backup folder, its own `backups/`. `src/bun/index.ts` takes the folder from Electrobun (`Utils.paths.userData`, one folder per channel) and builds the Keychain service name from the channel.

- **Why.** Working on the app means running unfinished code: a migration that's still changing, a dev seed (`./hutch run seed`), a library you wipe and refill. None of that should touch the library you actually use, or its keys. It also protects the release build: a dev build that adds a migration upgrades its database, and an older release build refuses to open a database newer than it understands. Dev builds also log the name of every RPC call (never its parameters).
- **Backup folders.** A restore never takes the backup folder from the file, so restoring one build's export into the other doesn't point both at the same folder. If you choose a backup folder in both builds, choose two different ones; backups in one folder are pruned together.
- **Moving a library from one to the other:**
  1. In the build you're moving from, Settings → Data → Export Everything… and pick a folder.
  2. In the other build, Import → "Restore from a File…" (or "Restore from a File…" on Now's welcome, if that library is empty), and choose the ZIP.
  3. The library there is replaced, after being saved as a before-restore backup and a `compendium.db.bak-…` copy.
  4. Keys don't move. Paste them into the other build's Settings; they go under its own Keychain service.

  A build only restores a file from the same or an older schema. To move a library from a dev build with a new migration to the release build, rebuild the release build from the same code first.

## Stats

Stats is one page with nothing to open: short lists in columns, the years as bars, a few odd facts and two shelves of covers. It isn't a dashboard and it isn't prose. It reads well with no dates at all, so a list imported without finish dates still gets its lists; the year parts appear once things have dated finishes. The backlog isn't counted in any of it: it's one row under Status. It's one call, `getStats`, in `src/core/stats.ts` (the call and the years), `src/core/statsSections.ts` (each section's list and its one number) and `src/core/statsOdds.ts` (the odd facts), with the wording rules in `src/core/statsWords.ts`. All of it is unit-tested against seeded databases (`tests/stats.test.ts`, `tests/stats-odds.test.ts`). The page is `src/ui/routes/Stats.tsx`, its pieces in `src/ui/routes/stats/`. Revision 7 adopted Stats as a year in covers and a written portrait followed; revision 15 replaced the portrait's sentences with this page.

"Tiers ↗" in the toolbar opens [Tiers](#tiers), which has no sidebar item of its own.

**The page,** top to bottom:

- **A wave** across the top (`src/ui/components/Wave.tsx`, `src/ui/lib/wave.ts`). It's decoration that follows the data loosely: one slowly drifting line per kind of thing finished in the chosen year (the largest five). The kind decides how long the line's waves are (a movie's are long, a game's shorter, a manga's shorter again), the kind with the most stands tallest and darkest, and a year with a lot in it is livelier than a thin one. It follows the bar the pointer is on, settles from one shape into the next, stops while it's off screen and stands still under Reduce Motion. [Tiers](#tiers) has the same wave beside its title.
- **Finished by Year:** a bar for every year from the first dated finish to the last, as tall as what you finished in it. Click one to choose the year; the newest is chosen first, and a year with nothing in it can't be. Pointing at a bar, or moving to it with the keyboard, shows a small note over it: the year, how many finished, the kinds (four at most, then "2 more"), the three genres most of it shares, the average rating and how many got five stars (`StatsYear`).
- **Odds and Ends** (`statsOdds.ts`): up to eight facts, a row each: what it is, the answer, sometimes a few quieter words. A fact without enough behind it is left out. In the order of preference:
  - the usual wait after release (the middle one of release year to finish year, from 5 finishes with both), and the longest wait (5 years or more), named;
  - hours of film (the running times of finished works that have no episodes or chapters) and chapters read (finished works' totals, plus progress logged in chapters);
  - the genres you're kindest to and hardest on (3 genres with 6 ratings each, at least half a star apart);
  - who has never had under 4½ stars from you (3 ratings; the one with the most);
  - the best year (the highest average among 2 or more years with 5 ratings);
  - finished the year it came out, episodes watched, and how many you loved.
- **Finished in <year>:** the chosen year's covers on one shelf, newest month first, the ones dated only by the year last, each with its stars. When completed entries have no finish date, one quiet line under the shelf says so and links to [Roughly when?](#roughly-when): "128 finished things have no date, so the years are incomplete. Roughly when?" With nothing dated at all there are no bars and no shelf, only "None of the 129 finished things has a date yet, so there's nothing to show by year." The count uses the same rule as that page, so the two always agree.
- **A grid of blocks** in three columns (two, then one, as the window narrows), each a small heading over one short list:
  - **Ratings:** nine bars, ★ to ★★★★★, with the count and average beside the heading; the run most ratings fall in is in the accent. Shown with 10 ratings. Each bar is a link: it opens Tiers on that rating.
  - **Genres, Creators, Decades, Countries:** six rows at most, each a name, a count and a thin bar, the largest in the accent. Decades run newest first and end in "Earlier"; countries end in "Elsewhere".
  - **Status:** plain rows with no bars: Finished, In Progress (with caught up and hiatus), On Hold (with revisit), Dropped, and Waiting in the Backlog.
- **Highest Rated:** a second shelf, everything at your top rating.

**What the core sends** (`stats.ts`, `statsSections.ts`, `statsOdds.ts`): six sections (`top`, `ratings`, `creators`, `genres`, `decades`, `countries`), each a short `list` of counts, a `figure` for `top` and `ratings`, the rating `spread`, and `top`'s covers; plus the year bars and their notes, the chosen year's finishes, Odds and Ends and where things stand. A section with too little behind it is left out. Until revision 15 the page was a written portrait, sentences over rows of covers; revision 16 removed that code.

Rules the lists keep:

- **Creators** are matched by name, case and spacing aside, once per work (credited as author and artist is one). Publishers never count, whatever the case of the role. A creator counts the works you've spent time on, not the backlog. Two people credited on exactly the same works read as one: "Anthony Russo and Joe Russo".
- **Genres** group case-insensitively and show in their most common spelling. Tags aren't used: they mix themes with source bookkeeping ("series:…", "form:novel").
- **Countries** come from ISO codes ("US" → "United States"; old codes like "SU" keep their old name, "Soviet Union"). Ties sort by the name shown.

**The chosen year's finishes** come newest month first, then the ones dated only by the year ("Sometime in <year>"; see "Partial dates" under [Data model](#data-model)). A finish dated to a month goes in that month, before the month's dated days. The shelf shows them in that order.

A "finish" is an entry with a `finished_on` that was completed at least once (completed now, or completed before a reread or a later drop). The year comes from the first four characters of `finished_on`, whatever its precision. Groups include the trailing "Other", so custom kinds you haven't placed still count, and nouns ("3 podcasts") come from the kind registry.

**Provisional ratings** count in nothing rating-based unless you ask. The page offers the choice only when the library has any: a quiet line under the Ratings bars, "2 provisional ratings aren't counted. Count Them". The choice and the year are remembered while the app is open.

**Words.** The year bars' notes count the way the rest of the app does: zero to nine are words, 10 and up numerals.

**[Not built yet]** from the earlier panel plan: progress steps per week, and backlog added against finished per month.

**Undated entries.** Imported entries with no finish date count in every list, but in no year or month until they get a date. Letterboxd diary dates are real, so they do count.

**Dates in stats.** `finished_on` is already a local calendar date, so months and years are read straight from it. Event timestamps (UTC) are shown in local time.

**SQL limits.** The app and the tests use the same SQLite (macOS's, 3.51 on macOS 26), so SQL that passes the tests runs in the app. Keep to features in 3.45, the minimum the startup check allows. Stats reads every entry with its work once (one query) and does the counting in TypeScript, which keeps each rule in one readable place; the year part is plain SQL by year.

## Security, secrets, attribution and open-sourcing

The repo stays local at first, then becomes a private GitHub repo, and goes public when v1 is done. It's kept safe to publish from the first commit: keys live in the macOS Keychain, nothing personal is committed, and every data source is credited.

**The app talks only to source hosts.** Three things together make that true:

1. **One door for the network.** All requests go through `src/core/net/http.ts`, which checks every URL against the allowlist in `src/core/net/allowlist.ts`.
   - Redirects are followed by hand (`redirect: "manual"`), checking each hop, up to 5 hops.
   - A lint rule forbids `fetch` anywhere else.
   - Allowed hosts:
     - `api.themoviedb.org`, `image.tmdb.org`
     - `id.twitch.tv`, `api.igdb.com`, `images.igdb.com`, `api.twitch.tv`, `shared.fastly.steamstatic.com`, `static-cdn.jtvnw.net`
     - `api.hardcover.app`, `assets.hardcover.app`
     - `openlibrary.org`, `covers.openlibrary.org`
     - `api.mangaupdates.com`, `cdn.mangaupdates.com`
     - `musicbrainz.org`, `coverartarchive.org`
     - `archive.org` and any `*.archive.org` host (Cover Art Archive and Open Library covers both redirect through them)
     - `ws.audioscrobbler.com`
     - `lastfm.freetls.fastly.net` (Last.fm images)
     - `kitsu.app`, `kitsu.io`, `media.kitsu.app`, `media.kitsu.io`
     - `api.tvmaze.com`, `static.tvmaze.com`
2. **Strict CSP** on the window, as a `<meta>` tag in `src/ui/index.html`:
   - `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' appdata: data:; font-src 'self'; connect-src 'self' ws://localhost:* ws://127.0.0.1:*; object-src 'none'; base-uri 'none'; form-action 'none'`
   - The `ws://` entries are Electrobun's internal channel (confirmed working at M0). Only Vite's dev server relaxes the policy; release builds ship it as written.
   - The window can load nothing remote, and source HTML is never rendered.
3. **Pasted cover URLs** are the one exception. `fetchUserImage(url)` in the HTTP layer accepts any https host, but only on an explicit user action, only image content types, and with a 10 MB cap.

**Internal channel.** Electrobun carries calls between the window and the main process over a loopback port (127.0.0.1). Every message is encrypted with AES-GCM using a key unique to each window, so other apps and websites can't use it. It's the app's only listening socket, and the network can't reach it.

**Keys.** Keychain service `io.github.trisslazaj.compendium` (dev builds use `io.github.trisslazaj.compendium.dev`, so testing never touches your real keys), one account per secret:

| Account | Source | Where you get it |
|---|---|---|
| tmdb_token | TMDB | TMDB account settings, API section |
| igdb_client_id, igdb_client_secret | IGDB | An app in the Twitch developer console |
| igdb_access_token | IGDB | Fetched by the app; its expiry is stored in settings |
| hardcover_token | Hardcover | Hardcover → Account → API keys, `read:catalog` scope |
| lastfm_api_key | Last.fm | Last.fm API account page |

**How keys are stored.** Keys are written and read with macOS's `/usr/bin/security` tool. Secrets go in on stdin, never as arguments, so they never appear in process listings. The trade-off: items written by that tool can be read back by it without a prompt, so any program running as you could read them the same way. In exchange there are no "allow access" prompts after rebuilds. For personal API keys that's acceptable.

**Sources with no key.** Kitsu, TVmaze, MusicBrainz, Cover Art Archive, Open Library and MangaUpdates need no key. On first launch with zero keys, anime, manga, manhwa, manhua, light and web novels, shows (TVmaze), books and comics (Open Library) and albums are live. Movies and games find nothing until you add a TMDB or IGDB key, and the app says so where it matters (see [Sources](#sources)); Hardcover search and music browse also unlock with keys. Settings shows each source as on or off.

**Dev mode.**

- Dev builds use their own Keychain service and data folder, so testing never touches your real keys or library.
- Keys only ever come from the Keychain. No build reads env files and there are no `VITE_*` variables, so nothing secret can reach the UI bundle. (Earlier revisions planned a dev `.env` fallback, a committed `.env.example` and a token scan of the built app; none were needed.)

**.gitignore:** `.env*` (except `.env.example`), `*.db`, `covers/`, `cache/`, `exports/`, `*.zip`, `fixtures/private/`, `build/`, `dist/`, `.hutch/`, `.toolchain/`. `hutch.lock` is committed.

**Pre-commit hook (from M0).** gitleaks is a secret scanner. `.githooks/pre-commit` runs `gitleaks git --pre-commit --staged`, which blocks any commit containing something that looks like an API key or password. That matters because when the repo goes public, its whole history goes public too. `scripts/setup.sh` downloads a pinned gitleaks binary into `.toolchain/` and turns the hook on (`git config core.hooksPath .githooks`), so no Homebrew install is needed.

**Attribution.** Settings → About and `ATTRIBUTION.md` credit every source:

- **TMDB:** the TMDB logo and the Terms §3 sentence (see TMDB).
- **Last.fm:** "Powered by AudioScrobbler and Last.fm" with a link (Last.fm no longer publishes the badge), and per-album links.
- **Everyone else:** a credit line and a link for IGDB, Hardcover, Open Library, MangaUpdates (required by its usage policy), MusicBrainz, Cover Art Archive and the anime/manga source.

**License and fixtures.**

- Code is MIT.
- Test fixtures are recorded API responses trimmed to the fields the tests need, with no cover images in the repo.
- A synthetic sample COMPENDIUM and a synthetic Letterboxd export are committed for automated tests.
- Your own COMPENDIUM and exports go in the ignored `fixtures/private/`.

**README:**

Short, and led by screenshots:

- what Compendium is, in a line, and a screenshot per main screen with one line each
- download, and the one step an unsigned app needs
- which sources need your own key, and where to get it
- what it won't do (accounts, sync, a server), so nobody files issues asking for sync
- building from source; credits live in `ATTRIBUTION.md`

## Platform layer

**Electrobun (decided).** It was chosen because every line stays TypeScript; Tauri's native side is Rust, and this app would have needed about 100 hand-written lines of it. Electrobun was tested in a spike on Nov 6, 2026, with Electrobun 2.0.6 and Bun 1.4.4 on macOS 26.6:

| Check | Result |
|---|---|
| A signed .app builds and runs from /Applications without notarisation | Pass: 17 s build, ad-hoc signed, no quarantine |
| SQLite in the packaged app | Pass: system SQLite 3.51.0. FTS5 trigram (substring and accent-insensitive), JSON and math functions work; a failed transaction rolled back; WAL and foreign keys on |
| Keychain from TypeScript | Pass: written and read via `/usr/bin/security`, survived three restarts, about 50 ms |
| Covers from the data folder in the window | Pass via `appdata://covers/…`; `file://` blocked |
| Thumbnails | Pass with `sips` in the main process, and with canvas → JPEG in the window |
| Quit hook | Pass: `before-quit` held the quit, wrote a backup, then closed. Worked on SIGTERM, on a programmatic quit, and on Cmd+Q by hand |
| Network when idle | Only the internal loopback channel; no telemetry or update checks |
| Size and speed | 32 MB download, 103 MB installed. Window in about 0.15 s on a warm launch; main process about 130 MB |
| Cmd+K / Cmd+1–6 | Cmd+1 didn't reach the page without a menu item, so these shortcuts become menu items |
| File dialog, Reveal in Finder | Not exercised. The APIs exist (`Utils.openFileDialog`, `Utils.showItemInFolder`); check at M0 |

**How the code is split.**

- **`src/bun/index.ts`:** startup. It opens the database, runs migrations, sets the app menu, creates the window, registers the RPC handlers and sets up the `before-quit` backup.
- **`src/core/`:** all logic, as plain TypeScript running in Bun. It takes its dependencies (database, HTTP, Keychain, clock, data folder) as parameters, so tests can pass fakes where needed.
- **`src/shared/rpc.ts`:** the RPC schema, the one list of calls the UI can make, typed on both sides.
- **`src/ui/`:** React in the window. Every RPC call is wrapped in TanStack Query.

**Electrobun APIs used:**

- `BrowserWindow` and `BrowserView.defineRPC`
- `ApplicationMenu`
- `Utils.openFileDialog`, `Utils.showItemInFolder`, `Utils.paths` and `Utils.quit`
- the `before-quit` event
- the `appdata://` scheme, enabled with `allowedProtocols: { appData: true }`

**Toolchain.**

- **Hutch:** Electrobun 2.x is installed through Blackboard's toolchain manager, Hutch, not npm.
  - Hutch pins Electrobun, Bun and the SDK in `hutch.config.ts` and `hutch.lock`, and manages packages.
  - It never runs package install scripts.
- **Everything stays inside the repo folder.**
  - `scripts/setup.sh` installs the pinned Hutch and gitleaks into `.toolchain/` (git-ignored), with `HUTCH_HOME` pointing there and `--no-modify-path`, so no shell profile or home-folder file is touched.
  - The committed `./hutch` wrapper sets `HUTCH_HOME` and runs it. The spike confirmed this setup leaves nothing in the home folder.
  - Outside the repo, only the app itself writes anything: its data folder, its Keychain entries, and the .app once installed in /Applications.
  - A fresh clone needs only `scripts/setup.sh`, then `./hutch run build`.
- **Commands:**
  - `./hutch run dev`: dev build with reload
  - `./hutch run dev:hmr`: Vite hot reload
  - `./hutch run build`: stable .app in `build/stable-macos-arm64/`
  - `./hutch run package`: the stable .app zipped into `artifacts/` for sharing, unsigned (see [Moving to a new Mac](#moving-to-a-new-mac); not run yet)
  - `./hutch run test` (or `./hutch test`): the tests
  - `./hutch run typecheck`, `./hutch run seed` (dev library from your note or the synthetic sample), `./hutch run preview` (the browser preview)

**Known issues and risks.**

- **Young and fast-moving.** v1 came out in Feb 2026, and 2.x arrived with a new distribution model by November. Versions stay pinned, and upgrades are deliberate.
- **First launch after install** unpacks the app (about 4 s) and leaves an invisible helper process running until logout. Later launches are clean.
- **Test runtime:** confirmed at M0: `./hutch test` runs on the app's pinned Bun (1.4.4), with the same macOS SQLite as the app.

**Fallback.** If Electrobun stops working, `src/core` and `src/ui` move to another shell unchanged. Only `src/bun/index.ts`, the RPC wiring and the Keychain and file-dialog calls would change. The next choice would be Tauri with only its generated Rust, accepting its compromises: no multi-call transactions, and a broad HTTP scope for pasted covers.

## Repo layout and core API

The tree, drawn for revision 7 and kept roughly current since (`src/` is the real list):

```
compendium/
├─ electrobun.config.ts            # app name, identifier, views, build settings
├─ hutch.config.ts                 # pinned Electrobun version, ./hutch run scripts
├─ hutch.lock
├─ hutch                           # wrapper: runs the repo-local Hutch from .toolchain/
├─ scripts/setup.sh                # installs Hutch and gitleaks into .toolchain/, enables the git hook
├─ scripts/package.sh              # ./hutch run package: release build zipped into artifacts/ (not run yet)
├─ scripts/seed-dev.ts             # ./hutch run seed: fills the dev library
├─ vite.config.ts                  # builds the UI into the app's views
├─ src/
│  ├─ bun/index.ts                 # main-process startup: data folder per channel, DB, migrations, Keychain service, menu, window, RPC, backups
│  ├─ shared/                      # used by both sides: plain data and functions
│  │  ├─ rpc.ts                    # the RPC schema (CoreApi) and every type that crosses it
│  │  ├─ kinds.ts                  # the kind registry: built-ins plus custom kinds
│  │  ├─ dates.ts                  # partial dates: check, order, format, parse what was typed
│  │  └─ board.ts contents.ts      # the board's types and the rules of a plan; numbered chapter and episode lists
│  ├─ core/                        # runs in Bun
│  │  ├─ app.ts                    # createCore: implements CoreApi, registered as RPC handlers
│  │  ├─ db/                       # open, transaction helper, migration runner (foreign-keys-off rebuilds), time, ULIDs
│  │  │  └─ migrations/            # 001_init 002_defaults 003_work_details 004_open_kinds 005_tier_rank 006_commonplace 007_clip_relations 008_intent 009_paths 010_board 011_queue_to_board 012_board_sides 013_stacks
│  │  ├─ works.ts entries.ts       # works and overrides; entries, events, automatic dates, tier ranks
│  │  ├─ library.ts                # library cards, medium groups with "Other", tiers, moveInTier
│  │  ├─ home.ts                   # Now's lists (Continue, Lately, Up Next) and the paged Diary
│  │  ├─ board.ts                  # the Backlog's board: read, change, and carry an old queue over
│  │  ├─ intent.ts                 # changeIntent: on or off the plan, reasons, replies and "This led me to…"
│  │  ├─ stats.ts                  # Stats: getStats and the year part (statsSections.ts: the lists; statsOdds.ts: Odds and Ends)
│  │  ├─ relations.ts              # series, links, link suggestions, "more from"
│  │  ├─ series.ts                 # series as piles: which one a work is drawn with, and changing them
│  │  ├─ roughlyWhen.ts            # undated finished entries and rough dates
│  │  ├─ kinds.ts customKinds.ts   # zod vocabulary; custom kinds stored, saved, adopted
│  │  ├─ settings.ts               # settings schemas and the Settings editors' checks
│  │  ├─ presets.ts                # Plain and The original, offer and apply
│  │  ├─ keyNeeds.ts               # which kinds only keyed sources can find
│  │  ├─ sources/                  # types registry catalog service store tmdb igdb hardcover openlibrary
│  │  │                            # kitsu tvmaze mangaupdates musicbrainz lastfm
│  │  ├─ net/                      # http.ts allowlist.ts ratelimit.ts images.ts sourceFetch.ts
│  │  ├─ covers.ts                 # download, sips thumbnail, colour, missing thumbnails, cover refill
│  │  ├─ import/                   # compendium.ts letterboxd.ts backloggd.ts match.ts csv.ts service.ts seed.ts
│  │  ├─ export/compendium.ts      # COMPENDIUM.md and entries.csv
│  │  ├─ backup.ts                 # JSON backups, Export Everything, restore
│  │  ├─ clips.ts imageHeader.ts   # the Commonplace's notes (clips), their relations, the list and the map; a picture's type and size from its bytes
│  │  ├─ zip.ts                    # streaming ZIP writer and reader (no ZIP64)
│  │  └─ secrets.ts                # Keychain via /usr/bin/security
│  ├─ ui/                          # runs in the window
│  │  ├─ index.html                # CSP meta tag
│  │  ├─ theme.css                 # design tokens (@theme); collection.css and folio.css (the redesigned screens) beside it
│  │  ├─ rpc.ts                    # typed RPC client
│  │  ├─ router.tsx                # routes; nav.ts, state.tsx, queryClient.ts beside it
│  │  ├─ routes/                   # Home (Now) Library Backlog Tiers Commonplace Browse Pick Stats Review Import Settings Diary RoughlyWhen Work Catalogue
│  │  │  ├─ settings/              # one file per Settings section: Appearance Sources TierLabels Kinds Groups Prefixes Aliases StartAgain Data
│  │  │  └─ work/                  # the work page's parts: Layout Hero EntryRow ProgressStepper Journal Sections Related SeriesDialog History AddRow
│  │  ├─ components/               # Cover CoverCard Palette QuickLook RatingPicker Welcome KeyHint FindOnSources WorkForm Dialog Backdrop Bookmark Intent Thread Dice Wave …
│  │  ├─ lib/                      # keys, selection, motion, formatting, kinds, restore, mutations, clips (query keys)
│  │  ├─ preview.ts                # where the browser preview's core listens (PREVIEW_CORE_PORT)
│  │  └─ main.tsx
│  └─ preview/                     # dev-only browser preview: real core, fixtures, RPC over a local WebSocket
├─ fixtures/                       # trimmed API responses per source; a synthetic COMPENDIUM sample
│  └─ private/                     # git-ignored: your real note and exports
├─ tests/
├─ .githooks/pre-commit            # gitleaks
├─ ATTRIBUTION.md                  # every data source and what its terms ask for
├─ DESIGN.md · PRODUCT.md          # the current design direction and product principles, a paragraph each
├─ docs/SPEC.md                    # this document
├─ docs/design/                    # UI reference: clickable mock and tokens (not app code)
├─ assets/icon/                    # app icon: SVG sources, Icon Composer layers, generated AppIcon.iconset
└─ README.md
```


### Testing

- **Same stack as the app:** `./hutch run test` runs `bun test` on the same Bun and the same macOS SQLite as the app, with the same migrations and SQL. There is no separate test database driver.
- **Network:** each source adapter is tested against recorded fixtures through a fake `fetch`.
- **Keychain:** a fake in unit tests; one opt-in test uses a throwaway Keychain entry.
- **Thumbnails:** `sips` runs in tests too, since it's the same Mac.
- **UI:** checked in the browser preview; component tests are optional.
- **Done-when checks** are split into automated checks and a short manual acceptance list (things only you can do: real keys, Keychain Access, your private files).

**Core API.** These are the calls the UI makes, over typed RPC. `src/shared/rpc.ts` (`CoreApi`) is the real list; `src/core/app.ts` implements it. Each call takes one params object and returns a promise. Expected failures come back as `{ ok: false, error }` with a readable sentence; anything else is a bug and throws. RPC calls are request and response, so search is one call per source rather than a stream. The UI fans out one `searchSource` per enabled source, and each result group appears as it arrives. Abridged:

```ts
// App and keys
getAppInfo() · getSources() · saveKey({ account, value }) · removeKey({ account }) · testSource({ sourceId })
openKeyPage({ sourceId }) · openSourcePage({ workId }) · revealInFinder({ target: 'dataFolder' | 'backupFolder' })
keyNeeds(): KeyNeed[]                                   // kinds only keyed sources search, and whether the key is missing

// Settings, kinds and presets
getSettings() · chooseBackupFolder()
listKinds(): { kinds: KindInfo[]; custom: CustomKind[]; works: Record<Kind, number> }
saveCustomKinds({ kinds })                              // refuses to remove a kind your works still use
getPresets(): { presets; chosen: string | null; offer: boolean } · applyPreset({ presetId })
saveTiers({ tiers }) · saveMediumGroups({ groups }) · getAliases() · saveAliases({ aliases }) · savePalettePrefixes({ prefixes })

// Library
getLibraryMeta(): { groups (with "Other"); tiers; kinds: KindInfo[]; prefixes }
listLibrary({ status, group?, kind?, q?, sort }) · getWork({ workId }) · getHome()   // Now
getBackdrop() · setBackdrop({ show }) · pickBackdrop()   // the picture behind Now (src/core/backdrop.ts)
addManual({ work, status, cover? }) · updateWork({ workId, patch, cover? }) · pickImageFile()
updateEntry({ entryId, patch })                         // writes events in the same transaction
bumpProgress({ entryId, delta: 1 | 0.5 }) · startReread({ entryId }) · deleteEntry({ entryId })
tiers({ lovedOnly }) · moveInTier({ entryId, beforeId })  // your order inside a tier row
getBoard({}): BoardView
changeBoard({ put, drop })                              // the Backlog's board: only what changed (src/core/board.ts)
changeStack({ action: 'stack', workIds, into } | { action: 'rename', seriesId, name } | { action: 'leave', seriesId, workId }
          | { action: 'apart' | 'sets', seriesId } | { action: 'undo', undo })   // the piles in Saved (src/core/series.ts)
changeIntent({ action: 'plan', workId, on } | { action: 'reason', workId, body }
           | { action: 'lead', from, workId, body } | { action: 'reply', from, body, workId? })   // on or off the plan, and reasons; the thread reader's two directed links (src/core/intent.ts)
getContents({ workId, season }): { n; title }[]          // named chapters or episodes for the bookmark; [] when there are none
pick({ from, pool?, group?, genre?, length?, yearFrom?, yearTo?, seen?, prefer? }): PickView   // src/core/pick.ts; pool: 'queue' | 'saved' | 'all'

// Search, browse and sources
searchPlan({ scope }) · searchLibrary({ q }) · searchSource({ source, q, kinds, requestId })
cancel({ requestId })                                   // aborts fetches, drops queued limiter jobs
cacheImage({ url }) · previewHit(hitRef) · addFromHit({ ...hitRef, status, rating? })
seriesCounts({ hits, requestId }): Record<"source:id", number>   // how many are in each title's series; 0 for none
openSeries(hitRef): { name, titles } · addFromSeries({ of, sourceIds })
rematchWork({ workId, ...hitRef })                      // points the work at a source title; the entry stays
browseOptions({ group }) · browse({ ...query, requestId })

// Work relations (src/core/relations.ts)
getWorkRelations({ workId }): { series; moreFrom; links; suggestions }
getMoreFrom({ creators, excludeWorkId? })               // the catalogue page, matched by creator names
confirmLinkSuggestion(key) · dismissLinkSuggestion(key) · unlinkWorks({ workId, otherWorkId, relation })
listSeries() · addToSeries({ workId, series: { id } | { name }, position }) · removeFromSeries({ workId, seriesId })
addWorkToLibrary({ workId, status })                    // a stored work you opened, such as a linked one

// Import and review
pickImportFile({ origin }) · startImport({ origin, text? | path? }) · getImportSession({ sessionId }) · listImportSessions()
resolveImportItem({ itemId, choice }) · commitImport({ sessionId })
listReview() · decideReviewItem({ itemId, choice }) · rematchReview({ itemIds? })

// Export, backup and restore
exportCompendium() · backupNow() · listBackups()
pickExportFolder() · exportEverything({ folder }): { path; covers; images; missing }
pickRestoreFile() · restoreBackup({ path }): { coversDownloading? }   // a .json backup or an export .zip

// Stats, diary, rough dates
getStats({ year, includeProvisional }) · getDiary({ before, group }): { days; next }
listRoughlyWhen() · setRoughDate({ entryId, finishedOn })   // "2019", "2019-03", "2019-03-04" or null

// The Commonplace's notes (src/core/clips.ts); ClipView in src/shared/rpc.ts
listClips({ before?, limit?, workId?, query? }): { items; next }   // the list, newest first, entries' notes and whys included
clipsForWork({ workId })
createClip({ body, image?, workIds, relatedIds? }) · updateClip({ id, body?, workIds?, image?, removeImage?, relatedIds? })   // image: { data }, base64 or a data: URL
relateClips({ a, b }) · unrelateClips({ a, b })            // a pair of list item ids, no direction; twice is once
getClipMap(): { notes; relations; trails; reasonIds }      // the map: every list item (each with its related notes) and each pair once; trails are the directed pairs, [from, to]
deleteClip({ id }): { undo } · undoDeleteClip({ token })    // the last delete only
openClipLink({ id, url })                                  // only a link that's in that note's words (src/shared/links.ts)

// Commands in the ⌘K palette (src/core/command.ts)
planCommand({ text, kinds, pick?, titleEnd?, note? }): { candidates; search; target; preview; effect; titleEnd; next; problem; ghost }   // a dry run: writes nothing
runCommand({ text, kinds, pick?, titleEnd?, note?, expect, image? }): { message; undo; open }   // plans again; runs only if the preview is still `expect`
// note: { body, workIds, picture, mention? }; a note's picture (image: { data }) comes only with runCommand
undoCommand({ token })                                  // the last command only
```

Not in the API yet: `refreshWork` (refresh metadata) **[Not built yet]**. Earlier drafts' `createSeries` and `setSeriesMembers` became `addToSeries` and `removeFromSeries`, and `confirmLink` / `dismissLink` became `confirmLinkSuggestion` / `dismissLinkSuggestion`.

## Build order

Eight milestones, each one usable on its own. The app replaces Apple Notes at M3, and Browse comes last because it's the least essential. M0 and M1 were discussed in detail before they were built; from then on milestones were built straight through and reviewed at the end. Each stops when its done-when checks pass.

1. **M0, scaffold and foundations.**
   - **Build:**
     - The Electrobun project, pinned through Hutch, with React 19 + TypeScript + Vite + Tailwind v4 + TanStack Query and Router in the window.
     - The typed RPC skeleton (`src/shared/rpc.ts`).
     - The database: opened with WAL, foreign keys and a busy timeout, plus the SQLite version check, the migration runner, `001_init.sql`, `002_defaults.sql` and pre-migration snapshots.
     - The Keychain module and a Settings page with key fields.
     - The app menu: app, Edit, View with ⌘K and ⌘1–6, and Window.
     - The CSP and the HTTP allowlist skeleton.
     - Separate dev and stable data folders.
     - `.gitignore`, the gitleaks hook, and this spec in `docs/`.
     - The browser preview skeleton.
   - **Automated checks:**
     - Typecheck and `./hutch run test` pass.
     - The migrations apply.
     - The FTS triggers keep search in sync.
     - The transaction helper rolls back on error.
     - The SQLite version check works.
     - `./hutch run build` produces a .app.
   - **Manual checks:**
     - The app opens, and `compendium.db` exists in the dev folder with the full schema.
     - A key saved in Settings survives a restart and shows up in Keychain Access.
     - ⌘1–6 switch views, and ⌘K opens a placeholder palette.
     - The file dialog and Reveal in Finder work from Settings.
2. **M1, library without APIs.**
   - **Build:**
     - Manual add, with a local file or a pasted cover URL (`fetchUserImage`).
     - The cover pipeline: full size, `sips` JPEG thumbnail, colour.
     - The virtualized Library grid and list, tabs, chips, sort and the `/` filter.
     - The detail page and entry panel: rating picker with tier checks, progress stepper with season rollover, rereads, edit and delete.
     - The Tiers view, event writes and the history timeline.
     - A dev-only seed (`./hutch run seed`) that fills the dev library from your real note in `fixtures/private/` (or a synthetic sample), with placeholder covers until the sources arrive in M2 and M3.
   - **Done when:**
     - You can add Berserk by hand with a pasted cover URL, rate it ★★★★★, and see it in the Manga & Anime row of the top tier.
     - +1 writes a progress event.
     - Covered by automated tests and checked in the preview, then by you in the app.
3. **M2, first sources and the palette.**
   - **Build:**
     - TMDB, IGDB and Kitsu (decision 2).
     - The rate limiter, `api_cache`, the image cache and throttle handling.
     - Cmd+K with results mode.
     - Detail pages for hits.
     - The TMDB attribution stub.
   - **Done when:**
     - Cmd+K → "vinland" shows hits with covers.
     - `b` adds one to the backlog.
     - The card still renders with Wi-Fi off.
     - Fixture tests pass for all three adapters.
4. **M3, COMPENDIUM in and out.**
   - **Build:**
     - Hardcover, Open Library and MangaUpdates, moved here so books, comics and web novels import with covers and metadata.
     - The parser, built against your real note, plus the matcher, review queue and commit.
     - COMPENDIUM export and the round-trip test.
     - JSON backups, migration snapshots, restore, "Export everything" and the first-launch "Start fresh / Restore" screen (built as the welcome on an empty Home), moved here because from now on the DB is your only copy, and a backup you can't restore isn't a backup.
   - **Done when:**
     - The synthetic sample passes every parser rule.
     - The round-trip test passes.
     - Your real note imports with every line resolved, skipped or deliberately left pending (checked with you).
     - A backup and an export are written, and restoring each into a fresh database gives identical Library and Tiers views.
     - This is when Apple Notes retires.
5. **M4, remaining sources and imports.**
   - **Build:** MusicBrainz + Cover Art Archive, the Letterboxd importer, the Backloggd paste importer, rematch, and series editing.
   - **Done when:**
     - The synthetic Letterboxd sample imports correctly.
     - Your real export puts Blade Runner 2049 at ★★★★★ under Movies.
     - Yeezus adds with its cover.
     - Shadow Slave either matches or drops to manual entry with its title prefilled.
6. **M5, stats.**
   - **Build:** all eight panels.
   - **Done when:**
     - Every panel's queries have tests against a seeded database.
     - The ★ vs ♥ panel lists exactly the seeded mismatches.
7. **M6, browse.**
   - **Build:** Browse pages for every medium group with a source × sort table, plus Last.fm tags for music.
   - **Done when:**
     - Browse → Manga & Anime → Trending → a genre returns 30 results with in-library badges.
     - "More" loads the next 30.
8. **M7, finish.**
   - **Build:** CSV export, the About screen and attribution, the README and the signed build. (The app icon is done: the doorway, in `assets/icon/`.)
   - **Done when:**
     - The build from `./hutch run build` runs from /Applications.
     - Moving to a new Mac works end to end, rehearsed in a fresh macOS user account: clone, `scripts/setup.sh`, build, restore an export.
     - It's for your own machine, so ad-hoc signing (or a stable self-signed identity) is enough; no notarisation.

## Open decisions

| # | Decision | Status | Needed before |
|---|---|---|---|
| 1 | **Platform:** Electrobun, so all code is TypeScript (spike passed). Fallback: Tauri with only generated Rust | Decided | — |
| 2 | **Anime/manga source:** Kitsu (keyless JSON:API) for anime, manga, manhwa, manhua and light novels; MangaUpdates as fallback and for web novels. TVmaze (keyless, CC BY-SA, credited on the work page) covers shows until a TMDB key is added | Decided | — |
| 3 | COMPENDIUM export keeps as much as possible: visible markers plus a hidden metadata comment per line. Still to confirm from the real note: how ♥ appears in it today | Decided | M3 |
| 4 | Light and web novels share one group, "Light & Web Novels" (renamable in settings) | Decided | — |
| 5 | One entry and one rating per work; rereads tracked with `times_completed`; parts a source lists as one work (Chainsaw Man Part 1/2) stay one work | Decided | — |
| 6 | App identifier `io.github.trisslazaj.compendium`, from the repo owner's GitHub name | Decided | — |
| 7 | **Visual design direction:** clean and Mac-native; reference and proposed spec changes in `docs/design/README.md` | Decided (every proposal in `docs/design/README.md` adopted by revision 16) | M1 (UI build) |
| 8 | Mac only for v1 | Decided | — |
| 9 | Music: albums only | Decided | — |
| 10 | **API keys when moving Macs:** re-enter them (default), or include them in "Export everything" encrypted with a password (not built) | Default: re-enter | M3 |
| 11 | Repo: local first, then a private GitHub repo, public at v1 | Decided | — |
| 12 | Nothing outside the repo folder except the app's own data folder, Keychain entries and the installed .app | Decided | — |
| 13 | **Who it's for:** anyone who clones the repo, out of the box: presets on first run, custom kinds, and labels, groups, abbreviations and prefixes edited in Settings. Still no accounts, server, social features or scraping, and everyone brings their own keys | Decided | — |
| 14 | **Sharing builds:** `./hutch run package` makes an unsigned, un-notarised ZIP, and whoever downloads it clears the quarantine flag once (no notarisation, as M7 already settled). Each copy uses its owner's own keys (Hardcover's PATs are meant for tools you run yourself, which still fits) | Decided (script not run yet) | — |
| 15 | **Dev and stable builds** keep separate data folders and Keychain entries; a library moves between them with Export Everything and restore | Decided | — |

## Changes from the Nov 5 draft

**Platform (revision 4: Electrobun)**
- **Shell:** Tauri was replaced by Electrobun after a spike, so the whole codebase is TypeScript. That removed every Tauri workaround from revision 2: the one-connection pool for tauri-plugin-sql, the `fetch_image` command, the keyring crate, capability files, the asset protocol and persisted folder scopes.
- **Database:** `bun:sqlite` on macOS's SQLite (3.51). Transactions are real, and the tests run on the same library as the app.
- **Thumbnails:** JPEG via `sips`, not WebP. WebKit can't encode WebP; it silently writes PNG (tested on macOS 26.6).
- **Migrations:** run by TypeScript from `src/core/db/migrations/`. `PRAGMA foreign_keys` is set when the connection opens.
- **Backups:** on daily first launch, after imports, on quit (Electrobun's `before-quit`) and on demand.
- **Security:** one HTTP module with the allowlist and hop-by-hop redirect checks, a strict CSP, a user-initiated exception for pasted cover URLs, and Electrobun's encrypted internal channel.
- **Shortcuts:** ⌘K and ⌘1–6 live in the app menu.
- **Dev mode:** dev builds get their own data folder. Dev keys come from `.env.development.local`, read only in dev.
- **Versions:** Tailwind v4 tokens live in CSS `@theme`.
- **Preview:** a dev-only browser preview runs the real core against fixtures.
- **Toolchain (revision 5):** Hutch and gitleaks install into the repo's `.toolchain/` through `scripts/setup.sh`; nothing is installed globally.
- **New Mac (revision 5):** "Export everything" ZIP, a first-launch restore screen, and restore moved from M7 to M3.

**Data model**
- **IDs:** TMDB IDs are namespaced (movie and TV IDs collide).
- **Full-text search:** FTS is now a standalone trigram table with sync triggers; the old one never filled and indexed JSON keys.
- **Events:** types for every tracked field, JSON values, and an `origin` column. Entries got an `origin` column too.
- **Entries:** exactly one per work; rereads are tracked with `times_completed` and a "Start reread" action. Labels and multiple entries per work were removed.
- **New works columns:** `cover_url`, `season_episodes`, `country` and `overrides`.
- **New tables:**
  - `work_ids` (cross-source identity)
  - `link_suggestions` (dismissals are remembered)
  - `img_cache` (LRU by SQL)
  - `import_sessions`, plus `import_items.resolution` and `line_no`
- **Series:** gained a source and source ID, and names no longer have to be unique.
- **Indexes:** on events by entry, entries by update time, and works by kind.
- **Rules defined:** local vs UTC dates, one timestamp format, garbage collection, and deletion.

**Ratings and kinds**
- **Light & Web Novels:** now their own medium group, with a defined way of tagging works with a kind (overrides, import tokens, source signals, heuristic).
- **Provisional:** "unfinished" is now defined. Dropped ratings are final by default.
- **Rating input:** edge cases defined; a click on the first star's left half gives ★.
- **Tier arithmetic:** fixed to 2 × ★ + ½.

**Sources**
- **AniList:** dropped. Its terms now ban list and tracker apps, including use of media data (decision 2).
- **TMDB:** 6-month cache limit and the exact attribution sentence; covers at w342 for the grid.
- **IGDB:** covers at `t_cover_big_2x` (`t_thumb` is a 90 px square); 8 requests in flight; filtered by `game_type`.
- **Hardcover:**
  - scoped tokens with an expiry
  - burst 10, 60/min, 5,000/day
  - series order from `book_series`
  - `cached_tags` and `book_category_id` for kind
  - images from `assets.hardcover.app`
- **Open Library:** a User-Agent with contact info; browse via search with sorting (the subjects API can't sort); `?default=false` on covers.
- **MangaUpdates:**
  - confirmed field types
  - re-ranking on the client
  - Shadow Slave likely absent
  - small covers
  - 412 treated as throttling
- **MusicBrainz:** albums only; `status:official`; the artist-credit name; 503 treated as throttling.
- **Last.fm:** artwork can't be used, so browse covers come from Cover Art Archive. The AudioScrobbler badge and album links are required.
- **Throttle handling:** extended to 503, 412 and Last.fm error 29. The limiter can be cancelled, has priorities and can cap requests in flight.

**Import and export**
- **COMPENDIUM parser:**
  - tolerates Apple Notes plain text and Markdown export
  - normalises the text first
  - defines line precedence
  - builds headers from `medium_groups`
  - fixed the "own", multi-title and parenthetical-year heuristics
  - lossless export: visible markers plus a hidden metadata comment per line
- **Round-trip test:** now deterministic, with a fake matcher, and compares every entry field.
- **Letterboxd:**
  - more file types accepted, and `deleted/` and `orphaned/` skipped
  - diary joined by Name + Year
  - TV fallback
  - diary dates kept (this resolves a contradiction in the draft)
- **Backloggd:** confirmed to have no export. Pasting is now per-status batches; Retired maps to completed; 10-point ratings are accepted.
- **Review queue:**
  - keys work because fields are read-only until edited
  - partial commits are allowed
  - duplicate lines are merged
  - Update never touches note or why
- **Backups:** a version header, `cover_url`, manual covers, restore that keeps the old DB, and migration snapshots.

**Screens**
- **Keyboard:** single-letter keys are ignored in text fields; the palette has a results mode; +0.5 is `.`; Esc has a defined order.
- **Palette:** prefixes for manhua (`mu:`) and comic (`co:`); longest prefix wins; existing entries are updated, not duplicated.
- **Detail page:** works for hits not yet in the library; added edit, rematch and delete.
- **Browse:** takes several kinds, with a source × sort table, a cursor across source pages, and lazy release-group resolution for music.
- **Stats:** group mapping from settings, a provisional parameter, and defined "progress step" and "undated" rules.

**Milestones**
- **Moved earlier:**
  - Hardcover, Open Library and MangaUpdates moved from M4 to M3.
  - JSON backups moved from M7 to M3.
  - gitleaks and `.gitignore` moved from M7 to M0.
  - Pasted-cover downloads and thumbnails moved into M1.
- **Checks:** done-when split into automated checks and manual acceptance; synthetic fixtures added.
