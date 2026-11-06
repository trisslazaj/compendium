-- 003_work_details.sql: what the detail page shows beyond the core fields (M1).
-- release_date: YYYY, YYYY-MM or YYYY-MM-DD.
-- details: kind-specific extras as JSON (cast, runtime_minutes, network, platforms, tracks, pages, magazine),
-- validated with zod in src/core/works.ts. "Who made it" stays in works.creators.
ALTER TABLE works ADD COLUMN release_date TEXT;
ALTER TABLE works ADD COLUMN details TEXT NOT NULL DEFAULT '{}';
