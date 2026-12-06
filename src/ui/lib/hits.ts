import type { QueryClient } from "@tanstack/react-query";
import type { CatalogHit } from "../../shared/rpc";

// A source hit you are about to open, kept in the query cache so the catalogue page
// (routes/Catalogue.tsx) can draw at once from what the hit already knows. In its own module so the
// palette can use it without importing a route (the Shell imports the palette; routes import the Shell).

export const hitQueryKey = (source: string, kind: string, sourceId: string) => ["hit", source, kind, sourceId];

/**
 * Call just before opening a hit's catalogue page. The page then starts from what the hit already
 * knows (cover, title, kind, year), so the cover has somewhere to morph to, and fills in the rest
 * when the source answers.
 */
export function rememberHit(qc: QueryClient, hit: CatalogHit) {
	qc.setQueryData(hitQueryKey(hit.source, hit.kind, hit.sourceId), hit);
}
