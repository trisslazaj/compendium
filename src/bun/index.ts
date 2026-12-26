// Main process: opens the database, runs migrations, sets up the menu bar, creates the window and
// connects the UI's calls to the core. Everything here runs in Bun.
import Electrobun, { ApplicationMenu, BrowserView, BrowserWindow, Updater, Utils, type RPCSchema } from "electrobun/main";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createCore } from "../core/app";
import { createBackupService } from "../core/backup";
import { openDatabase, type Db } from "../core/db/database";
import { migrate, snapshotDatabase } from "../core/db/migrate";
import { keychainStore } from "../core/secrets";
import { MENU_ACTIONS, type CoreApi, type CoreRequests, type MenuAction, type UiMessages } from "../shared/rpc";
import { createGlobalBar, type GlobalBar } from "./globalBarNative";

const APP_NAME = "Compendium";
const IDENTIFIER = "io.github.trisslazaj.compendium";

const channel = (await Updater.localInfo.channel()) || "dev";
const version = (await Updater.localInfo.version()) || "0.0.0";
// Electrobun keeps each channel in its own folder, so dev builds never touch the real library:
// ~/Library/Application Support/io.github.trisslazaj.compendium/<channel>/
const dataDir = Utils.paths.userData;
const dbPath = join(dataDir, "compendium.db");
mkdirSync(dataDir, { recursive: true });

async function fatal(title: string, error: unknown): Promise<never> {
	const message = error instanceof Error ? error.message : String(error);
	console.error(`${title}: ${message}`);
	await Utils.showMessageBox({ type: "error", title: APP_NAME, message: title, detail: message, buttons: ["Quit"] });
	Utils.quit(1);
	throw error;
}

// 1. Database -------------------------------------------------------------------
let db: Db;
let snapshot: string | null = null;
try {
	db = openDatabase(dbPath);
	const result = migrate(db, {
		beforeMigrating: (from) => {
			snapshot = snapshotDatabase(db, join(dataDir, "snapshots"), `before-v${from}`);
		},
	});
	if (result.applied.length) console.log(`Migrated ${dbPath} from v${result.from} to v${result.to}`);
} catch (e) {
	await fatal("Compendium couldn't open its database.", e);
}

// 2. Core -----------------------------------------------------------------------
const backups = createBackupService({ db: db!, dataDir, appVersion: version });
let sendQueue: (s: { source: string; name: string; queued: number; throttled: boolean }) => void = () => {};
let sendInvalidate: (keys: string[]) => void = () => {};
const keychainService = channel === "stable" ? IDENTIFIER : `${IDENTIFIER}.${channel}`;

// The command bar you can open from any app (src/bun/globalBar.ts). Off by default: until it's
// turned on in Settings, nothing is registered and no window is made. Any failure in it is logged
// and the app carries on without it.
let globalBar: GlobalBar | null = null;
try {
	globalBar = createGlobalBar({ db: db!, bundleId: IDENTIFIER });
} catch (e) {
	console.error("[command bar] couldn't be set up:", e);
}

const core: CoreApi = createCore({
	db: db!,
	secrets: keychainStore(keychainService),
	shell: {
		async pickFolder() {
			const picked = await Utils.openFileDialog({
				canChooseFiles: false,
				canChooseDirectory: true,
				allowsMultipleSelection: false,
			});
			return picked.find((p) => p.trim() !== "") ?? null;
		},
		async pickImportFile(origin) {
			const picked = await Utils.openFileDialog({
				canChooseFiles: true,
				// Safari unzips downloads, so a Letterboxd export may arrive as a folder.
				canChooseDirectory: origin === "letterboxd",
				allowsMultipleSelection: false,
				allowedFileTypes: origin === "letterboxd" ? "zip,csv" : "txt,md,markdown,csv",
			});
			return picked.find((p) => p.trim() !== "") ?? null;
		},
		async pickImageFile() {
			const picked = await Utils.openFileDialog({
				canChooseFiles: true,
				canChooseDirectory: false,
				allowsMultipleSelection: false,
				allowedFileTypes: "jpg,jpeg,png,webp,gif,heic,avif,tif,tiff",
			});
			return picked.find((p) => p.trim() !== "") ?? null;
		},
		reveal(path) {
			Utils.showItemInFolder(path);
		},
		openExternal(url) {
			Utils.openExternal(url);
		},
		// Electrobun 2.0 has no save dialog, so "Export Everything…" asks for a folder and names the file itself.
		async pickExportFolder(startingFolder) {
			const picked = await Utils.openFileDialog({
				startingFolder,
				canChooseFiles: false,
				canChooseDirectory: true,
				allowsMultipleSelection: false,
			});
			return picked.find((p) => p.trim() !== "") ?? null;
		},
		async pickRestoreFile(startingFolder) {
			const picked = await Utils.openFileDialog({
				startingFolder,
				canChooseFiles: true,
				canChooseDirectory: false,
				allowsMultipleSelection: false,
				allowedFileTypes: "json,zip",
			});
			return picked.find((p) => p.trim() !== "") ?? null;
		},
		globalBar: globalBar?.shell,
	},
	app: { name: APP_NAME, version, channel, dataDir, dbPath, snapshot },
	backups,
	onQueue: (s) => sendQueue(s),
	onInvalidate: (keys) => sendInvalidate(keys),
	refillCoversAtStart: true,
});

