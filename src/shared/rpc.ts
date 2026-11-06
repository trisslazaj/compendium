// The one list of calls the UI can make into the main process, typed on both sides.
// src/core/app.ts implements CoreApi; src/bun/index.ts registers it with Electrobun's RPC;
// src/ui/rpc.ts calls it. Plain data only: everything here must survive JSON.

export interface AppInfo {
	name: string;
	version: string;
	channel: string;
	dataDir: string;
	dbPath: string;
	sqliteVersion: string;
	schemaVersion: number;
	/** Snapshot taken before this launch's migrations, if any. */
	snapshot: string | null;
}

export interface KeyFieldStatus {
	account: string;
	label: string;
	saved: boolean;
}

export interface SourceStatus {
	id: string;
	name: string;
	covers: string[];
	keyless: boolean;
	/** Keyless, or every key saved. */
	enabled: boolean;
	keys: KeyFieldStatus[];
	getKeyUrl?: string;
	note?: string;
}

export interface SettingsView {
	backupDir: string | null;
	theme: "dark" | "light";
}

export type Result = { ok: true } | { ok: false; error: string };

export interface CoreApi {
	getAppInfo(p: Record<string, never>): Promise<AppInfo>;
	getSources(p: Record<string, never>): Promise<SourceStatus[]>;
	/** Saves an API key to the Keychain. The key is never sent back to the UI. */
	saveKey(p: { account: string; value: string }): Promise<Result>;
	removeKey(p: { account: string }): Promise<Result>;
	getSettings(p: Record<string, never>): Promise<SettingsView>;
	/** Opens the system folder picker and stores the choice as the backup folder. */
	chooseBackupFolder(p: Record<string, never>): Promise<{ backupDir: string | null }>;
	revealInFinder(p: { target: "dataFolder" | "backupFolder" }): Promise<Result>;
	/** Opens a source's "get an API key" page in the default browser. */
	openKeyPage(p: { sourceId: string }): Promise<Result>;
}

export type CoreMethod = keyof CoreApi;
export type ParamsOf<M extends CoreMethod> = Parameters<CoreApi[M]>[0];
export type ResultOf<M extends CoreMethod> = Awaited<ReturnType<CoreApi[M]>>;

/** CoreApi reshaped into Electrobun's { params, response } request schema. */
export type CoreRequests = { [M in CoreMethod]: { params: ParamsOf<M>; response: ResultOf<M> } };

/** Menu bar shortcuts, sent from the main process to the UI. */
export const MENU_ACTIONS = ["palette", "library", "tiers", "browse", "stats", "import", "settings"] as const;
export type MenuAction = (typeof MENU_ACTIONS)[number];

export interface UiMessages {
	menu: { action: MenuAction };
}
