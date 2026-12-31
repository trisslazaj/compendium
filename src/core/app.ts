import { existsSync } from "node:fs";
import { z, ZodError } from "zod";
import type { AppInfo, CoreApi, GlobalBarSetting, GlobalBarView, SourceStatus } from "../shared/rpc";
import { CoverError, createCoverRefill, removeCover, setCover } from "./covers";
import { getKinds, libraryKindCounts, readCustomKinds, saveCustomKinds } from "./customKinds";
import { inspectSqlite, transaction, type Db } from "./db/database";
import { currentSchemaVersion } from "./db/migrate";
import type { Clock } from "./db/time";
import * as entries from "./entries";
import { Status, UnknownKindError } from "./kinds";
import { listLibrary, mediumGroups, moveInTier, tiers } from "./library";
import type { FetchFn } from "./net/http";
import { InvalidSecretError, isSecretAccount, type SecretStore } from "./secrets";
import { getAliases, getSetting, readGlobalBar, resetFindPlaces, saveAliases, saveFindPlaces, saveGlobalBar, saveMediumGroups, savePalettePrefixes, saveTierHeader, saveTiers, setSetting } from "./settings";
import { DEFAULT_FIND_PLACES, findUrl } from "../shared/find";
import { pick } from "./pick";
import { applyPreset, offerPreset, PRESETS } from "./presets";
import { keyNeeds } from "./keyNeeds";
import { SOURCES } from "./sources/catalog";
import { getWorkRow, insertManualWork, toWorkView, updateWorkFields } from "./works";
import { backupFolder, createBackupService, type BackupService } from "./backup";
import { getBackdrop, keepBackdrop, setBackdrop } from "./backdrop";
import { getDiary, getHome } from "./home";
import { createImportService } from "./import/service";
import { createSourceService, type SourceServiceDeps } from "./sources/service";
import { getStats } from "./stats";
import * as relations from "./relations";
import type { ImportOrigin } from "../shared/rpc";
import { listRoughlyWhen, setRoughDate } from "./roughlyWhen";
import { createCommands } from "./command";
import { changeBoard, readBoard } from "./board";
import { changeIntent } from "./intent";
import { createStacks } from "./series";
import { createClipService, linkInClip } from "./clips";

/** OS actions the core asks the shell for, so the core stays independent of Electrobun. */
export interface Shell {
	pickFolder(): Promise<string | null>;
	pickImageFile(): Promise<string | null>;
	/** A text/markdown file for COMPENDIUM, a ZIP or folder for Letterboxd, a text file for Backloggd. */
	pickImportFile(origin: ImportOrigin): Promise<string | null>;
	reveal(path: string): void;
	openExternal(url: string): void;

	// Export everything and restore from a file. Optional, so test shells needn't stub them;
	// without one, the picker answers "nothing chosen".
	/** A folder to write the export ZIP into, starting in `startingFolder`. */
	pickExportFolder?(startingFolder: string): Promise<string | null>;
	/** A .json backup or an export .zip, starting in `startingFolder`. */
	pickRestoreFile?(startingFolder: string): Promise<string | null>;

	/** The system-wide command bar. Only the app has one (src/bun/globalBar.ts): tests and the browser preview leave it out. */
	globalBar?: GlobalBarShell;
}

/** What the core asks of the system-wide command bar. The setting itself is stored by the core (settings.ts). */
export interface GlobalBarShell {
	/** Registers, re-registers or drops the shortcut to match the setting. Answers why it couldn't, or null. */
	apply(setting: GlobalBarSetting): string | null;
	/** Lets go of the shortcut while Settings records a new one (true), and takes it back (false). */
	hold(on: boolean): void;
	/** Why the shortcut isn't working now (null when it is, or it's off), and whether macOS lets Compendium see other apps' keys. */
	status(): { error: string | null; trusted: boolean | null };
	/** Hides the bar and gives focus back to the app you were in. */
	hide(): void;
	/** Hides the bar, brings the main window forward and shows this page there. */
	open(to: string): void;
}

/** System Settings › Privacy & Security › Accessibility. */
const ACCESSIBILITY_SETTINGS = "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";

/** A page of the app, as the bar asks the main window to show it: "/work/…", never a URL. */
const AppPath = z.string().max(500).regex(/^\/(?!\/)[^\s\\]*$/, "Not a page of the app.");

