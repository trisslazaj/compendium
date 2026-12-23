-- 010_board.sql: the Backlog's board (SPEC.md, "Backlog"). Up next was a ranked list per path; it's now one
-- whiteboard you arrange yourself: works and ideas joined by lines, plus words, drawings and named areas.
-- migrate.ts carries an existing Up next over (carryQueue in src/core/board.ts) before 011 drops its columns.

CREATE TABLE board_bits (
  id     TEXT PRIMARY KEY,
  kind   TEXT NOT NULL CHECK (kind IN ('text', 'pen', 'area')),
  x      REAL NOT NULL,
  y      REAL NOT NULL,
  w      REAL,
  h      REAL,
  text   TEXT NOT NULL DEFAULT '',
  big    INTEGER NOT NULL DEFAULT 0 CHECK (big IN (0, 1)),
  points TEXT -- a drawing's stroke, as JSON: [[x, y], …] from its top left
);

-- A spot holds a work, an idea in your own words, or nothing yet. A work has one place on the board.
CREATE TABLE board_nodes (
  id       TEXT PRIMARY KEY,
  entry_id TEXT UNIQUE REFERENCES entries(id) ON DELETE CASCADE,
  idea     TEXT NOT NULL DEFAULT '',
  done     INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  area_id  TEXT REFERENCES board_bits(id) ON DELETE SET NULL,
  x        REAL NOT NULL,
  y        REAL NOT NULL
);
CREATE INDEX board_nodes_area ON board_nodes(area_id);

-- a comes before b.
CREATE TABLE board_lines (
  a     TEXT NOT NULL REFERENCES board_nodes(id) ON DELETE CASCADE,
  b     TEXT NOT NULL REFERENCES board_nodes(id) ON DELETE CASCADE,
  words TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (a, b),
  CHECK (a <> b)
);
CREATE INDEX board_lines_b ON board_lines(b);
