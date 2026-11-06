// The one list of calls the UI can make into the main process, typed on both sides.
// src/core/app.ts implements CoreApi; src/bun/index.ts registers it with Electrobun's RPC;
// src/ui/rpc.ts calls it. Plain data only: everything here must survive JSON.

// --- vocabulary ------------------------------------------------------------------

export type Kind =
	| "movie"
	| "show"
	| "anime"
	| "manga"
	| "manhwa"
	| "manhua"
	| "light_novel"
	| "web_novel"
	| "book"
	| "comic"
	| "game"
	| "album";

export type Status = "in_progress" | "caught_up" | "on_hold" | "revisit" | "hiatus" | "dropped" | "backlog" | "completed";
export type Unit = "episode" | "chapter" | "volume" | "page" | "track" | "none";
export type ReleaseStatus = "releasing" | "finished" | "hiatus" | "cancelled" | "upcoming";
export type Sort = "updated" | "title" | "rating" | "year" | "added";

export interface Creator {
	name: string;
	role: string;
}

export interface WorkDetails {
	cast?: { name: string; character?: string }[];
	runtime_minutes?: number;
	network?: string;
	platforms?: string[];
	tracks?: { n: number; title: string; seconds?: number }[];
	pages?: number;
	magazine?: string;
}

export interface MediumGroup {
	id: string;
	name: string;
	kinds: Kind[];
}

export interface Tier {
	rating: number;
	label: string;
}

// --- views -------------------------------------------------------------------------

export interface Progress {
	season: number | null;
	value: number | null;
	unit: Unit | null;
	text: string | null;
}

/** Everything a cover card and the status bar need. */
export interface EntryCard {
	entryId: string;
	workId: string;
	kind: Kind;
	groupId: string;
	title: string;
	year: number | null;
	creator: string | null;
	thumb: string | null; // appdata:// URL, or null for a placeholder
	coverColor: string | null;
	status: Status;
	progressLabel: string | null;
	rating: number | null;
	provisional: boolean;
	loved: boolean;
	needsWhy: boolean;
	rereading: boolean;
	timesCompleted: number;
	updatedAt: string;
}

export interface WorkView {
	id: string;
	kind: Kind;
	title: string;
	altTitles: string[];
	year: number | null;
	releaseDate: string | null;
	releaseStatus: ReleaseStatus | null;
	creators: Creator[];
	genres: string[];
	tags: string[];
	synopsis: string | null;
	country: string | null;
	totalUnits: number | null;
	unit: Unit;
	seasonEpisodes: number[] | null;
	details: WorkDetails;
	cover: { thumb: string | null; full: string | null };
	coverColor: string | null;
	source: string;
	sourceUrl: string | null;
	editable: boolean; // manual works: every field; sourced works: per-field overrides (M2)
	createdAt: string;
	updatedAt: string;
}

export interface EntryView {
	id: string;
	workId: string;
	status: Status;
	progress: Progress;
	progressLabel: string | null;
	rating: number | null;
	provisional: boolean;
	loved: boolean;
	why: string | null;
	note: string | null;
	owned: boolean;
	startedOn: string | null;
	finishedOn: string | null;
	timesCompleted: number;
	statusChangedAt: string;
	createdAt: string;
	updatedAt: string;
}

export interface HistoryEvent {
	id: string;
	type: string;
	from: unknown;
	to: unknown;
	at: string;
	origin: string;
}

export interface TierGroup {
	id: string;
	name: string;
	cards: EntryCard[];
}

export interface TierSection {
	rating: number;
	label: string;
	groups: TierGroup[];
}

// --- inputs ------------------------------------------------------------------------

export interface EntryPatch {
	status?: Status;
	progress?: Partial<Progress> | null;
	rating?: number | null;
	provisional?: boolean;
	loved?: boolean;
	why?: string | null;
	note?: string | null;
	owned?: boolean;
	startedOn?: string | null;
	finishedOn?: string | null;
}

export interface WorkInput {
	title: string;
	kind: Kind;
	altTitles?: string[];
	releaseDate?: string | null; // YYYY, YYYY-MM or YYYY-MM-DD
	releaseStatus?: ReleaseStatus | null;
	creators?: Creator[];
	unit?: Unit | null;
	totalUnits?: number | null;
	seasonEpisodes?: number[] | null;
	synopsis?: string | null;
	genres?: string[];
	details?: WorkDetails;
}

export type CoverInput = { path: string } | { url: string };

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

export interface LibraryQuery {
	status: Status | "all";
	group?: string | null;
	kind?: Kind | null;
	q?: string;
	sort: Sort;
}

export interface CoreApi {
	// app and settings (M0)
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

	// library (M1)
	getLibraryMeta(p: Record<string, never>): Promise<{ groups: MediumGroup[]; tiers: Tier[] }>;
	listLibrary(p: LibraryQuery): Promise<{ cards: EntryCard[]; counts: Record<Status | "all", number> }>;
	getWork(p: { workId: string }): Promise<{ work: WorkView; entry: EntryView | null; history: HistoryEvent[] } | null>;
	addManual(p: { work: WorkInput; status: Status; cover?: CoverInput }): Promise<
		{ ok: true; workId: string; coverError?: string } | { ok: false; error: string }
	>;
	updateWork(p: { workId: string; patch: Partial<WorkInput>; cover?: CoverInput | { remove: true } }): Promise<Result>;
	updateEntry(p: { entryId: string; patch: EntryPatch }): Promise<
		{ ok: true; entry: EntryView; confirmRating?: boolean } | { ok: false; error: string }
	>;
	bumpProgress(p: { entryId: string; delta: 1 | 0.5 }): Promise<
		{ ok: true; entry: EntryView; reachedEnd: boolean } | { ok: false; error: string }
	>;
	startReread(p: { entryId: string }): Promise<{ ok: true; entry: EntryView } | { ok: false; error: string }>;
	deleteEntry(p: { entryId: string }): Promise<Result>;
	tiers(p: { lovedOnly: boolean }): Promise<{ tiers: TierSection[]; unrated: TierGroup[] }>;
	/** Opens the system file picker for a cover image. */
	pickImageFile(p: Record<string, never>): Promise<{ path: string | null }>;
}

export type CoreMethod = keyof CoreApi;
export type ParamsOf<M extends CoreMethod> = Parameters<CoreApi[M]>[0];
export type ResultOf<M extends CoreMethod> = Awaited<ReturnType<CoreApi[M]>>;

/** CoreApi reshaped into Electrobun's { params, response } request schema. */
export type CoreRequests = { [M in CoreMethod]: { params: ParamsOf<M>; response: ResultOf<M> } };

/** Menu bar shortcuts, sent from the main process to the UI. */
export const MENU_ACTIONS = ["palette", "library", "tiers", "browse", "stats", "import", "settings", "add"] as const;
export type MenuAction = (typeof MENU_ACTIONS)[number];

export interface UiMessages {
	menu: { action: MenuAction };
}
