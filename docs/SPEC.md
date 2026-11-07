# Compendium — Spec

Revision 6 · Nov 6, 2026 · trisslazaj · v1 first state built

Revision 2 folds in a research pass over the Nov 5 draft. Tauri plugin source was read, keyless APIs were called live, image encoding was tested in a real WebKit view on the target Mac, and the whole spec was reviewed for gaps. **Items marked [Open] are undecided.** See [Open decisions](#open-decisions). [Changes from the Nov 5 draft](#changes-from-the-nov-5-draft) lists what moved and why. Revision 3 records the decisions made after that review: the app identifier, one group for light and web novels, one entry per work, a lossless COMPENDIUM export, and the native-layer language constraint. Revision 4 replaces Tauri with Electrobun, so the whole app is TypeScript, after a hands-on test; see [Platform layer](#platform-layer). Revision 5 keeps the toolchain inside the repo folder, makes the repo private until v1, and adds moving to a new Mac (see [Moving to a new Mac](#moving-to-a-new-mac)). Revision 6 settles the visual direction (decision 7): clean and Mac-native, with a clickable reference in `docs/design/`, and the doorway app icon in `assets/icon/`.

## Overview

Compendium is a native desktop app on your Mac that folds your Apple Notes COMPENDIUM, Letterboxd and Backloggd into one library. It covers manga, manhwa, manhua, light novels, web novels, anime, shows, movies, books, comics, games and albums. Every title is searchable with covers and metadata, whether or not it's in your library, and ratings use the ★/♥ scheme you already have.

**The name.** Compendium, after the Apple Notes list it grows out of. The repo, binary and app are all `compendium`. In this spec, COMPENDIUM in capitals still means the old text format used for import and export.

## Goals

- One library for every medium, with covers: the COMPENDIUM and two websites become one app.
- Your ratings stay yours: half-star tiers with your labels, ♥ as its own axis, ranked within a medium, not across media.
- Adding anything takes a few keystrokes: Cmd+K, type, Enter.
- Progress is tracked in each medium's own unit: chapter, episode, volume, season.
- You can browse titles you haven't touched and send them to the backlog.
- Stats the text note can't give you.
- Data lives on your machine. The repo can go public with zero secrets in it.

## Non-goals

- No accounts, social features, sync server or website.
- No automatic new-chapter detection, since that means scraping.
- No scraping of any site, including your own profiles.
- No mobile app and no AI features.
- No support for other people beyond "bring your own API keys".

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
| Routing | TanStack Router | Typed routes for Library, Tiers, Browse, Stats, Import, Settings, Work |
| Lists | @tanstack/react-virtual | Library grid and list are virtualized; the library can reach thousands of entries |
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
- `exports/`
- `snapshots/`: automatic DB copies taken before migrations

The window reads these files through Electrobun's `appdata://` scheme (for example `appdata://covers/thumb/{id}.jpg`), which serves only this folder; `file://` URLs are blocked. Nothing is written inside the repo folder.

**Dev builds never touch your real library.** Dev builds run on the `dev` channel, which gets its own folder (`…/dev/`) with its own database, covers and exports (confirmed at M0: `…/io.github.trisslazaj.compendium/dev/`).

**SQLite check.** The app checks at startup for SQLite 3.45 or newer with FTS5; the trigram tokenizer's accent folding needs 3.45. macOS 26 ships 3.51.

**Browser preview (dev only).** `./hutch run preview` runs the UI in a normal browser, so an agent driving a browser can check screens:

- Vite serves the UI.
- A Bun script runs the same `src/core` with a seeded in-memory database, and recorded fixtures instead of the network.
- The two talk over a dev-only local WebSocket that mimics the app's RPC.

It is never shipped.

**Look (decision 7, decided).** Clean and Mac-native, like Music, Books and Photos: dark graphite (never pure black), one warm accent, and the covers carry all the colour. A work's `cover_color` tints the top of its detail page and its selection glow. Dark by default, light available. The tokens, components, motion and a clickable mock are in [docs/design/README.md](design/README.md); see also [Design brief](#design-brief).

**Target.** v1 builds for macOS on Apple Silicon only. Electrobun also builds for Windows and Linux, but those are not designed for now.

The only traffic that leaves your Mac is source lookups over HTTP, each through its rate limiter, plus one cover download when you paste a cover URL yourself.

## Design brief

This section is for anyone proposing UI or visual design. Everything outside it is behaviour, and the design must support that behaviour. How it looks is set by the reference in [docs/design/README.md](design/README.md), which also lists the changes the mock proposes to this spec (a Home view, Quick Look, Stats as a year in covers, and a few smaller ones). They are not adopted until this spec says so.

**Character.** A personal library that reads as a wall of covers. It is keyboard-first: every action has a key, and the mouse is optional. It's for one person, so there is no onboarding funnel, no social chrome and no engagement patterns. Browse is a search tool, not a feed: it has no infinite scroll.

**Screens.**

- **Shell:** a left sidebar with six views (Library, Tiers, Browse, Stats, Import, Settings). The Cmd+K palette and a quiet status line for rate limiting and offline state work from every view.
- **Library:** status tabs with counts, medium chips, and a kind dropdown. The grid has 150 px cards at 2:3 (albums 1:1), and there is a list/table toggle.
- **Tiers:** one section per half-star tier with its label. Inside each, one row per medium group. A final Unrated section.
- **Cmd+K palette:** two result groups, "In your library" and "Add". It shows the current scope, has a results mode for single-letter actions, and always ends with an "Add manually" row.
- **Work detail:** a large cover and metadata. The entry panel holds status, progress stepper, rating with label, ♥, provisional, the "why" field, note, owned and dates. A "Start reread" action for completed entries. Below come the related strip and a history timeline. The page exists both for works in your library and for search hits that aren't.
- **Browse:** medium group, sort, filters, 30 results, and a "More" button.
- **Stats:** one scrolling page of eight panels.
- **Import:** pick a source, then a review queue showing one item at a time: the raw line, its editable parsed fields, five candidate covers, and a progress bar. Ends with a commit summary.
- **Settings:** API keys, each with a Test button and an on/off state per source. Data and backup folders, tier labels, medium groups, aliases and theme.
- **About:** attribution for every source.

**States to design.**

- First launch, with an empty library and zero API keys (some sources live, some locked).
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
- Focus: a visible focus ring on cards and fields, and a visibly different results mode in the palette.

**Fixed constraints.**

- Card sizes and ratios as above, with titles at most 2 lines.
- Covers render only from local files.
- No modals for routine events.
- The TMDB logo and attribution sentence, and the Last.fm AudioScrobbler badge, must appear somewhere sensible (About plus the relevant detail pages).

## Data model

The schema splits the catalog (`works`, titles that exist in the world) from your library (`entries`, your relationship to a title). That split makes browsing possible: a work can be cached and shown without being in your library.

Connection settings are set when the connection opens, never in a migration: foreign keys ON, WAL journal, 5 s busy timeout. The migration runner creates `schema_version` itself.

Migration `001_init.sql`:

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

-- Named series and franchises: Red Rising, Cosmere, JJBA. From Hardcover, or made by you.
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

Migration `002_defaults.sql` seeds these settings with `INSERT OR IGNORE`: `tiers`, `medium_groups`, `aliases`, `palette_prefixes` and `theme`.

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
- **Garbage collection** runs on startup. It deletes a work only when no entry, series membership or confirmed link points at it, and `COALESCE(fetched_at, created_at)` is more than 30 days old.
- **IDs and formats:**
  - IDs are ULIDs.
  - Timestamps are ISO 8601 UTC in exactly one format, `2026-11-06T12:00:00.000Z`, produced by one helper; never SQLite's `datetime('now')`.
  - Date columns (`started_on`, `finished_on`) are local calendar dates.
  - Every JSON column is validated with zod on read.

## Rating system

A rating is stored as an integer from 2 to 10, counting half-stars, and ♥ is a separate boolean. ★ is how good the work is; ♥ is how much you loved it. Neither one affects the other.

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

The labels live in `settings` under the key `tiers` as JSON, so you can reword them without a migration.

**Ranked within a medium.** The Tiers view never mixes media in one row. Each tier is split into medium groups, in this order:

| Group | Kinds |
|---|---|
| Manga & Anime | anime, manga, manhwa, manhua |
| Light & Web Novels | light_novel, web_novel |
| Books | book, comic |
| Shows | show |
| Movies | movie |
| Games | game |
| Music | album |

The mapping is stored in `settings` (`medium_groups`, shape `[{id, name, kinds[]}]`). The Library chips, Tiers rows, Stats groupings, palette scopes, and COMPENDIUM export and import headers all read this setting, so regrouping is a settings change.

**How a work gets its kind.** Light and web novels share one group, so a wrong guess between those two only affects the kind filter, never where a work appears. The first rule that applies wins:

1. **Your override.** Kind is editable on the detail page. The choice is saved in `works.overrides` and survives every metadata refresh.
2. **Import tokens.** `WN`, `(web novel)`, `LN`, `(light novel)`, `(manga)`, `(anime)` and similar on a COMPENDIUM line.
3. **Source signals.**
   - Hardcover `book_category_id`: 9 = web novel, 10 = light novel, 4 = comic, anything else = book.
   - TMDB movie vs tv.
   - The anime/manga source's format and media-type fields **[Open: decision 2]**.
4. **Heuristic for an ambiguous "novel"** (MangaUpdates type `Novel` can't tell the two apart): country of origin KR or CN → web_novel; JP with a light-novel imprint publisher → light_novel; otherwise web_novel. A kind from this rule shows as a guess on the palette row's badge, and you can change it on the detail page at any time.

**Provisional ratings.** A provisional rating, like TBATE at Vol. 8.5, shows as `~★★★★` with a dashed cover border. Stats averages leave provisional ratings out unless you turn on the "include provisional" toggle. When you mark the entry completed, Compendium asks once whether to keep or change the rating, then clears the flag.

**Tier checks.** These are the two tests from the conversation that started this project. They are light prompts, not blockers:

- Setting ★★★★★ opens a "What did it change?" field that saves to `entries.why`. Empty is allowed, but the card gets a small "why?" marker until you fill it.
- Setting ★★★★½ shows one line under the stars: "Would you hand this to someone who doesn't like the genre?" Nothing is stored; it's a nudge.

**Input.**

- **Mouse:** click the left or right half of a star. The left half of the first star gives ★ (2), because there is no half-star rating.
- **Keyboard:**
  - `r` focuses the rating.
  - Right/left arrows move half a star. Right from unrated gives ★; left from ★ clears the rating.
  - `0` clears the rating, and Enter saves.
  - `l` toggles ♥ in the detail view (Shift+L in the grid), and `p` toggles provisional.

**Order inside a tier.** v1 sorts alphabetically. Manual drag-to-rank inside a tier comes later, as a `tier_rank REAL` column on `entries`.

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
  | 'musicbrainz' | 'lastfm' | 'manual' /* | anime/manga source, decision 2 */;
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

| Kind | Primary | Fallback | Browse from |
|---|---|---|---|
| movie, show | TMDB | none | TMDB |
| anime | **[Open: decision 2]** | TMDB (anime shows and films) | **[Open]** |
| manga, manhwa, manhua | **[Open: decision 2]** | MangaUpdates | **[Open]** |
| light_novel | **[Open: decision 2]** | MangaUpdates | **[Open]** |
| web_novel | MangaUpdates | Hardcover (web-novel category), then manual | none |
| book, comic | Hardcover | Open Library | Open Library search |
| game | IGDB | none | IGDB |
| album | MusicBrainz + Cover Art Archive | none | Last.fm |

**Default unit per kind:**

| Kinds | Default unit |
|---|---|
| show | episode, with season |
| anime | episode |
| manga, manhwa, manhua, web_novel | chapter |
| light_novel, comic | volume |
| book | none; page is optional |
| movie, game, album | none |

**Progress chips:** `Ch. 249`, `Ep. 12`, `S4 E1`, `Vol. 8.5`, `p. 123`.

### Anime and manga source [Open: decision 2]

AniList was the planned primary source. It is dropped. Its terms now say: *"Use of the AniList API within competing, non-complementary services of the same nature is prohibited. This includes, but is not limited to, anime and manga list or tracker services. The restriction applies to all data provided through the API, including both user data and media data."* The authorisation-on-request route was removed.

A replacement is chosen before M2. It must:

- Allow use in a personal list/tracker app, in writing.
- Cover anime, manga, manhwa and manhua, with covers.
- Ideally tell light novels from web novels.
- Expose relations (adaptations, sequels) for suggested links.
- Be free and keyless, or use a free key.
- Have a documented rate limit.

Candidates to evaluate:

- MyAnimeList's official API (free client ID)
- Kitsu (keyless)
- MangaDex (manga, manhwa and manhua only; keyless)
- TMDB, already integrated, which covers anime shows and films

Jikan is excluded because it scrapes MyAnimeList.

### TMDB: movies and shows

- **Auth:** the v4 "API Read Access Token" from your TMDB account settings, sent as `Authorization: Bearer <token>` on v3 endpoints. Free for non-commercial use.
- **IDs:** movie and TV IDs are separate number spaces, so `source_id` is stored as `movie:603` or `tv:1399`. The same rule applies to cache keys and in-library checks.
- **Search:** `GET https://api.themoviedb.org/3/search/movie?query=&year=` and `GET /3/search/tv?query=&first_air_date_year=`.
- **Details:** `GET /3/movie/{id}?append_to_response=credits` and `GET /3/tv/{id}?append_to_response=credits`.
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
- **Anime overlap:** this depends on decision 2. If the new anime source covers anime TV, show search hides TMDB results with genre 16 (Animation) and `original_language = ja`, with a "show anyway" toggle.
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

- **Browse:**
  - Popular: `where total_rating_count > 50; sort total_rating_count desc;`.
  - Top rated: `sort total_rating desc` with the same floor.
  - New: `where first_release_date > <90 days ago>; sort hypes desc;`.
  - Trending: IGDB's popularity primitives, if they hold up in M6; otherwise trending is disabled.
  - `& genres = (n)` filters by genre.
- **Covers:**
  - `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/{image_id}.jpg` (528×748) for full size.
  - `t_cover_small_2x` for palette rows.
  - Not `t_thumb`, which is a 90×90 square crop.
- **Rate limit:** 4 requests a second and at most 8 in flight.
- **Backloggd** is built on IGDB, so titles imported from it should match cleanly.

### Hardcover and Open Library: books, comics, web novels

**Hardcover**
- **Auth:**
  - A Personal Access Token with only the `read:catalog` scope, created at `https://hardcover.app/account/api/keys/new?scope=read:catalog`. Tokens expire on a date you pick.
  - Sent as `Authorization: Bearer <token>` to `POST https://api.hardcover.app/v1/graphql`. Strip a pasted "Bearer " prefix.
  - A 401 `invalid_token` means it expired or was revoked; Settings says so.
  - The Test button runs a 1-result search, not `me`, which needs another scope.
- **Policy:** Hardcover's docs say PATs are for tools you run yourself. That fits bring-your-own-keys for personal use. If Compendium is ever distributed for others to use, Hardcover auth should move to its OAuth device flow.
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
- **Series:** reading order comes from `book_series` (with `position`), ordered by position and de-duplicated, excluding compilations and partial books. That fills `series_members`, giving Red Rising 1 to 4 in order. Series *search* returns only title strings, so it can't give an order.
- **Images:** served from `assets.hardcover.app`.

**Open Library (fallback, no key)**
- **User-Agent:** `Compendium/0.1.0 (https://github.com/trisslazaj/compendium; <contact email from Settings>)`. With a contact address the limit is 3 requests a second; without one it's 1.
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
- **Etiquette:** every request sends `User-Agent: Compendium/0.1.0 ( https://github.com/trisslazaj/compendium )`, and the app ceiling is 1 request a second. That limit is MusicBrainz's rule, not a suggestion.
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
- **Refresh:**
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
| Anime/manga source | **[Open: decision 2]** | |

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

The app has six views in a left sidebar (Library, Tiers, Browse, Stats, Import, Settings), a work detail page, and a Cmd+K palette that works from anywhere. Everything is keyboard-first; the mouse is optional.

### Library (home)

- **Status tabs** across the top, in COMPENDIUM order: In progress, Caught up, On hold, Revisit, Hiatus, Dropped, Backlog, Completed, All. Each tab shows its count.
- **Medium chips** under the tabs come from `medium_groups`: All, Manga & Anime, Light & Web Novels, Books, Shows, Movies, Games, Music. A dropdown narrows to one kind.
- **Grid** of 150 px cover cards at 2:3 (albums 1:1). Cards stay minimal, so the covers dominate:
  - the cover, or a generated placeholder until one exists
  - a progress chip
  - small markers only: ♥, a "Reread" badge or "×2", the dashed border for provisional ratings, and "why?"
  - the title under the cover (max 2 lines)
- **Status bar** at the bottom: the focused or hovered card's full summary (title · creator · status and progress · stars with tier label · ♥), plus key hints on the right. This replaces stars under every card.
- **"All" tab** is grouped into status sections in COMPENDIUM order, each with its count. Other tabs are a single grid.
- **Clicking or Enter** opens the full detail page.
- **Progress:**
  - +1 progress on hover for In progress and Caught up cards, or `=`/`+` on a focused card.
  - `.` adds 0.5, for chapter and volume units only (Vol. 8.5).
  - +1 from no progress sets 1 and clears `progress_text`.
  - Shows roll over seasons using `season_episodes`. Past the last known season, the season increments and the episode resets to 1.
  - When progress reaches `total_units`, the card offers "Mark completed?".
- **Sort:** recently updated (default), title, rating, year, date added.
- **List view toggle:** a table with thumbnail, title, kind, status, progress, rating, ♥ and last updated.
- **`/` filter:** filters the current view through `works_fts`.

### Tiers

- One section per tier from ★★★★★ down, headed by its label: "★★★★★: changed something in me".
- Inside each tier, one wrapped row of covers per medium group. Empty groups are hidden.
- One card per rated work, at any status.
- A "♥ only" toggle. Provisional ratings are drawn with dashed borders.
- A final "Unrated" section collects completed entries with no rating, so nothing silently falls off.
- This view is the RATINGS half of your COMPENDIUM, with covers.

### Command palette (Cmd+K): the add flow

- **Results:** typing searches your library instantly (local) and the sources after 250 ms. Results come back in two groups: "In your library" and "Add".
- **Scope:**
  - Tab cycles the medium groups.
  - Prefixes also work: `m:` movie, `s:` show, `a:` anime, `mg:` manga, `mh:` manhwa, `mu:` manhua, `ln:` light novel, `wn:` web novel, `b:` book, `co:` comic, `g:` game, `al:` album.
  - The longest matching prefix wins.
- **No scope:** the query fans out to every enabled primary source in parallel, 4 results per source, each through its limiter.
- **Rows:** thumbnail, title, year, kind badge (marked when guessed), main creator, and a tick if it's already in your library.
- **Results mode:**
  - Typing goes to the input. ↓ moves the focus into the results, where single-letter keys act.
  - Any other printable key sends focus back to the input and types.
- **Keys on a result:**
  - Enter opens the detail page.
  - `b` adds to backlog, `s` adds as in progress.
  - `c` adds as completed, then opens the detail page with the rating focused.
  - Cmd+Enter adds to backlog and opens.
  - On a ticked result, these keys change the existing entry's status instead of adding a duplicate.
- **Adding:** fetches details first (cached 30 days). If details can't be fetched, the work is added from the search hit's fields and refreshed later.
- **Last row:** always "Add manually", prefilled with your query.

### Work detail

- **Layout:** large cover on the left, tinted by its `cover_color`. On the right: title, alt titles, kind (editable), full release date and release status, then "who made it" (creators grouped by role: author, artist, director, studio, developer, publisher, musician). Then media-specific sections, each shown only when there's data: cast (movies, shows, anime), seasons and episode counts (shows), episodes (anime), chapters and volumes (manga, novels), runtime (movies), network (shows), platforms (games), pages (books), tracklist (albums). Then genre and tag chips, a synopsis collapsed to 4 lines, and a link to the source page.
- **Routes:** works in your library use `/work/:id`. Search and browse hits use `/work/:source/:sourceId`, which stores the work on open.
- **Entry panel:**
  - status
  - progress stepper (season + value + unit, or free text)
  - rating with its label next to the stars
  - ♥ and provisional
  - the "why" field at 5 stars
  - note and owned
  - started and finished dates
- **Rereads:** a "Start reread" button once the entry is completed; a badge while a reread is in progress.
- **Related:**
  - a series strip in reading order with your status on each
  - adaptations ("Also: Tokyo Ghoul (anime) ★★★")
  - source-suggested links with Confirm and Dismiss (a dismissal is remembered)
- **Actions:**
  - Edit work: all fields for manual works; per-field overrides for sourced works.
  - Rematch: pick a different source hit; your entry moves to it.
  - Refresh metadata.
  - Delete entry.
- **History:** the entry's events as a collapsed timeline at the bottom.
- **Esc** returns to wherever you came from.

### Browse

- **Controls:** a medium group, a sort (Trending, Popular, Top rated, New) and filters: genres or tags, year range, format. Sorts the source can't do are disabled.
- **Paging:** 30 results per page, assembled across source pages, with a "More" button. No infinite scroll.
- **Cards:** an "in library" badge (matched through `work_ids`, falling back to normalised title + year + kind), and the same b / s / c keys as the palette.
- **Music:** a tag field with suggestions (hip-hop, k-pop, jazz, and so on), backed by Last.fm.
- **Light & Web Novels:** light novels browse through the anime/manga source (decision 2); web novels have no browse source.
- **Memory:** the last filters used are remembered per medium group.

### Settings

- **API keys:** each with a "Test" button and an on/off state per source.
- **Contact email:** optional, for API User-Agents.
- **Folders:**
  - The data folder, with "Reveal in Finder".
  - The backup folder.
  - An "Also write to" export folder.
  - Both chosen folders are picked with the system dialog and stay writable after a restart.
- **Editors:** tier labels, medium groups, aliases and palette prefixes.
- **Theme:** dark by default, light available.

### Keyboard

**Global rules:**

- Single-letter shortcuts never fire while a text field has focus.
- Esc first leaves a focused field, then closes an overlay, then goes back.

| Key | Action |
|---|---|
| Cmd+K | Command palette |
| Cmd+1 to Cmd+6 | Library, Tiers, Browse, Stats, Import, Settings |
| / | Filter the current view |
| Arrows or h j k l | Move between cards |
| Enter | Open detail |
| = or + / . | Progress +1 / +0.5 |
| r | Focus rating |
| l (in detail) / Shift+L (in grid) | Toggle ♥ |
| p | Toggle provisional |
| b / s / c | Set status: backlog / in progress / completed |
| e | Edit note |
| Esc | Back |

`+` and Shift+`=` are the same key on a Mac keyboard, so +0.5 can't be Shift++; it's `.` instead.

**Where shortcuts live.**

- Cmd+K and Cmd+1–6 are items in the app's menu bar, the standard Mac pattern. Electrobun menu shortcuts are a single key with ⌘ implied (`accelerator: "k"`):
  - View → Command Palette ⌘K
  - View → Home ⌘1, Library ⌘2, Tiers ⌘3, Browse ⌘4, Stats ⌘5, Review ⌘6, Import ⌘7, Settings ⌘8
- Electrobun forwards menu clicks to the UI. In the spike, Cmd+1 didn't reach the page without a menu item.
- The menu also carries Quit and the standard Edit items (undo, cut, copy, paste, select all), which text fields need.
- Single-letter keys are handled in the page.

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
  - a kind token whenever a group holds more than one kind: `(manga)`, `(anime)`, `WN`, `LN`, `(comic)`
  - `×2` after the title when something was completed more than once, and `(rereading)` while a reread is in progress
  - the "why" text as an indented line under its item: `  > what it changed: …`
- **Hidden:** a trailing HTML comment, invisible in Obsidian and other Markdown previews, such as `<!-- c:{"src":"tmdb","id":"movie:603","started":"2026-11-01","finished":"2026-11-20","owned":1,"unit":"volume","times":2} -->`. It holds the source and source ID, dates, owned, progress unit and season, and times completed.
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
  - `1` to `5` pick a candidate, `m` goes to manual, `x` skips, ← goes back.
  - Fields are read-only until you press Enter or `e` on one, so these keys work.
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

The database file stays where it is. What leaves the app is a COMPENDIUM-format markdown file you can read anywhere, plus JSON backups you can restore from.

- **COMPENDIUM export.** Writes `exports/COMPENDIUM.md` in your layout:
  - the header links and legend
  - IN PROGRESS
  - INCOMPLETE with its five sub-sections
  - BACKLOG
  - RATINGS from ★★★★★ to ★, with every medium group under every tier, then Unrated
  - Empty groups are kept, as in your note. Lines read `- Title — progress (note)`, plus the markers in Format additions.
  - Titles are the canonical source titles.
- **Round-trip test.** Export, then parse, then compare against the seeded entries. A fake matcher resolves titles against the seeded works, so the test uses no network. It compares every entry field (status, progress, rating, provisional, ♥, why, note, owned, dates, times completed) and each work's kind, source and source ID. Only event history is out of scope. It's a `bun test` test, and it guards the parser and the exporter together.
- **Extra copy.** An optional "Also write to" folder, such as your Obsidian vault, gets a copy on every export.
- **JSON backup.**
  - **File:** `compendium-backup-YYYY-MM-DD-HHmm.json` contains:
    - `{format_version, schema_version, app_version, exported_at}`
    - works (without `raw`, but with `cover_url` and `season_episodes`)
    - `work_ids`, entries, series, series members, links, link suggestions, events and settings
    - never secrets
  - **When:** on the first launch of each day, after each import commit, on quit, and from "Back up now".
  - **Where:** a backup folder you choose, such as iCloud Drive.
  - **Retention:** the newest backup of each of the last 30 days is kept.
  - **Manual covers:** covers of manual works are copied next to the backups in `covers-manual/`, since they can't be downloaded again.
  - **On quit:** a `before-quit` handler holds the quit, writes the backup, then lets the app close. In the spike this worked for Cmd+Q and for SIGTERM.
- **Snapshots.** Before any migration runs, `VACUUM INTO` writes a dated copy of `compendium.db` to `snapshots/`. The last 5 are kept.
- **Never sync the live database.** Don't put `compendium.db` itself in iCloud or Dropbox. Syncing an open SQLite file can corrupt it, which is why backups are JSON.
- **Restore.** Settings → Restore, or the first-launch screen. It takes a JSON backup or an "Export everything" ZIP:
  1. Moves the current DB aside as `compendium.db.bak-<timestamp>`.
  2. Creates a fresh DB and runs all migrations.
  3. Loads the backup, converting older backup formats if needed.
  4. Covers:
     - From a ZIP, covers are copied in and work offline straight away.
     - From a JSON backup, they're re-downloaded in the background from `cover_url` through the rate limiters, and manual covers are copied back.
  5. Thumbnails are regenerated.

### Moving to a new Mac

The app, your data and your keys move separately:

1. **The app:** clone the repo from GitHub, run `scripts/setup.sh` (it downloads the toolchain into the repo folder), then `./hutch run build`, and copy the .app to /Applications. Nothing needs to be installed on the new Mac first.
2. **Your data:**
   - **Export:** on the old Mac, Settings → **Export everything** writes `compendium-export-YYYY-MM-DD.zip`. It holds the full JSON backup (works, entries, history, series, links, settings) plus every cover file.
   - **Restore:** on the new Mac, the first launch with an empty library offers **Start fresh** or **Restore from a file**. Restoring a ZIP needs no network.
   - **Shortcut:** if your backup folder is in iCloud Drive, the latest daily backup is already there; restore from it instead, and covers re-download in the background.
3. **API keys:** never included in exports. Paste them into Settings again; there are five, and each can be regenerated on its source's website. Optionally they can travel inside the export, locked with a password you choose **[Open: decision 10]**.

If you set up the new Mac with Apple's Migration Assistant, it copies the app's data folder and your login Keychain automatically, so steps 2 and 3 aren't needed.
- **CSV.** `exports/entries.csv` is one row per entry with its work's fields, for poking at in a spreadsheet.

## Stats

The Stats view is a single scrolling page of eight panels. Each panel is one or more SQL queries in `src/core/stats/queries.ts`, unit-tested against a seeded database.

Every query takes two parameters: `$groups`, the `medium_groups` JSON, and `$include_provisional`, which controls the page-level toggle. Provisional ratings are excluded unless that toggle is on.

| Panel | What it shows | Rule |
|---|---|---|
| Totals | Count of entries per medium group × status | All entries |
| Rating spread | Histogram of half-star ratings per medium group | Rated entries only |
| ★ vs ♥ | Two cover lists: "Loved more than rated" (♥ and ★★★½ or lower) and "Rated, not loved" (★★★★½ or higher, no ♥) | Rated entries only |
| Genres | Average stars by genre within each medium group, with n | At least 3 rated entries per genre |
| Creators | Top authors, studios and developers by count and by average stars | At least 2 rated entries |
| Drop rate | dropped ÷ (dropped + completed), per kind | At least 5 finished-or-dropped entries |
| Activity | Completions per month (from `finished_on`), and progress steps per week (one in-app `progress` event = one step), stacked by medium group | Dated data only |
| Backlog | Backlog size per group, the 10 oldest items, and added vs finished per month | All backlog entries |

**Undated entries.** Imported entries with no real dates count in Totals, spreads and averages, but not in Activity. Letterboxd diary dates are real, so they do count.

**Dates in stats.** Month and week buckets use local time (`strftime(..., 'localtime')`), and weeks start on Monday.

**SQL limits.** The app and the tests use the same SQLite (macOS's, 3.51 on macOS 26), so SQL that passes the tests runs in the app. Keep to features in 3.45, the minimum the startup check allows.

Example query, average stars by genre:

```sql
WITH kind_group AS (
  SELECT g.value ->> '$.id' AS group_id, k.value AS kind
  FROM json_each($groups) AS g, json_each(g.value -> '$.kinds') AS k
)
SELECT kg.group_id, gn.value AS genre, COUNT(*) AS n, AVG(e.rating) / 2.0 AS avg_stars
FROM entries e
JOIN works w       ON w.id = e.work_id
JOIN kind_group kg ON kg.kind = w.kind,
     json_each(w.genres) AS gn
WHERE e.rating IS NOT NULL
  AND ($include_provisional = 1 OR e.rating_provisional = 0)
GROUP BY kg.group_id, gn.value
HAVING COUNT(*) >= 3
ORDER BY avg_stars DESC;
```

Example query, drop rate per kind:

```sql
SELECT w.kind,
       SUM(e.status = 'dropped') AS dropped,
       SUM(e.status = 'completed') AS completed,
       ROUND(1.0 * SUM(e.status = 'dropped')
             / NULLIF(SUM(e.status IN ('dropped','completed')), 0), 2) AS drop_rate
FROM entries e JOIN works w ON w.id = e.work_id
GROUP BY w.kind
HAVING SUM(e.status IN ('dropped','completed')) >= 5;
```

## Security, secrets, attribution and open-sourcing

The repo stays local at first, then becomes a private GitHub repo, and goes public when v1 is done. It's kept safe to publish from the first commit: keys live in the macOS Keychain, nothing personal is committed, and every data source is credited.

**The app talks only to source hosts.** Three things together make that true:

1. **One door for the network.** All requests go through `src/core/net/http.ts`, which checks every URL against the allowlist in `src/core/net/allowlist.ts`.
   - Redirects are followed by hand (`redirect: "manual"`), checking each hop, up to 5 hops.
   - A lint rule forbids `fetch` anywhere else.
   - Allowed hosts:
     - `api.themoviedb.org`, `image.tmdb.org`
     - `id.twitch.tv`, `api.igdb.com`, `images.igdb.com`
     - `api.hardcover.app`, `assets.hardcover.app`
     - `openlibrary.org`, `covers.openlibrary.org`
     - `api.mangaupdates.com`, `cdn.mangaupdates.com`
     - `musicbrainz.org`, `coverartarchive.org`
     - `archive.org` and any `*.archive.org` host (Cover Art Archive and Open Library covers both redirect through them)
     - `ws.audioscrobbler.com`
     - the anime/manga source's hosts **[Open: decision 2]**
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
| (anime/manga source, if keyed) | decision 2 | |

**How keys are stored.** Keys are written and read with macOS's `/usr/bin/security` tool. Secrets go in on stdin, never as arguments, so they never appear in process listings. The trade-off: items written by that tool can be read back by it without a prompt, so any program running as you could read them the same way. In exchange there are no "allow access" prompts after rebuilds. For personal API keys that's acceptable.

**Sources with no key.** MusicBrainz, Cover Art Archive, Open Library and MangaUpdates need no key. On first launch with zero keys, web novels (MangaUpdates), books via Open Library, and albums are live. Movies, shows, games, Hardcover books and music browse unlock as you add keys. Settings shows each source as on or off.

**Dev mode.**

- In dev builds only, keys can come from `.env.development.local`, read explicitly by the main process when the channel is `dev`. Release builds never read env files.
- Nothing from env files goes into the UI bundle: there are no `VITE_*` variables.
- `.env.example` is committed with empty values.
- A build check scans the built app for anything that looks like a token.

**.gitignore:** `.env*` (except `.env.example`), `*.db`, `covers/`, `cache/`, `exports/`, `*.zip`, `fixtures/private/`, `build/`, `dist/`, `.hutch/`, `.toolchain/`. `hutch.lock` is committed.

**Pre-commit hook (from M0).** gitleaks is a secret scanner. `.githooks/pre-commit` runs `gitleaks git --pre-commit --staged`, which blocks any commit containing something that looks like an API key or password. That matters because when the repo goes public, its whole history goes public too. `scripts/setup.sh` downloads a pinned gitleaks binary into `.toolchain/` and turns the hook on (`git config core.hooksPath .githooks`), so no Homebrew install is needed.

**Attribution.** An About screen and a README "Data sources" section credit every source:

- **TMDB:** the TMDB logo and the Terms §3 sentence (see TMDB).
- **Last.fm:** the AudioScrobbler badge and per-album links.
- **Everyone else:** a credit line and a link for IGDB, Hardcover, Open Library, MangaUpdates (required by its usage policy), MusicBrainz, Cover Art Archive and the anime/manga source.

**License and fixtures.**

- Code is MIT.
- Test fixtures are recorded API responses trimmed to the fields the tests need, with no cover images in the repo.
- A synthetic sample COMPENDIUM and a synthetic Letterboxd export are committed for automated tests.
- Your own COMPENDIUM and exports go in the ignored `fixtures/private/`.

**README:**

- what Compendium is, with screenshots
- setup (`scripts/setup.sh`, which installs everything inside the repo folder) and build steps
- bring-your-own-keys setup for each source
- the non-goals list, so nobody files issues asking for sync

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
  - `./hutch run build`: stable .app
  - `./hutch run test`: the tests

**Known issues and risks.**

- **Young and fast-moving.** v1 came out in Feb 2026, and 2.x arrived with a new distribution model by November. Versions stay pinned, and upgrades are deliberate.
- **First launch after install** unpacks the app (about 4 s) and leaves an invisible helper process running until logout. Later launches are clean.
- **Test runtime:** confirmed at M0: `./hutch test` runs on the app's pinned Bun (1.4.4), with the same macOS SQLite as the app.

**Fallback.** If Electrobun stops working, `src/core` and `src/ui` move to another shell unchanged. Only `src/bun/index.ts`, the RPC wiring and the Keychain and file-dialog calls would change. The next choice would be Tauri with only its generated Rust, accepting its compromises: no multi-call transactions, and a broad HTTP scope for pasted covers.

## Repo layout and core API

```
compendium/
├─ electrobun.config.ts            # app name, identifier, views, build settings
├─ hutch.config.ts                 # pinned Electrobun and Bun versions, scripts
├─ hutch.lock
├─ hutch                           # wrapper: runs the repo-local Hutch from .toolchain/
├─ scripts/setup.sh                # installs Hutch and gitleaks into .toolchain/, enables the git hook
├─ vite.config.ts                  # builds the UI into the app's views
├─ src/
│  ├─ bun/index.ts                 # main-process startup: DB, migrations, menu, window, RPC handlers, quit hook
│  ├─ shared/rpc.ts                # the RPC schema, shared by both sides
│  ├─ core/                        # runs in Bun
│  │  ├─ db/                       # open, transaction helper, migration runner, time helpers
│  │  │  └─ migrations/            # 001_init.sql 002_defaults.sql …
│  │  ├─ repo/                     # works.ts entries.ts events.ts series.ts settings.ts links.ts
│  │  ├─ sources/                  # types.ts registry.ts tmdb.ts igdb.ts hardcover.ts openlibrary.ts
│  │  │                            # mangaupdates.ts musicbrainz.ts lastfm.ts manual.ts <anime/manga>.ts
│  │  ├─ net/                      # http.ts allowlist.ts ratelimit.ts
│  │  ├─ covers.ts                 # download, sips thumbnail, colour, image cache
│  │  ├─ kinds.ts                  # kind rules, medium groups, default units
│  │  ├─ import/                   # normalise.ts compendium.ts letterboxd.ts backloggd.ts match.ts csv.ts
│  │  ├─ export/                   # compendium.ts json.ts csv.ts
│  │  ├─ backup/                   # backup.ts restore.ts snapshots.ts
│  │  ├─ stats/queries.ts
│  │  ├─ secrets.ts                # Keychain via /usr/bin/security
│  │  └─ api.ts                    # the core API below, registered as RPC handlers
│  ├─ ui/                          # runs in the window
│  │  ├─ index.html                # CSP meta tag
│  │  ├─ theme.css                 # design tokens (@theme)
│  │  ├─ rpc.ts                    # typed RPC client and TanStack Query hooks
│  │  ├─ routes/                   # Library Tiers Browse Stats Import Settings Work About
│  │  ├─ components/               # CoverCard RatingPicker ProgressStepper CommandPalette TierSection StatusTabs …
│  │  ├─ hooks/                    # useEntries useSearch useBrowse useKeyboard
│  │  └─ main.tsx
│  └─ preview/                     # dev-only browser preview: real core, fixtures, RPC over a local WebSocket
├─ fixtures/                       # trimmed API responses per source; synthetic COMPENDIUM and Letterboxd samples
│  └─ private/                     # git-ignored: your real note and exports
├─ tests/
├─ .githooks/pre-commit            # gitleaks
├─ docs/SPEC.md                    # this document
├─ docs/design/                    # UI reference: clickable mock and tokens (not app code)
├─ assets/icon/                    # app icon: SVG sources, Icon Composer layers, generated AppIcon.iconset
├─ .env.example
├─ ATTRIBUTION.md
└─ README.md
```

### Testing

- **Same stack as the app:** `./hutch run test` runs `bun test` on the same Bun and the same macOS SQLite as the app, with the same migrations and SQL. There is no separate test database driver.
- **Network:** each source adapter is tested against recorded fixtures through a fake `fetch`.
- **Keychain:** a fake in unit tests; one opt-in test uses a throwaway Keychain entry.
- **Thumbnails:** `sips` runs in tests too, since it's the same Mac.
- **UI:** checked in the browser preview; component tests are optional.
- **Done-when checks** are split into automated checks and a short manual acceptance list (things only you can do: real keys, Keychain Access, your private files).

**Core API.** These are the calls the UI makes, over typed RPC (schema in `src/shared/rpc.ts`). RPC calls are request and response, so search is one call per source rather than a stream. The UI fans out one `searchSource` per enabled source, and each result group appears as it arrives.

```ts
// Library
listEntries(f: { status?: Status[]; groups?: string[]; kinds?: Kind[];
                 loved?: boolean; q?: string; sort: Sort }): Promise<EntryCard[]>
getWork(workId: string): Promise<{ work: Work; entry: Entry | null; series: SeriesStrip[];
                                   links: Link[]; suggestions: LinkSuggestion[] }>
openHit(hit: CatalogHit): Promise<string>                          // stores the work, returns workId
addFromHit(hit: CatalogHit, init: { status: Status; rating?: number; kind?: Kind }): Promise<Entry>
addManual(input: ManualWork, init: { status: Status }): Promise<Entry>
updateEntry(entryId: string, patch: EntryPatch): Promise<Entry>    // writes events in the same tx
bumpProgress(entryId: string, delta: 1 | 0.5): Promise<Entry>
startReread(entryId: string): Promise<Entry>                       // in_progress, progress cleared, rating kept
deleteEntry(entryId: string): Promise<void>
updateWork(workId: string, patch: WorkPatch): Promise<Work>        // manual works, or overrides on sourced ones
refreshWork(workId: string): Promise<Work>
rematchWork(workId: string, hit: CatalogHit): Promise<Work>        // moves the entry to the new work
confirmLink(workId: string, s: LinkSuggestion): Promise<void>
dismissLink(workId: string, s: LinkSuggestion): Promise<void>
createSeries(name: string): Promise<Series>
setSeriesMembers(seriesId: string, members: { workId: string; position: number }[]): Promise<void>

// Catalog
searchLibrary(q: string): Promise<EntryCard[]>
searchSource(source: SourceId, q: string, kinds: Kind[], requestId: string): Promise<CatalogHit[]>
browse(q: BrowseQuery, requestId: string): Promise<{ hits: CatalogHit[]; cursor?: string }>
cancel(requestId: string): void                                    // aborts fetches, drops queued limiter jobs

// Views
tiers(o: { lovedOnly: boolean }): Promise<TierSection[]>
stats(o: { includeProvisional: boolean }): Promise<StatsBundle>

// Import / export / backup
pickFile(o: { directory?: boolean; types?: string[] }): Promise<string | null>   // Electrobun file dialog
startImport(origin: 'compendium' | 'letterboxd' | 'backloggd',
            input: { text: string } | { path: string }): Promise<ImportSession>  // file, folder or ZIP path
resolveImportItem(itemId: string, choice: { hit?: CatalogHit; manual?: ManualWork;
                  update?: string; skip?: true }): Promise<void>
commitImport(sessionId: string): Promise<{ created: number; updated: number; skipped: number; pending: number }>
exportCompendium(): Promise<string>   // returns the file path
backupNow(): Promise<string>
exportEverything(): Promise<string>                                // ZIP: JSON backup + all covers; returns the path
restoreBackup(path: string): Promise<void>                         // accepts a JSON backup or an export ZIP
revealInFinder(path: string): void
```

## Build order

Eight milestones, each one usable on its own. The app replaces Apple Notes at M3, and Browse comes last because it's the least essential. Each milestone is discussed in detail before it's built, then built in its own session, and it stops when its done-when checks pass.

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
     - TMDB, IGDB and the anime/manga source chosen in decision 2.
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
     - JSON backups, migration snapshots, restore, "Export everything" and the first-launch "Start fresh / Restore" screen, moved here because from now on the DB is your only copy, and a backup you can't restore isn't a backup.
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
| 6 | App identifier `io.github.trisslazaj.compendium` (GitHub name; plehr stays the Letterboxd/Backloggd handle) | Decided | — |
| 7 | **Visual design direction:** clean and Mac-native; reference and proposed spec changes in `docs/design/README.md` | Decided (proposals pending) | M1 (UI build) |
| 8 | Mac only for v1 | Decided | — |
| 9 | Music: albums only | Decided | — |
| 10 | **API keys when moving Macs:** re-enter them (default), or include them in "Export everything" encrypted with a password | Default: re-enter | M3 |
| 11 | Repo: local first, then a private GitHub repo, public at v1 | Decided | — |
| 12 | Nothing outside the repo folder except the app's own data folder, Keychain entries and the installed .app | Decided | — |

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
