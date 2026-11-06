// STUB: the import service (COMPENDIUM note, Letterboxd export, Backloggd paste) with background
// matching and a review queue. Implemented by the import work. Contract used by app.ts.
import type { CoreApi } from "../../shared/rpc";
import type { Db } from "../db/database";
import type { Clock } from "../db/time";
import type { SourceService } from "../sources/service";

export interface ImportServiceDeps {
	db: Db;
	sources: SourceService;
	clock?: Clock;
}

export type ImportService = Pick<CoreApi, "startImport" | "getImportSession" | "listImportSessions" | "resolveImportItem" | "commitImport">;

export function createImportService(_deps: ImportServiceDeps): ImportService {
	return {
		startImport: async () => ({ ok: false, error: "Import isn't implemented yet." }),
		getImportSession: async () => null,
		listImportSessions: async () => [],
		resolveImportItem: async () => ({ ok: false, error: "Import isn't implemented yet." }),
		commitImport: async () => ({ ok: false, error: "Import isn't implemented yet." }),
	};
}
