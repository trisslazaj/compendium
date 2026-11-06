-- 001_init.sql: the full v1 schema (see docs/SPEC.md, "Data model").
-- Connection settings (foreign keys, WAL, busy timeout) are applied when the connection opens,
-- never here. The runner wraps this file in one transaction and records it in schema_version.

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
