-- 006_commonplace.sql: the Commonplace (SPEC.md, "Commonplace"). A place to drop anything worth
-- keeping: a quote, a thought, a pasted image such as a manga panel, a link. It's one kind of thing
-- with no types, attached to no work, one work or several. The app calls it a note; the code and
-- this schema call it a clip, because entries.note (a one-line remark on an entry) already exists.

-- One row per clip. Words, a picture, or both; never neither (also checked in src/core/clips.ts).
CREATE TABLE clips (
  id         TEXT PRIMARY KEY,              -- ULID
  body       TEXT NOT NULL DEFAULT '',      -- plain text; a URL in it stays plain text (no previews, no network)
  image_file TEXT,                          -- a file name in clips/ in the data folder, made by the app; NULL when none
  image_w    INTEGER,                       -- the image's size in pixels, read from its header, so the
  image_h    INTEGER,                       -- window can lay a clip out before the image loads
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (body <> '' OR image_file IS NOT NULL),
  -- An image always has its size. ifnull, because a CHECK that comes out NULL counts as passing.
  CHECK (image_file IS NULL OR (ifnull(image_w, 0) > 0 AND ifnull(image_h, 0) > 0))
);
CREATE INDEX clips_created ON clips(created_at);

-- Which works a clip is attached to. Deleting a work drops its links here; the clip itself stays,
-- unattached. Rows keep their insertion order (rowid), which is the order the works were attached in.
CREATE TABLE clip_works (
  clip_id     TEXT NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  work_id     TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  at_progress TEXT,                         -- JSON: the work's entry progress when it was attached, the shape
                                            -- events use: {"season":2,"value":4,"unit":"episode","text":null}.
                                            -- NULL when the work had no entry or no progress. Never re-stamped.
  PRIMARY KEY (clip_id, work_id)
);
CREATE INDEX clip_works_work ON clip_works(work_id);

-- Search over clip bodies, kept in sync by triggers: the same standalone trigram table works_fts is.
-- Queries under 3 characters fall back to LIKE on body.
CREATE VIRTUAL TABLE clips_fts USING fts5(
  clip_id UNINDEXED, body,
  tokenize = 'trigram remove_diacritics 1'
);
CREATE TRIGGER clips_fts_ai AFTER INSERT ON clips BEGIN
  INSERT INTO clips_fts (clip_id, body) VALUES (new.id, new.body);
END;
CREATE TRIGGER clips_fts_ad AFTER DELETE ON clips BEGIN
  DELETE FROM clips_fts WHERE clip_id = old.id;
END;
CREATE TRIGGER clips_fts_au AFTER UPDATE OF body ON clips BEGIN
  DELETE FROM clips_fts WHERE clip_id = old.id;
  INSERT INTO clips_fts (clip_id, body) VALUES (new.id, new.body);
END;
