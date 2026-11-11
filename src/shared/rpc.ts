// The one list of calls the UI can make into the main process, typed on both sides.
// src/core/app.ts implements CoreApi; src/bun/index.ts registers it with Electrobun's RPC;
// src/ui/rpc.ts calls it. Plain data only: everything here must survive JSON.

// --- vocabulary ------------------------------------------------------------------

/** The 12 kinds Compendium ships with. The source adapters only ever produce these. */
export type BuiltinKind =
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

/**
 * A kind id: a built-in one, or a custom kind you added (settings key custom_kinds), like "podcast".
 * Deliberately open: whatever needs to know about a kind asks the registry in src/shared/kinds.ts,
 * which answers for any id, even one that's since been removed.
 */
export type Kind = string;

export type CoverShape = "portrait" | "square";

/** A kind you added yourself (settings key custom_kinds). Manual-only: no source searches it. */
export interface CustomKind {
	/** a-z, 0-9 and _, starting with a letter, never a built-in id. Stored in works.kind, so it never changes. */
	id: string;
	/** As menus show it: "Podcast", "Board Game". */
	name: string;
	/** "Podcasts", "Board Games". */
	plural: string;
	/** What a new work of this kind counts progress in. */
	unit: Unit;
	/** The diary verb: "Listened to", "Played". */
	verb: string;
	/** What finishing one is called in the diary. "Finished" when left out. */
	finishVerb?: string;
	coverShape: CoverShape;
}

/** Everything the app knows about one kind. Built by the registry in src/shared/kinds.ts. */
export interface KindInfo {
	id: Kind;
	/** Title Case, for menus, badges and headings: "Light Novel". */
	label: string;
	/** "Light Novels" */
	pluralLabel: string;
	/** Lowercase, for sentences: "1 light novel", "3 light novels". */
	noun: string;
	nounPlural: string;
	/** Progress in the diary: "Read Ch. 42", "Watched Ep. 3", "Listened to Track 4". */
	verb: string;
	/** Finishing one in the diary: "Finished", "Watched", "Listened". */
	finishVerb: string;
	/** A second pass, for "Start Reread" and the tag on a card: "Reread", "Rewatch", "Replay". */
	again: string;
	/** Starting a second pass in the diary: "Started a reread", "Listening again". */
	rereadPhrase: string;
	/** What a new work of this kind counts progress in. */
	unit: Unit;
	coverShape: CoverShape;
	/** The role a hand-made work's first creator starts with: author, director, developer… */
	role: string;
	builtin: boolean;
}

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
	createdAt: string;
	finishedOn: string | null;
	totalUnits: number | null;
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

// --- sources, search and browse (M2+) ---------------------------------------------

export type SourceId =
	| "kitsu"
	| "tvmaze"
	| "tmdb"
	| "igdb"
	| "hardcover"
	| "openlibrary"
	| "mangaupdates"
	| "musicbrainz"
	| "lastfm"
	| "manual";

/** A title from a source, before (or regardless of) being in your library. */
export interface CatalogHit {
	source: SourceId;
	sourceId: string;
	kind: BuiltinKind;
	/** "heuristic" when the kind was guessed (e.g. MangaUpdates "Novel" → light or web novel). */
	kindFrom: "source" | "heuristic";
	title: string;
	altTitles: string[];
	year: number | null;
	/** Remote cover URLs. The UI never loads these directly: it asks cacheImage() for a local copy. */
	coverUrl: string | null;
	thumbUrl: string | null;
	creators: Creator[];
	/** One short line for cards and rows: "TV series · 2008", "12 volumes", "Album". */
	subtitle: string | null;
	/** Filled in by the core: is this already in your library? */
	inLibrary: { workId: string; entryId: string | null } | null;
}

export interface HitRef {
	source: SourceId;
	sourceId: string;
	kind: BuiltinKind;
}

export type BrowseSort = "trending" | "popular" | "top_rated" | "new";

export interface BrowseQuery {
	group: string; // medium group id from medium_groups
	sort: BrowseSort;
	genre?: string | null;
	yearFrom?: number | null;
	yearTo?: number | null;
	/** Music only: a Last.fm tag such as "hip-hop". */
	tag?: string | null;
	/** Opaque; from the previous page's response. */
	cursor?: string | null;
}

