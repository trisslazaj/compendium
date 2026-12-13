-- A queue is an ordering within backlog. Existing saves have no inferred priority.
ALTER TABLE entries ADD COLUMN queue_rank INTEGER;
CREATE TRIGGER dequeue_after_start AFTER UPDATE OF status ON entries
WHEN NEW.status <> 'backlog' AND NEW.queue_rank IS NOT NULL BEGIN
  UPDATE entries SET queue_rank = NULL WHERE id = NEW.id;
END;

-- A reason lives once, as a regular Commonplace note. The attachment identifies
-- its role. Its original timestamp and replies survive subsequent status changes.
ALTER TABLE clip_works ADD COLUMN is_reason INTEGER NOT NULL DEFAULT 0 CHECK(is_reason IN (0,1));
CREATE UNIQUE INDEX one_reason_per_work ON clip_works(work_id) WHERE is_reason = 1;
-- Keep the existing ordered pair for the Map. Only explicit trails have a direction.
ALTER TABLE clip_relations ADD COLUMN origin TEXT CHECK(origin IS NULL OR origin IN (a,b));