export interface CoreDeps {
	db: Db;
	secrets: SecretStore;
	shell: Shell;
	app: { name: string; version: string; channel: string; dataDir: string; dbPath: string; snapshot: string | null };
	clock?: Clock;
	/** Injected in tests, so cover downloads never touch the network. */
	fetch?: FetchFn;
	/** Rate-limit status for the window's rate-limit line. */
	onQueue?: SourceServiceDeps["onQueue"];
	/** The main process passes its own, so it can also run the daily and on-quit backups. */
	backups?: BackupService;
	/** Tells the window to refetch these query keys (covers that landed in the background). */
	onInvalidate?: (keys: string[]) => void;
	/** The app passes true: covers a restore left to download, and hadn't finished before you quit, download again at launch. */
	refillCoversAtStart?: boolean;
}

/** Turns expected failures into readable messages for the UI; anything else is a real bug and is rethrown. */
function userError(e: unknown): string {
	if (e instanceof entries.EntryError || e instanceof CoverError || e instanceof UnknownKindError) return e.message;
	if (e instanceof ZodError) return e.issues.map((i) => i.message).join("; ");
	throw e;
}

const AccountParam = z.object({ account: z.string() });
const SaveKeyParams = z.object({ account: z.string(), value: z.string().max(10_000) });
const RevealParams = z.object({ target: z.enum(["dataFolder", "backupFolder"]) });

