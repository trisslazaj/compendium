// STUB: COMPENDIUM.md export, JSON backups (daily, on quit, on demand) and restore.
// Implemented by the import/export work. Contract used by app.ts and src/bun/index.ts.
import type { CoreApi } from "../shared/rpc";
import type { Db } from "./db/database";
import type { Clock } from "./db/time";

export interface BackupServiceDeps {
	db: Db;
	dataDir: string;
	appVersion: string;
	clock?: Clock;
}

export interface BackupService extends Pick<CoreApi, "exportCompendium" | "backupNow" | "listBackups" | "restoreBackup"> {
	/** Writes today's backup if none exists yet (first launch of the day). Never throws. */
	maybeDailyBackup(): Promise<void>;
	/** Called from the before-quit hook. Never throws. */
	backupOnQuit(): Promise<void>;
}

export function createBackupService(_deps: BackupServiceDeps): BackupService {
	return {
		exportCompendium: async () => ({ ok: false, error: "Export isn't implemented yet." }),
		backupNow: async () => ({ ok: false, error: "Backups aren't implemented yet." }),
		listBackups: async () => [],
		restoreBackup: async () => ({ ok: false, error: "Restore isn't implemented yet." }),
		maybeDailyBackup: async () => {},
		backupOnQuit: async () => {},
	};
}
