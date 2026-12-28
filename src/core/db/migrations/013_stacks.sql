-- 013_stacks.sql: a series shown as one pile (SPEC.md, "Stacks"). Every title still has its own entry and still
-- counts; only how it's drawn changes. In Saved a pile is a series. On the board it's one spot holding several.

-- Taken apart, a series keeps its titles and just isn't drawn as a pile.
ALTER TABLE series ADD COLUMN stacked INTEGER NOT NULL DEFAULT 1 CHECK (stacked IN (0, 1));
-- Put there by you, which wins over what a source says.
ALTER TABLE series_members ADD COLUMN by_hand INTEGER NOT NULL DEFAULT 0 CHECK (by_hand IN (0, 1));
UPDATE series_members SET by_hand = 1;
-- The part of the series it's in, when the source splits a long one up: "The Farseer Trilogy".
ALTER TABLE series_members ADD COLUMN set_name TEXT;
-- When its source was last asked which series it's in. NULL: not yet.
ALTER TABLE works ADD COLUMN series_at TEXT;

-- board_nodes.entry_id is a pile's first title; the rest are here, in order. A work still has one place on the board.
ALTER TABLE board_nodes ADD COLUMN name TEXT NOT NULL DEFAULT '';
CREATE TABLE board_stacks (
  entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  node_id  TEXT NOT NULL REFERENCES board_nodes(id) ON DELETE CASCADE,
  position INTEGER NOT NULL
);
CREATE INDEX board_stacks_node ON board_stacks(node_id);
