-- 012_board_sides.sql: the board as a web (SPEC.md, "Backlog"). A line can leave from the side of a cover, for
-- two things that go together without either waiting for the other. An area's name is a text box of its own,
-- and any words can be made as wide and as big as you like, which replaces `big`.
ALTER TABLE board_lines ADD COLUMN side INTEGER NOT NULL DEFAULT 0 CHECK (side IN (0, 1));
ALTER TABLE board_bits ADD COLUMN size REAL;   -- how big its words are; NULL is the usual size
ALTER TABLE board_bits ADD COLUMN name_x REAL; -- an area's name, from the area's top left; NULL is along the top
ALTER TABLE board_bits ADD COLUMN name_y REAL;
ALTER TABLE board_bits ADD COLUMN name_w REAL; -- NULL is as wide as the area
-- Names used to keep their size on screen however far out you were, so they start out big.
UPDATE board_bits SET size = 34 WHERE big = 1 OR kind = 'area';
ALTER TABLE board_bits DROP COLUMN big;
