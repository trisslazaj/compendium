-- Null follows the medium. A custom name groups works across media.
ALTER TABLE entries ADD COLUMN queue_path TEXT;
DROP TRIGGER dequeue_after_start;
CREATE TRIGGER dequeue_after_start AFTER UPDATE OF status ON entries
WHEN NEW.status <> 'backlog' AND (NEW.queue_rank IS NOT NULL OR NEW.queue_path IS NOT NULL) BEGIN
  UPDATE entries SET queue_rank = NULL, queue_path = NULL WHERE id = NEW.id;
END;
