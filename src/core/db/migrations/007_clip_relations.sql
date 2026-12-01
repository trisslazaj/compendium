-- 007_clip_relations.sql: notes that point at each other (SPEC.md, "Commonplace"). A relation is one
-- line you drew between two things on the wall, so two ideas can be read together. It's optional: a
-- note with none stands on its own. The Commonplace's map draws them.

-- One row per pair, whichever note it was made from: a relation has no direction. Each end is a wall
-- item's id as ClipView.id has it: a clip's own id, or 'entry_note:<entryId>' / 'entry_why:<entryId>'
-- for an entry's note or "what it changed" (they're on the wall too, and relate like any note).
-- That's why these are plain text and not foreign keys. The pair is stored in order (a < b), so it
-- can't be kept twice. Rows keep their insertion order (rowid): the order you related things in.
CREATE TABLE clip_relations (
  a          TEXT NOT NULL,
  b          TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (a, b),
  CHECK (a < b)
);
CREATE INDEX clip_relations_b ON clip_relations(b);

-- A deleted note or entry takes its relations with it. An entry whose text is only emptied keeps
-- them, hidden (src/core/clips.ts shows a relation only while both ends are on the wall), so they're
-- back if the text is.
CREATE TRIGGER clip_relations_clip_ad AFTER DELETE ON clips BEGIN
  DELETE FROM clip_relations WHERE a = old.id OR b = old.id;
END;
CREATE TRIGGER clip_relations_entry_ad AFTER DELETE ON entries BEGIN
  DELETE FROM clip_relations
  WHERE a IN ('entry_note:' || old.id, 'entry_why:' || old.id)
     OR b IN ('entry_note:' || old.id, 'entry_why:' || old.id);
END;
