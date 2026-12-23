-- 011_queue_to_board.sql: Up next lives on the board now (010), so the old ranks and paths go.
DROP TRIGGER dequeue_after_start;
ALTER TABLE entries DROP COLUMN queue_rank;
ALTER TABLE entries DROP COLUMN queue_path;
