// The command bar's Electrobun and macOS side: the global shortcut, the floating window and its RPC,
// the screens, which app was in front, and whether macOS lets Compendium see other apps' keys. What
// to do and when is decided in globalBar.ts; this file only carries it out.
//
// Nothing here touches the system until the setting is on: with it off (the default), start() reads
// the setting and returns. Every entry point catches its own errors, so a failure here is logged and
// the app carries on.
import { BrowserView, BrowserWindow, GlobalShortcut, Screen, type RPCSchema } from "electrobun/main";
import { dlopen, FFIType } from "bun:ffi";
import type { GlobalBarShell } from "../core/app";
import type { Db } from "../core/db/database";
import { readGlobalBar } from "../core/settings";
import type { CoreApi, CoreRequests, UiMessages } from "../shared/rpc";
import { BAR_SIZE, changesData, createBarController, focusTarget, MAIN_REFRESH_KEYS, parseFrontApp, type BarPlatform, type FrontApp } from "./globalBar";

// The same schema as the main window's (src/bun/index.ts): the bar's page is the same UI bundle.
type AppRPC = {
	bun: RPCSchema<{ requests: CoreRequests; messages: {} }>;
	webview: RPCSchema<{ requests: {}; messages: UiMessages }>;
};

type Requests = { [M in keyof CoreApi]: CoreApi[M] };

export interface GlobalBarMain {
	mainWindow: BrowserWindow;
	/** The core's calls, as the main window's RPC answers them. The bar's window answers the same ones. */
	requests: Requests;
	/** The main window's own messages: refetch these queries, show this page. */
	sendInvalidate(keys: string[]): void;
	sendNavigate(to: string): void;
}

export interface GlobalBar {
	/** For createCore's shell, so Settings can turn the bar on and off. */
	shell: GlobalBarShell;
	/** Once the main window exists: registers the shortcut if the setting is on. Never throws. */
	start(main: GlobalBarMain): void;
	/** On quit: lets go of the shortcut and closes the bar's window. Never throws. */
	stop(): void;
}

/** System Settings' Accessibility check, through the macOS ApplicationServices framework. Null if it can't be asked. */
let axIsProcessTrusted: (() => boolean) | null | undefined;
function accessibilityTrusted(): boolean | null {
	try {
		if (axIsProcessTrusted === undefined) {
			const lib = dlopen("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices", {
				AXIsProcessTrusted: { args: [], returns: FFIType.bool },
			});
			axIsProcessTrusted = () => lib.symbols.AXIsProcessTrusted();
		}
		return axIsProcessTrusted ? axIsProcessTrusted() : null;
	} catch (e) {
		console.error("[command bar] can't ask macOS about Accessibility:", e);
		axIsProcessTrusted = null;
		return null;
	}
}

/** Runs a short macOS command and returns what it printed ("" if it failed or took too long). */
function run(cmd: string[]): string {
	try {
		const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "ignore", timeout: 500 });
		return r.success ? r.stdout.toString() : "";
	} catch {
		return "";
	}
}