export interface BrowseOptions {
	group: string;
	/** Sources that can browse this group right now. Empty when every one needs a key you haven't added. */
	sources: { id: SourceId; name: string }[];
	sorts: BrowseSort[];
	genres: string[];
	/** Keyed sources that would add browsing here, for the "add a key in Settings" hint. */
	missingKeys: { id: SourceId; name: string }[];
	note: string | null;
}

export interface SearchPlanItem {
	source: SourceId;
	name: string;
	kinds: BuiltinKind[];
}

// --- home, stats, import, backup ---------------------------------------------------

export interface DiaryLine {
	entryId: string;
	workId: string;
	title: string;
	kind: Kind;
	thumb: string | null;
	coverColor: string | null;
	/** "Read Ch. 42 · Loved · Rated ~★★★★½" */
	text: string;
}

export interface DiaryDay {
	day: string; // YYYY-MM-DD local
	label: string; // "Today", "Yesterday", "Tue 4 Nov"
	lines: DiaryLine[];
}

export interface HomeView {
	continue: EntryCard[]; // in progress, most recently updated first
	waiting: EntryCard[]; // caught up
	lately: DiaryDay[]; // the last 8 lines
	finished: EntryCard[]; // recently completed
	upNext: EntryCard[]; // backlog, oldest first
}

export interface StatsMonth {
	month: string; // YYYY-MM
	label: string; // "November"
	cards: EntryCard[];
}

export interface StatsView {
	year: number;
	years: number[]; // years with any dated completion, newest first
	/** "You finished 5 things in 2026: 3 books and 2 games. …" */
	lede: string;
	months: StatsMonth[]; // newest first
	/** One plain-language all-time line: "91 entries; 25 finished, 48 waiting in the backlog. …" */
	allTime: string;
	/** Short plain-language observations: top genre, ★ vs ♥ mismatches, drop rate… */
	notes: string[];
	undated: number; // finished entries with no finish date (imported)
}

export type ImportOrigin = "compendium" | "letterboxd" | "backloggd";

export interface ImportSessionView {
	id: string;
	origin: ImportOrigin;
	createdAt: string;
	committedAt: string | null;
	total: number;
	autoMatched: number;
	needsReview: number;
	resolved: number;
	skipped: number;
	/** Matching runs in the background; poll getImportSession while this is true. */
	matching: boolean;
	matchedSoFar: number;
}

export interface ImportItemView {
	id: string;
	lineNo: number;
	raw: string;
	title: string;
	kind: Kind;
	status: Status;
	rating: number | null;
	progressLabel: string | null;
	note: string | null;
	warnings: string[];
	state: "auto_matched" | "needs_review" | "resolved" | "skipped";
	candidates: CatalogHit[];
	/** What will be committed: a chosen hit, a hand-made work, or nothing. */
	choice: { hit: HitRef } | { manual: true } | { skip: true } | null;
	alreadyInLibrary: { workId: string } | null;
	/** Already written to the library by an earlier commit of this session. */
	committed: boolean;
}

/** An item on the Review screen: an import line Compendium wasn't sure about, from any import. */
export interface ReviewItemView extends ImportItemView {
	sessionId: string;
	origin: ImportOrigin;
	/** Sources are being searched for it right now (a re-match or an import still matching). */
	searching: boolean;
}

export type ImportChoice = { hit: HitRef } | { manual: true } | { skip: true };

