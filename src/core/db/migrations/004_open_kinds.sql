-- 004_open_kinds.sql: works.kind loses its CHECK, so kinds can be data. The 12 built-in kinds stay as
-- they are; custom kinds live in the custom_kinds setting, and the app checks every kind it writes
-- against the kind registry (src/shared/kinds.ts, src/core/customKinds.ts).
--
-- SQLite can't drop a CHECK in place, and macOS's SQLite refuses PRAGMA writable_schema edits, so this
-- is the table rebuild from sqlite.org/lang_altertable.html ("Making Other Kinds Of Table Schema
-- Changes"). The runner gives it foreign keys OFF (with them on, DROP TABLE works would cascade-delete
-- every entry, event and link), one transaction, and a PRAGMA foreign_key_check before committing.
-- Everything else about works stays the same: the columns in the same order (003's two at the end),
-- every default and other CHECK, the rowids, the index and the full-text triggers. works_fts is a
-- standalone table, so its rows are untouched.

CREATE TABLE works_new (
  id              TEXT PRIMARY KEY,            -- ULID
  kind            TEXT NOT NULL,               -- a built-in kind or a custom kind's id; checked by the app, not here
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
  source          TEXT NOT NULL,               -- tmdb|igdb|hardcover|openlibrary|mangaupdates|musicbrainz|kitsu|tvmaze|lastfm|manual
  source_id       TEXT,                        -- NULL for manual. Namespaced where a source has several ID spaces: TMDB 'movie:603' / 'tv:1399'
  source_url      TEXT,
  raw             TEXT,                        -- payload as fetched, so fields can be re-parsed later
  fetched_at      TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  release_date    TEXT,                        -- 003: YYYY, YYYY-MM or YYYY-MM-DD
  details         TEXT NOT NULL DEFAULT '{}',  -- 003: kind-specific extras as JSON, validated in src/core/works.ts
  UNIQUE (source, source_id)
);

-- Every row, rowid included, so the copy is the same table in the same order.
INSERT INTO works_new (rowid, id, kind, title, alt_titles, year, creators, genres, tags, synopsis, country,
                       total_units, unit, season_episodes, release_status, cover_url, cover_file, cover_color,
                       overrides, source, source_id, source_url, raw, fetched_at, created_at, updated_at,
                       release_date, details)
SELECT rowid, id, kind, title, alt_titles, year, creators, genres, tags, synopsis, country,
       total_units, unit, season_episodes, release_status, cover_url, cover_file, cover_color,
       overrides, source, source_id, source_url, raw, fetched_at, created_at, updated_at,
       release_date, details
FROM works;

-- Drops the old table with its index and triggers. No delete triggers fire and, with foreign keys
-- off, nothing cascades: entries, events, links and series members keep pointing at the same ids.
DROP TABLE works;
ALTER TABLE works_new RENAME TO works;

-- The index and triggers exactly as 001 made them.
CREATE INDEX works_kind ON works(kind);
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