// 3. RPC: every CoreApi method becomes a request the UI can make ------------------
type AppRPC = {
	bun: RPCSchema<{ requests: CoreRequests; messages: {} }>;
	webview: RPCSchema<{ requests: {}; messages: UiMessages }>;
};

// Dev builds log each call's name (never its params: saveKey's params contain the key itself).
const logCalls = channel !== "stable";
const requests = Object.fromEntries(
	(Object.keys(core) as (keyof CoreApi)[]).map((name) => [
		name,
		(params: never) => {
			if (logCalls) console.log(`[rpc] ${name}`);
			return core[name](params);
		},
	]),
) as unknown as { [M in keyof CoreApi]: CoreApi[M] };

const rpc = BrowserView.defineRPC<AppRPC>({
	maxRequestTime: 5 * 60_000, // file dialogs wait on you
	handlers: { requests, messages: {} },
});

sendQueue = (s) => rpc.send.queue(s);
sendInvalidate = (keys) => rpc.send.invalidate({ keys });

// 4. Menu bar: ⌘K, ⌘1–⌘9 and ⌘, live here, the standard Mac way --------------------
// The view items follow the sidebar (src/ui/nav.ts): ⌘1–⌘9 for the first nine, Settings on ⌘,.
const view = (label: string, action: MenuAction, key: string) => ({ label, action, accelerator: key });
ApplicationMenu.setApplicationMenu([
	{
		label: APP_NAME,
		submenu: [
			{ role: "about" },
			{ type: "separator" },
			view("Settings…", "settings", ","),
			{ type: "separator" },
			{ role: "hide" },
			{ role: "hideOthers" },
			{ role: "showAll" },
			{ type: "separator" },
			{ role: "quit" },
		],
	},
	{
		label: "File",
		submenu: [view("Add Manually…", "add", "n")],
	},
	{
		label: "Edit",
		submenu: [
			{ role: "undo" },
			{ role: "redo" },
			{ type: "separator" },
			{ role: "cut" },
			{ role: "copy" },
			{ role: "paste" },
			{ role: "selectAll" },
		],
	},
	{
		label: "View",
		submenu: [
			view("Command Palette", "palette", "k"),
			view("Show or Hide Sidebar", "sidebar", "b"),
			{ type: "separator" },
			view("Now", "home", "1"),
			view("Library", "library", "2"),
			view("Tiers", "tiers", "3"),
			view("Commonplace", "commonplace", "4"),
			view("Browse", "browse", "5"),
			view("Pick", "pick", "6"),
			view("Stats", "stats", "7"),
			view("Review", "review", "8"),
			view("Import", "import", "9"),
			{ type: "separator" },
			view("Back", "back", "["),
			view("Forward", "forward", "]"),
		],
	},
	{
		label: "Window",
		submenu: [{ role: "minimize" }, { role: "zoom" }, { type: "separator" }, { role: "close" }],
	},
]);

ApplicationMenu.on("application-menu-clicked", (event: unknown) => {
	const e = event as { data?: { action?: string }; action?: string };
	const action = e?.data?.action ?? e?.action;
	if (action && (MENU_ACTIONS as readonly string[]).includes(action)) {
		rpc.send.menu({ action: action as MenuAction });
	}
});

// 5. Window -----------------------------------------------------------------------
const mainWindow = new BrowserWindow({
	title: APP_NAME,
	url: "views://mainview/index.html",
	rpc,
	allowedProtocols: { views: true, appData: true },
	frame: { width: 1280, height: 860, x: 120, y: 80 },
});

// 6. The command bar: registers its shortcut only if it's turned on (start() never throws). Its
// window answers the same calls as this one, and tells this window to refresh or show a page.
globalBar?.start({
	mainWindow,
	requests,
	sendInvalidate: (keys) => rpc.send.invalidate({ keys }),
	sendNavigate: (to) => rpc.send.navigate({ to }),
});

// 7. Backups: the first launch of each day, and on quit (the quit waits for the backup).
void backups.maybeDailyBackup();
let quitting = false;
Electrobun.events.on("before-quit", (event: unknown) => {
	if (quitting) return;
	quitting = true;
	(event as { response?: { allow: boolean } }).response = { allow: false };
	// Let go of the command bar's shortcut and close its window first (never throws).
	globalBar?.stop();
	void (async () => {
		await backups.backupOnQuit();
		try {
			db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
			db.close();
			if (logCalls) console.log("[quit] backed up, database checkpointed and closed");
		} catch (e) {
			console.error("[quit] couldn't close the database cleanly:", e);
		}
		Utils.quit();
	})();
});

console.log(`${APP_NAME} ${version} (${channel}) — data: ${dataDir}`);
void mainWindow;