export interface BackupInfo {
	path: string;
	at: string;
	bytes: number;
}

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
	/** Opens the work's page on its source (TVmaze, Kitsu…) in the default browser. Only the stored URL, never one from the UI. */
	openSourcePage(p: { workId: string }): Promise<Result>;

	// kinds
	/** Every kind (built-in, then custom) with its registry info; your custom kinds as stored; how many library works use each kind. */
	listKinds(p: Record<string, never>): Promise<{ kinds: KindInfo[]; custom: CustomKind[]; works: Record<Kind, number> }>;
	/** Replaces the custom kinds list. Refuses to remove a kind that works in your library still use. */
	saveCustomKinds(p: { kinds: CustomKind[] }): Promise<Result>;

	// library (M1)
	/**
	 * Medium groups (with a trailing "Other" group for kinds no group lists), tier labels, every kind
	 * with its registry info, and the palette's kind prefixes ("mg" → manga).
	 */
	getLibraryMeta(p: Record<string, never>): Promise<{ groups: MediumGroup[]; tiers: Tier[]; kinds: KindInfo[]; prefixes: Record<string, Kind> }>;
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
	// home (M1+)
	getHome(p: Record<string, never>): Promise<HomeView>;

	// sources, search and browse (M2, M6)
	/** Which sources a search for this scope fans out to. */
	searchPlan(p: { scope: Kind[] | "all" }): Promise<SearchPlanItem[]>;
	/** Instant local search over your library (titles, alt titles, creators). */
	searchLibrary(p: { q: string }): Promise<EntryCard[]>;
	searchSource(p: { source: SourceId; q: string; kinds: Kind[]; requestId: string }): Promise<{ hits: CatalogHit[]; error: string | null }>;
	/** Aborts a search or browse request and drops its queued work. */
	cancel(p: { requestId: string }): Promise<Result>;
	/** Downloads a remote cover into the image cache and returns an appdata:// URL (null if it can't). */
	cacheImage(p: { url: string }): Promise<{ src: string | null }>;
	/** Full details for a hit, as a WorkView, without adding it. */
	previewHit(p: HitRef): Promise<{ work: WorkView; inLibrary: { workId: string } | null } | { error: string }>;
	addFromHit(p: HitRef & { status: Status; rating?: number | null }): Promise<
		{ ok: true; workId: string; entryId: string } | { ok: false; error: string }
	>;
	/** Points a work (usually hand-made) at a source title: metadata and cover come from it, your entry stays. */
	rematchWork(p: { workId: string } & HitRef): Promise<Result>;
	browseOptions(p: { group: string }): Promise<BrowseOptions>;
	browse(p: BrowseQuery & { requestId: string }): Promise<{ hits: CatalogHit[]; cursor: string | null; error: string | null }>;
	/** The Settings "Test" button. */
	testSource(p: { sourceId: string }): Promise<Result>;

	// import (M3, M4)
	pickImportFile(p: { origin: ImportOrigin }): Promise<{ path: string | null }>;
	startImport(p: { origin: ImportOrigin; text?: string; path?: string }): Promise<{ ok: true; sessionId: string } | { ok: false; error: string }>;
	getImportSession(p: { sessionId: string }): Promise<{ session: ImportSessionView; items: ImportItemView[] } | null>;
	listImportSessions(p: Record<string, never>): Promise<ImportSessionView[]>;
	resolveImportItem(p: { itemId: string; choice: { hit: HitRef } | { manual: true } | { skip: true } }): Promise<Result>;
	/** Every import line still waiting for a decision, across all imports. */
	listReview(p: Record<string, never>): Promise<{ items: ReviewItemView[] }>;
	/** Decides one review item and adds it to the library straight away (skip just drops it). */
	decideReviewItem(p: { itemId: string; choice: ImportChoice }): Promise<{ ok: true; workId: string | null } | { ok: false; error: string }>;
	/** Searches the sources again for undecided items (all of them, or the ones given). Clear matches are added. */
	rematchReview(p: { itemIds?: string[] }): Promise<{ ok: true; count: number } | { ok: false; error: string }>;
	commitImport(p: { sessionId: string }): Promise<
		{ ok: true; created: number; updated: number; skipped: number; pending: number } | { ok: false; error: string }
	>;

	// export and backup (M3, M7)
	exportCompendium(p: Record<string, never>): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
	backupNow(p: Record<string, never>): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
	listBackups(p: Record<string, never>): Promise<BackupInfo[]>;
	restoreBackup(p: { path: string }): Promise<Result>;

	// stats (M5)
	getStats(p: { year: number | null; includeProvisional: boolean }): Promise<StatsView>;
}

export type CoreMethod = keyof CoreApi;
export type ParamsOf<M extends CoreMethod> = Parameters<CoreApi[M]>[0];
export type ResultOf<M extends CoreMethod> = Awaited<ReturnType<CoreApi[M]>>;

/** CoreApi reshaped into Electrobun's { params, response } request schema. */
export type CoreRequests = { [M in CoreMethod]: { params: ParamsOf<M>; response: ResultOf<M> } };

/** Menu bar shortcuts, sent from the main process to the UI. */
export const MENU_ACTIONS = ["palette", "home", "library", "tiers", "browse", "stats", "review", "import", "settings", "add", "back", "forward"] as const;
export type MenuAction = (typeof MENU_ACTIONS)[number];

export interface UiMessages {
	menu: { action: MenuAction };
	/** A source's queue backed up or recovered: "Kitsu is rate-limiting, 4 lookups queued". */
	queue: { source: string; name: string; queued: number; throttled: boolean };
	/** Something changed in the background (import matching progress, a refresh): refetch these query keys. */
	invalidate: { keys: string[] };
}