export function createGlobalBar({ db, bundleId }: { db: Db; bundleId: string }): GlobalBar {
	let main: GlobalBarMain | null = null;
	let mainFocused = true;
	let hooked = false;
	let refreshTimer: ReturnType<typeof setTimeout> | undefined;

	// After the bar changes something, the main window refetches, once the calls settle.
	const refreshMain = () => {
		clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			try {
				main?.sendInvalidate(MAIN_REFRESH_KEYS);
			} catch (e) {
				console.error("[command bar] couldn't refresh the main window:", e);
			}
		}, 120);
	};

	// The bar's window answers every core call the main window does, and refreshes the main window
	// after any that may have changed your library.
	const barRequests = (requests: Requests) =>
		Object.fromEntries(
			Object.entries(requests).map(([name, call]) => [
				name,
				async (params: never) => {
					const result = await (call as (p: never) => Promise<unknown>)(params);
					if (changesData(name)) refreshMain();
					return result;
				},
			]),
		) as unknown as Requests;

	const platform: BarPlatform = {
		register: (accelerator, onPress) => GlobalShortcut.register(accelerator, onPress),
		unregister: (accelerator) => void GlobalShortcut.unregister(accelerator),

		createWindow(at, events) {
			if (!main) throw new Error("the command bar opened before the main window existed");
			const rpc = BrowserView.defineRPC<AppRPC>({
				maxRequestTime: 5 * 60_000,
				handlers: { requests: barRequests(main.requests), messages: {} },
			});
			const win = new BrowserWindow({
				title: "Compendium Command Bar",
				url: "views://mainview/index.html#/bar",
				rpc,
				allowedProtocols: { views: true, appData: true },
				frame: { x: at.x, y: at.y, width: BAR_SIZE.width, height: BAR_SIZE.height },
				titleBarStyle: "hidden",
				transparent: true,
				hidden: true,
				activate: false,
				// No title bar, nothing to resize, minimise or close it with: it's only shown and hidden.
				styleMask: { Resizable: false, Miniaturizable: false, Closable: false },
			});
			// Above other apps' windows, and on whichever Space you're in, rather than taking you
			// back to the Space it was made on.
			win.setAlwaysOnTop(true);
			win.setVisibleOnAllWorkspaces(true);
			win.on("focus", () => events.focus());
			win.on("blur", () => events.blur());
			win.on("close", () => events.closed());

			// The first time, the window waits for its page, so you never see the page's own
			// background before it turns transparent. If the page doesn't say it's ready, it shows anyway.
			let ready = false;
			let pending: { x: number; y: number } | null = null;
			const reveal = (p: { x: number; y: number }) => {
				win.setPosition(p.x, p.y);
				win.show();
			};
			const whenReady = () => {
				if (ready) return;
				ready = true;
				const p = pending;
				pending = null;
				// Runs from an event or a timer, outside any caller's try: the window may be gone by now.
				try {
					if (p) reveal(p);
				} catch (e) {
					console.error("[command bar] couldn't show the bar:", e);
				}
			};
			win.webview.on("dom-ready", whenReady);
			setTimeout(whenReady, 800);

			return {
				showAt(p) {
					if (ready) reveal(p);
					else pending = p;
				},
				hide() {
					pending = null;
					win.hide();
				},
				close: () => win.close(),
				// The page starts a fresh palette when it's told the palette was asked for.
				reset: () => rpc.send.menu({ action: "palette" }),
			};
		},

		displays: () => Screen.getAllDisplays(),
		cursor: () => Screen.getCursorScreenPoint(),

		frontApp(): FrontApp | null {
			// You were in Compendium: there's nothing to give focus back to.
			if (mainFocused) return null;
			const asn = run(["/usr/bin/lsappinfo", "front"]).trim();
			if (!asn.startsWith("ASN:")) return null;
			const app = parseFrontApp(run(["/usr/bin/lsappinfo", "info", "-only", "bundleid", "-only", "pid", asn]));
			return focusTarget(app, { pids: [process.pid, process.ppid], bundleId });
		},
		activate(app) {
			// Launch Services brings the app forward; no permission needed. (Electrobun has no way to
			// hide Compendium or to open a window without activating it, so this is the way back.)
			Bun.spawn(["/usr/bin/open", "-b", app.bundleId], { stdout: "ignore", stderr: "ignore" });
		},
		trusted: accessibilityTrusted,

		showMain() {
			const w = main?.mainWindow;
			if (!w) return;
			if (w.isMinimized()) w.unminimize();
			w.show();
		},
		navigateMain: (to) => main?.sendNavigate(to),
		now: () => performance.now(),
		log: (message, error) => console.error(`[command bar] ${message}:`, error ?? ""),
	};

	const bar = createBarController(platform);

	// Only once the bar is first turned on: follow whether you're in the main window (so the bar
	// knows whether there's another app to give focus back to), and close the bar with it, so
	// closing the main window still quits the app.
	function hookMain() {
		if (hooked || !main) return;
		hooked = true;
		const w = main.mainWindow;
		w.on("focus", () => {
			mainFocused = true;
		});
		w.on("blur", () => {
			mainFocused = false;
		});
		w.on("close", () => bar.stop());
	}

	const guard = <T>(what: string, fallback: T, fn: () => T): T => {
		try {
			return fn();
		} catch (e) {
			console.error(`[command bar] ${what}:`, e);
			return fallback;
		}
	};

	return {
		shell: {
			apply: (setting) =>
				guard("couldn't apply the setting", "Compendium couldn't set up the shortcut.", () => {
					if (setting.enabled) hookMain();
					return bar.apply(setting);
				}),
			hold: (on) => guard("couldn't hold the shortcut", undefined, () => bar.hold(on)),
			status: () => guard("couldn't read the shortcut's status", { error: null, trusted: null }, () => bar.status()),
			hide: () => guard("couldn't hide the bar", undefined, () => bar.dismiss()),
			open: (to) => guard("couldn't open the page", undefined, () => bar.open(to)),
		},
		start(m) {
			guard("couldn't start", undefined, () => {
				main = m;
				const setting = readGlobalBar(db);
				if (!setting.enabled) return;
				hookMain();
				const error = bar.apply(setting);
				if (error) console.error(`[command bar] ${error}`);
			});
		},
		stop: () => guard("couldn't stop", undefined, () => bar.stop()),
	};
}
