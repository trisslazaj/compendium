-- 005_tier_rank.sql: your own order inside a tier (SPEC.md, "Order inside a tier").
-- tier_rank: where an entry sits within its tier row (same rating, same medium group), lowest first.
-- NULL means unranked: those come after the ranked ones, alphabetically. REAL, so a move writes one
-- row (the midpoint between its new neighbours). Changing the rating clears it (src/core/entries.ts).
ALTER TABLE entries ADD COLUMN tier_rank REAL;