export function createCore(deps: CoreDeps): CoreApi {
	const { db, secrets, shell } = deps;
	const ctx = { db, clock: deps.clock, origin: "app" as const };
	const coverCtx = { db, dataDir: deps.app.dataDir, clock: deps.clock, fetch: deps.fetch };
	// One delayed retry per burst of unsuccessful game adds. A refill never reschedules itself.
	let retry: ReturnType<typeof setTimeout> | undefined;
	const onCoverMiss = () => {
		if (retry || !deps.refillCoversAtStart) return;
		retry = setTimeout(() => {
			retry = undefined;
			coverRefill.start();
		}, 60_000);
		retry.unref?.();
	};
	const sources = createSourceService({ db, dataDir: deps.app.dataDir, secrets, clock: deps.clock, fetch: deps.fetch, onQueue: deps.onQueue, onCoverMiss, onAdding: () => deps.onInvalidate?.(["library"]) });
	const backups = deps.backups ?? createBackupService({ db, dataDir: deps.app.dataDir, appVersion: deps.app.version, clock: deps.clock });
	// The spec backs up after every import commit, so a bad import can always be undone.
	const imports = createImportService({ db, sources, clock: deps.clock, afterCommit: async () => void (await backups.backupNow({})) });
	// Which series your titles are in, asked in the background: everything once, then each one you add.
	let asking: Promise<void> | null = null;
	const askSeries = () => {
		if (!deps.refillCoversAtStart) return;
		asking = (asking ?? Promise.resolve())
			.then(() => sources.fillSeries())
			.then((found) => void (found && deps.onInvalidate?.(["library", "work"])))
			.catch(() => {}); // the database closed on quitting
	};
	askSeries();
	const addFromHit: CoreApi["addFromHit"] = async (p) => {
		const r = await sources.addFromHit(p);
		if (r.ok) askSeries();
		return r;
	};
	// Commands in the ⌘K bar add from the sources through the palette's own add path.
	const commands = createCommands({ db, clock: deps.clock, dataDir: deps.app.dataDir, addFromHit });
	// Covers a JSON restore couldn't bring download in the background, through the source service's
	// image cache and rate limiters; each batch that lands refreshes the views that show covers.
	const coverRefill = createCoverRefill({
		db,
		dataDir: deps.app.dataDir,
		store: (workId, url) => sources.storeCover(workId, url, true),
		onChange: () => deps.onInvalidate?.(["library", "tiers", "work", "palette", "roughlyWhen"]),
	});
	if (deps.refillCoversAtStart) coverRefill.start();
	const changeStack = createStacks(db);
	// The Commonplace (src/core/clips.ts): notes and their pictures, which live in clips/ in the data folder.
	const clips = createClipService({ db, dataDir: deps.app.dataDir, clock: deps.clock });
	// The pickers start in the backup folder when it exists (a chosen folder on an unplugged drive may not).
	const backupStart = () => {
		const dir = backupFolder(db, deps.app.dataDir);
		return existsSync(dir) ? dir : deps.app.dataDir;
	};
	// The command bar as Settings shows it: the stored setting, and how it's going right now.
	const globalBarView = (): GlobalBarView => ({
		...readGlobalBar(db),
		available: Boolean(shell.globalBar),
		...(shell.globalBar?.status() ?? { error: null, trusted: null }),
	});

	return {
		async getAppInfo(): Promise<AppInfo> {
			return {
				...deps.app,
				sqliteVersion: inspectSqlite(db).version,
				schemaVersion: currentSchemaVersion(db),
			};
		},

		async getSources(): Promise<SourceStatus[]> {
			return Promise.all(
				SOURCES.map(async (s) => {
					const keys = await Promise.all(
						s.keys.map(async (k) => ({ account: k.account, label: k.label, saved: (await secrets.get(k.account)) !== null })),
					);
					return {
						id: s.id,
						name: s.name,
						covers: s.covers,
						keyless: s.keys.length === 0,
						enabled: keys.every((k) => k.saved),
						keys,
						getKeyUrl: s.getKeyUrl,
						note: s.note,
						site: s.site,
						credit: s.credit,
					};
				}),
			);
		},

		async saveKey(p) {
			const { account, value } = SaveKeyParams.parse(p);
			if (!isSecretAccount(account)) return { ok: false, error: `Unknown key "${account}".` };
			try {
				await secrets.set(account, value);
				return { ok: true };
			} catch (e) {
				if (e instanceof InvalidSecretError) return { ok: false, error: e.message };
				throw e;
			}
		},

		async removeKey(p) {
			const { account } = AccountParam.parse(p);
			if (!isSecretAccount(account)) return { ok: false, error: `Unknown key "${account}".` };
			await secrets.delete(account);
			return { ok: true };
		},

		async getSettings() {
			return { backupDir: getSetting(db, "backup_dir"), theme: getSetting(db, "theme") };
		},

		async chooseBackupFolder() {
			const picked = await shell.pickFolder();
			if (picked) setSetting(db, "backup_dir", picked);
			return { backupDir: getSetting(db, "backup_dir") };
		},

		async revealInFinder(p) {
			const { target } = RevealParams.parse(p);
			const path = target === "dataFolder" ? deps.app.dataDir : getSetting(db, "backup_dir");
			if (!path) return { ok: false, error: "No backup folder chosen yet." };
			shell.reveal(path);
			return { ok: true };
		},

		async openKeyPage(p) {
			const { sourceId } = z.object({ sourceId: z.string() }).parse(p);
			// Only URLs from the source catalog can be opened, never one sent by the UI.
			const url = SOURCES.find((s) => s.id === sourceId)?.getKeyUrl;
			if (!url) return { ok: false, error: "That source has no key page." };
			shell.openExternal(url);
			return { ok: true };
		},

		async openSourceSite(p) {
			const { sourceId } = z.object({ sourceId: z.string() }).parse(p);
			const url = SOURCES.find((s) => s.id === sourceId)?.site;
			if (!url) return { ok: false, error: "Unknown source." };
			shell.openExternal(url);
			return { ok: true };
		},

		async openSourcePage(p) {
			const { workId } = z.object({ workId: z.string() }).parse(p);
			const url = getWorkRow(db, workId)?.source_url;
			if (!url || !/^https?:\/\//i.test(url)) return { ok: false, error: "This work has no source page." };
			shell.openExternal(url);
			return { ok: true };
		},

		// --- kinds -----------------------------------------------------------------------

		async listKinds() {
			return { kinds: [...getKinds(db).all], custom: readCustomKinds(db), works: libraryKindCounts(db) };
		},

		async saveCustomKinds(p) {
			return saveCustomKinds(db, p?.kinds);
		},

		// --- settings editors and presets (src/core/settings.ts, src/core/presets.ts) ----------
		// The checks live in those files; each answers { ok } or a sentence to show.

		async getPresets() {
			return { presets: [...PRESETS], chosen: getSetting(db, "preset"), offer: offerPreset(db) };
		},

		async applyPreset(p) {
			return applyPreset(db, z.object({ presetId: z.string() }).parse(p).presetId);
		},

		getTierHeader: async () => getSetting(db, "tier_header"),
		saveTierHeader: async (p) => saveTierHeader(db, p),
		saveTiers: async (p) => saveTiers(db, p?.tiers),
		saveMediumGroups: async (p) => saveMediumGroups(db, p?.groups),
		getAliases: async () => getAliases(db),
		saveAliases: async (p) => saveAliases(db, p?.aliases),
		savePalettePrefixes: async (p) => savePalettePrefixes(db, p?.prefixes),
		keyNeeds: async () => keyNeeds(secrets),

		// --- library ---------------------------------------------------------------------

		async getLibraryMeta() {
			const kinds = getKinds(db);
			return {
				groups: mediumGroups(db, kinds),
				tiers: getSetting(db, "tiers"),
				kinds: [...kinds.all],
				prefixes: getSetting(db, "palette_prefixes"),
			};
		},

		async listLibrary(p) {
			return listLibrary(db, p);
		},

		async getWork(p) {
			const { workId } = z.object({ workId: z.string() }).parse(p);
			const row = getWorkRow(db, workId);
			if (!row) return null;
			const entry = entries.getEntryForWork(db, workId);
			const kinds = getKinds(db);
			return {
				work: toWorkView(row, kinds),
				entry: entry ? entries.toEntryView(entry, kinds.info(row.kind).unit) : null,
				history: entry ? entries.listHistory(db, entry.id) : [],
			};
		},

		async addManual(p) {
			const { status } = z.object({ status: Status }).parse({ status: p.status });
			let workId: string;
			try {
				workId = transaction(db, () => {
					const id = insertManualWork(db, p.work, deps.clock);
					entries.insertEntry(ctx, id, { status });
					return id;
				});
			} catch (e) {
				return { ok: false, error: userError(e) };
			}
			if (!p.cover) return { ok: true, workId };
			try {
				await setCover(coverCtx, workId, p.cover);
				return { ok: true, workId };
			} catch (e) {
				// The work is added either way; the cover can be retried from its page.
				return { ok: true, workId, coverError: userError(e) };
			}
		},

		async updateWork(p) {
			try {
				if (Object.keys(p.patch ?? {}).length) transaction(db, () => updateWorkFields(db, p.workId, p.patch, deps.clock));
				if (p.cover && "remove" in p.cover) removeCover(coverCtx, p.workId);
				else if (p.cover) await setCover(coverCtx, p.workId, p.cover);
				return { ok: true };
			} catch (e) {
				return { ok: false, error: userError(e) };
			}
		},

		async updateEntry(p) {
			try {
				const r = entries.updateEntry(ctx, p.entryId, p.patch);
				return { ok: true, entry: r.entry, confirmRating: r.confirmRating || undefined };
			} catch (e) {
				return { ok: false, error: userError(e) };
			}
		},

		async bumpProgress(p) {
			try {
				const delta = z.union([z.literal(1), z.literal(0.5)]).parse(p.delta);
				const r = entries.bumpProgress(ctx, p.entryId, delta);
				return { ok: true, entry: r.entry, reachedEnd: r.reachedEnd };
			} catch (e) {
				return { ok: false, error: userError(e) };
			}
		},

		async startReread(p) {
			try {
				return { ok: true, entry: entries.startReread(ctx, p.entryId) };
			} catch (e) {
				return { ok: false, error: userError(e) };
			}
		},

		async deleteEntry(p) {
			entries.deleteEntry(db, z.object({ entryId: z.string() }).parse(p).entryId);
			return { ok: true };
		},

		async tiers(p) {
			return tiers(db, z.object({ lovedOnly: z.boolean() }).parse(p).lovedOnly);
		},

		async pickImageFile() {
			return { path: await shell.pickImageFile() };
		},

		// --- home, sources, import, backup, stats ------------------------------------------
		// Services are wired method by method, so nothing internal is ever exposed over RPC.

		getContents: (p) => sources.getContents(p),
		getHome: async () => getHome(db, deps.clock),
		getBackdrop: async () => getBackdrop(coverCtx),
		setBackdrop: async (p) => setBackdrop(coverCtx, p),
		async pickBackdrop() {
			const path = await shell.pickImageFile();
			try {
				if (path) await keepBackdrop(coverCtx, path);
				return { ok: true };
			} catch (e) {
				return { ok: false, error: userError(e) };
			}
		},

		searchPlan: (p) => sources.searchPlan(p),
		searchLibrary: (p) => sources.searchLibrary(p),
		searchSource: (p) => sources.searchSource(p),
		cancel: (p) => sources.cancel(p),
		cacheImage: (p) => sources.cacheImage(p),
		previewHit: (p) => sources.previewHit(p),
		addFromHit,
		seriesCounts: (p) => sources.seriesCounts(p),
		openSeries: (p) => sources.openSeries(p),
		addFromSeries: (p) => sources.addFromSeries(p),
		rematchWork: (p) => sources.rematchWork(p),
		browseOptions: (p) => sources.browseOptions(p),
		browse: (p) => sources.browse(p),
		testSource: (p) => sources.testSource(p),

		// --- work relations: series, links, suggestions, "more from" (src/core/relations.ts) ----
		// Confirming a suggestion and adding a stored work need the source service (fetch, covers).

		getWorkRelations: async (p) => relations.getWorkRelations(db, z.object({ workId: z.string() }).parse(p).workId),
		getMoreFrom: async (p) => {
			const q = z.object({ creators: z.array(z.string().max(200)).max(100), excludeWorkId: z.string().nullable().optional() }).parse(p);
			return relations.moreFrom(db, q.creators, q.excludeWorkId ? [q.excludeWorkId] : []);
		},
		confirmLinkSuggestion: (p) => sources.confirmLinkSuggestion(p),
		dismissLinkSuggestion: async (p) => relations.dismissSuggestion(db, p),
		unlinkWorks: async (p) => relations.unlinkWorks(db, p),
		listSeries: async () => relations.listSeries(db),
		addToSeries: async (p) => relations.addToSeries(db, p),
		changeStack: async (p) => changeStack(p),
		removeFromSeries: async (p) => relations.removeFromSeries(db, p),
		addWorkToLibrary: (p) => sources.addWorkToLibrary(p),

		pickImportFile: async (p) => ({ path: await shell.pickImportFile(p.origin) }),
		startImport: (p) => imports.startImport(p),
		getImportSession: (p) => imports.getImportSession(p),
		listImportSessions: (p) => imports.listImportSessions(p),
		resolveImportItem: (p) => imports.resolveImportItem(p),
		commitImport: (p) => imports.commitImport(p),
		listReview: (p) => imports.listReview(p),
		decideReviewItem: (p) => imports.decideReviewItem(p),
		rematchReview: (p) => imports.rematchReview(p),

		exportCompendium: (p) => backups.exportCompendium(p),
		backupNow: (p) => backups.backupNow(p),
		listBackups: (p) => backups.listBackups(p),
		// --- export everything and restore from a file (src/core/backup.ts) ---------------
		// The pickers only choose; the export and the restore run in their own calls, so the window
		// can show it's busy while they work.

		pickExportFolder: async () => ({ path: (await shell.pickExportFolder?.(backupStart())) ?? null }),
		exportEverything: (p) => backups.exportEverything(p),
		pickRestoreFile: async () => ({ path: (await shell.pickRestoreFile?.(backupStart())) ?? null }),

		async restoreBackup(p) {
			const r = await backups.restoreBackup(p);
			if (!r.ok) return r;
			// After a JSON backup, every cover that isn't on disk downloads again (none, after a ZIP).
			const coversDownloading = coverRefill.start();
			return coversDownloading ? { ok: true, coversDownloading } : { ok: true };
		},

		getStats: async (p) => getStats(db, p),

		// --- the full diary and the order inside a tier (src/core/home.ts, src/core/library.ts) ---

		getDiary: async (p) => getDiary(db, p, deps.clock),

		async moveInTier(p) {
			try {
				const { entryId, beforeId } = z.object({ entryId: z.string(), beforeId: z.string().nullable() }).parse(p);
				moveInTier(db, entryId, beforeId);
				return { ok: true };
			} catch (e) {
				return { ok: false, error: userError(e) };
			}
		},

		// --- "Roughly when?": rough finish dates (src/core/roughlyWhen.ts) ---------------------

		listRoughlyWhen: async () => ({ items: listRoughlyWhen(db) }),

		async setRoughDate(p) {
			try {
				return { ok: true, finishedOn: setRoughDate(ctx, p) };
			} catch (e) {
				return { ok: false, error: userError(e) };
			}
		},

		// --- commands in the ⌘K bar (src/core/command.ts) -----------------------------------------
		// The preview and the run come from one plan; undo only ever reaches the last command.

		planCommand: async (p) => commands.plan(p),
		runCommand: (p) => commands.run(p),
		undoCommand: async (p) => commands.undo(p),

		// --- the system-wide command bar (src/bun/globalBar.ts) ------------------------------------
		// The setting is stored here; the shell registers the shortcut and runs the bar's window.

		getGlobalBar: async () => globalBarView(),

		async setGlobalBar(p) {
			const r = saveGlobalBar(db, p, (s) => shell.globalBar?.apply(s) ?? null);
			return r.ok ? { ok: true, view: globalBarView() } : { ok: false, error: r.error, view: globalBarView() };
		},

		async holdGlobalShortcut(p) {
			shell.globalBar?.hold(z.object({ hold: z.boolean() }).parse(p).hold);
			return { ok: true };
		},

		async openAccessibilitySettings() {
			shell.openExternal(ACCESSIBILITY_SETTINGS);
			return { ok: true };
		},

		async hideBar() {
			shell.globalBar?.hide();
			return { ok: true };
		},

		async openInMainWindow(p) {
			shell.globalBar?.open(z.object({ to: AppPath }).parse(p).to);
			return { ok: true };
		},

		// --- clips (commonplace) (src/core/clips.ts) ---------------------------------------------
		// A note is a clip in the code. Each call answers { ok } or a sentence; Undo reaches the last delete.

		getBoard: async () => readBoard(db),
		changeBoard: async (p) => {
			try {
				changeBoard(db, p);
				return { ok: true };
			} catch (e) {
				return { ok: false, error: e instanceof Error ? e.message : String(e) };
			}
		},
		changeIntent: async (p) => changeIntent({ db, dataDir: deps.app.dataDir, clock: deps.clock }, p),
		listClips: (p) => clips.listClips(p),
		clipsForWork: (p) => clips.clipsForWork(p),
		createClip: (p) => clips.createClip(p),
		updateClip: (p) => clips.updateClip(p),
		deleteClip: (p) => clips.deleteClip(p),
		undoDeleteClip: (p) => clips.undoDeleteClip(p),
relateClips: (p) => clips.relateClips(p),
unrelateClips: (p) => clips.unrelateClips(p),
getClipMap: (p) => clips.getClipMap(p),
		// Only a link that's really in that note's words, never any URL the window sends.
		async openClipLink(p) {
			const { id, url } = z.object({ id: z.string().max(200), url: z.string().max(4000) }).parse(p);
			const link = linkInClip(db, id, url);
			if (!link) return { ok: false, error: "That link isn't in the note any more." };
			shell.openExternal(link);
			return { ok: true };
		},


		// --- pick --- (src/core/pick.ts): one work to start, and why.
		pick: async (p) => pick(db, p, { now: deps.clock }),

		// --- where to find --- (src/shared/find.ts): search links by kind.
		async getFindPlaces() {
			const places = getSetting(db, "find_places");
			return { places, isDefault: JSON.stringify(places) === JSON.stringify(DEFAULT_FIND_PLACES) };
		},
		saveFindPlaces: async (p) => saveFindPlaces(db, p?.places),
		resetFindPlaces: async () => resetFindPlaces(db),

		async openFindPlace(p) {
			const q = z
				.object({ place: z.string().max(100), title: z.string().trim().min(1).max(500), creator: z.string().max(200).nullable().optional(), year: z.number().int().nullable().optional() })
				.parse(p);
			// The link comes from the stored place; the window only names it.
			const place = getSetting(db, "find_places").find((x) => x.name === q.place);
			const url = place && findUrl(place, q);
			if (!url) return { ok: false, error: "That place isn't in your list any more." };
			shell.openExternal(url);
			return { ok: true };
		},
	};
}
