// The system-wide command bar: a small floating window that shows only the palette, opened by a
// shortcut from any app. Off by default (Settings › Command Bar).
//
// This file holds the decisions (when to register the shortcut, what each event does, where the
// window goes) and the controller that carries them out. It never imports Electrobun: everything it
// does to the system goes through a BarPlatform, which src/bun/globalBarNative.ts builds from
// Electrobun and the tests build from fakes (tests/globalBar.test.ts).
import type { GlobalBarSetting } from "../shared/rpc";
import { DEFAULT_SHORTCUT, formatShortcut, toAccelerator } from "../shared/shortcut";

export interface Point {
	x: number;
	y: number;
}
export interface Rect extends Point {
	width: number;
	height: number;
}
/** A screen, in the same top-left-origin points as window frames (Electrobun's Screen API). */
export interface Display {
	bounds: Rect;
	workArea: Rect;
	isPrimary?: boolean;
}

// --- where the window goes -----------------------------------------------------------------

/**
 * The window: the palette is 660 pt wide on a transparent page, with room around it for its shadow.
 * Tall enough for the palette's results list.
 */
export const BAR_SIZE = { width: 720, height: 560 } as const;

/**
 * Where the bar opens, Spotlight-style: on the screen under the pointer, centred, its top a fifth of
 * the way down the usable area (below the menu bar), and never past the screen's edges.
 */
export function placeBar(displays: readonly Display[], cursor: Point, size: { width: number; height: number } = BAR_SIZE): Point {
	const inside = (r: Rect) => cursor.x >= r.x && cursor.x < r.x + r.width && cursor.y >= r.y && cursor.y < r.y + r.height;
	const display = displays.find((d) => inside(d.bounds)) ?? displays.find((d) => d.isPrimary) ?? displays[0];
	if (!display) return { x: 0, y: 0 };
	const area = display.workArea.width > 0 && display.workArea.height > 0 ? display.workArea : display.bounds;
	const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
	return {
		x: clamp(Math.round(area.x + (area.width - size.width) / 2), area.x, area.x + Math.max(0, area.width - size.width)),
		y: clamp(Math.round(area.y + area.height / 5), area.y, area.y + Math.max(0, area.height - size.height)),
	};
}

// --- when the shortcut is registered ---------------------------------------------------------

/**
 * What to change so the registered shortcut matches the setting: drop the old accelerator, add the
 * new one (null: nothing). While Settings records a new shortcut (held), none is registered.
 */
export function shortcutPlan(registered: string | null, setting: GlobalBarSetting, held: boolean): { drop: string | null; add: string | null } {
	const want = setting.enabled && !held ? toAccelerator(setting.shortcut) : null;
	if (want === registered) return { drop: null, add: null };
	return { drop: registered, add: want };
}

/** Presses closer together than this are one press held down (key repeat), not a second toggle. */
export const REPEAT_MS = 350;

// --- what each event does --------------------------------------------------------------------

/** hidden; opening: shown, not focused yet; open: shown and focused. */
export type BarState = "hidden" | "opening" | "open";

export type BarEvent =
	/** The shortcut, pressed in any app (or in the bar itself). */
	| "shortcut"
	/** The palette closed without opening a page: Esc, or a command that recorded something. */
	| "dismiss"
	/** The palette opened a page ("show me"): it's shown in the main window. */
	| "open"
	/** The bar became the focused window. */
	| "focus"
	/** The bar stopped being the focused window: you clicked another window or app. */
	| "blur";

export interface BarStep {
	state: BarState;
	/** show: place and show the bar (remembering the app you were in); hide: hide it. */
	window: "show" | "hide" | null;
	/** Give focus back to the app you were in. Not after a click elsewhere: you've already picked where to go. */
	restoreFocus: boolean;
	/** Bring the main window forward, to show the page the palette opened. */
	showMain: boolean;
}

const stay = (state: BarState): BarStep => ({ state, window: null, restoreFocus: false, showMain: false });
const hide = (restoreFocus: boolean, showMain = false): BarStep => ({ state: "hidden", window: "hide", restoreFocus, showMain });

export function barStep(state: BarState, event: BarEvent): BarStep {
	if (state === "hidden") {
		// Only the shortcut opens the bar. Anything else now is late news about a bar already gone
		// (an Esc after a click elsewhere hid it); a page opened late still shows in the main window,
		// but isn't pulled in front of the app you've moved to.
		return event === "shortcut" ? { state: "opening", window: "show", restoreFocus: false, showMain: false } : stay("hidden");
	}
	switch (event) {
		case "shortcut":
		case "dismiss":
			return hide(true);
		case "open":
			return hide(false, true);
		case "focus":
			return stay("open");
		case "blur":
			// A blur before the bar was ever focused is the window being shown, not you leaving it.
			return state === "open" ? hide(false) : stay(state);
	}
}

// --- which calls change your library ----------------------------------------------------------

/**
 * Whether a call from the bar may have changed what the main window shows, so it refreshes. Calls
 * that only read (or plan, or open a dialog) don't; anything not known to be read-only counts as a
 * change, so a new command can never leave the main window stale.
 */
export function changesData(method: string): boolean {
	return !/^(get|list|search|preview|browse|pick|cache|plan|open|reveal|keyNeeds$|tiers$|cancel$|testSource$|hideBar$|holdGlobalShortcut$)/.test(method);
}

/** What the main window refetches after the bar changed something: every view of your entries, and of your notes. */
export const MAIN_REFRESH_KEYS = ["library", "board", "home", "pick", "tiers", "work", "stats", "palette", "roughlyWhen", "review", "clips"];

// --- giving focus back -------------------------------------------------------------------------

/** The app you were in when the bar opened, to give focus back to. */
export interface FrontApp {
	bundleId: string;
	pid: number;
}

/** Reads `lsappinfo info -only bundleid -only pid <ASN>`: "CFBundleIdentifier"="com.apple.Safari" and "pid"=123. */
export function parseFrontApp(output: string): FrontApp | null {
	const bundleId = /"CFBundleIdentifier"="([^"]+)"/.exec(output)?.[1];
	const pid = Number(/"pid"=(\d+)/.exec(output)?.[1]);
	return bundleId && Number.isInteger(pid) && pid > 0 ? { bundleId, pid } : null;
}

/**
 * The app to give focus back to, or null for none: never Compendium itself, and never Finder.
 * Finder is the front app whenever you're on the desktop, with no window open, and bringing it
 * forward the only way available (`open -b`) would make it open one.
 */
export function focusTarget(app: FrontApp | null, own: { pids: readonly number[]; bundleId: string }): FrontApp | null {
	if (!app) return null;
	if (own.pids.includes(app.pid) || app.bundleId === own.bundleId || app.bundleId.startsWith(`${own.bundleId}.`)) return null;
	if (app.bundleId === "com.apple.finder") return null;
	return app;
}

// --- the controller ----------------------------------------------------------------------------

/** The bar's window, made by the platform. */
export interface BarWindow {
	/** Moves it to `at` and shows it, focused (this activates Compendium). */
	showAt(at: Point): void;
	hide(): void;
	close(): void;
	/** Tells the page to start a fresh palette: sent each time the bar opens. */
	reset(): void;
}

/** Everything the controller does to the system. */
export interface BarPlatform {
	/** Electrobun's GlobalShortcut.register: false when it can't be set up. */
	register(accelerator: string, onPress: () => void): boolean;
	unregister(accelerator: string): void;
	/** Makes the bar's window, hidden, at `at`. It reports focus, blur and being closed. */
	createWindow(at: Point, events: { focus(): void; blur(): void; closed(): void }): BarWindow;
	displays(): Display[];
	cursor(): Point;
	/** The app in front right now, unless it's Compendium itself; null when that can't be told. */
	frontApp(): FrontApp | null;
	/** Brings that app back to the front. */
	activate(app: FrontApp): void;
	/** Whether macOS lets Compendium see keys pressed in other apps; null when that can't be told. */
	trusted(): boolean | null;
	/** Brings the main window forward. */
	showMain(): void;
	/** Shows a page in the main window ("/work/…"). */
	navigateMain(to: string): void;
	now(): number;
	log(message: string, error?: unknown): void;
}

export interface BarController {
	/** Registers, re-registers or drops the shortcut to match the setting. Answers why it couldn't, or null. */
	apply(setting: GlobalBarSetting): string | null;
	hold(on: boolean): void;
	status(): { error: string | null; trusted: boolean | null };
	/** The page asked to hide (Esc, or a command that recorded something). */
	dismiss(): void;
	/** The page opened a page: show it in the main window. */
	open(to: string): void;
	/** Lets go of the shortcut and closes the window: on quit, or when the main window closes. */
	stop(): void;
	/** For the tests and the log. */
	readonly state: BarState;
}

export function createBarController(platform: BarPlatform): BarController {
	let setting: GlobalBarSetting = { enabled: false, shortcut: DEFAULT_SHORTCUT };
	let registered: string | null = null;
	let trustedWhenRegistered: boolean | null = null;
	let held = false;
	let error: string | null = null;
	let state: BarState = "hidden";
	let win: BarWindow | null = null;
	let previous: FrontApp | null = null;
	let lastPress = -Infinity;

	const press = () => {
		const now = platform.now();
		const repeat = now - lastPress < REPEAT_MS;
		lastPress = now;
		if (!repeat) handle("shortcut");
	};

	/** Makes the registration match the setting; the error to show, or null. */
	function sync(): string | null {
		const plan = shortcutPlan(registered, setting, held);
		if (plan.drop) {
			platform.unregister(plan.drop);
			registered = null;
		}
		if (plan.add) {
			if (!platform.register(plan.add, press)) return `Compendium couldn't listen for ${formatShortcut(setting.shortcut)}. Try another shortcut.`;
			registered = plan.add;
			trustedWhenRegistered = platform.trusted();
		}
		return null;
	}

	function syncSafely(): string | null {
		try {
			return sync();
		} catch (e) {
			platform.log("couldn't set up the command bar's shortcut", e);
			return "Compendium couldn't set up the shortcut.";
		}
	}

	function handle(event: BarEvent) {
		const step = barStep(state, event);
		state = step.state;
		try {
			if (step.window === "show") show();
			else if (step.window === "hide") hideWindow(step.restoreFocus);
			if (step.showMain) platform.showMain();
		} catch (e) {
			platform.log(`the command bar couldn't handle "${event}"`, e);
			state = "hidden";
		}
	}

	function show() {
		// Remember the app you were in, to give it focus back when you're done.
		previous = platform.frontApp();
		const at = placeBar(platform.displays(), platform.cursor());
		// Made on first use, then shown and hidden, never rebuilt, so it opens at once.
		win ??= platform.createWindow(at, {
			focus: () => handle("focus"),
			blur: () => handle("blur"),
			closed: () => {
				win = null;
				state = "hidden";
			},
		});
		win.reset();
		win.showAt(at);
	}

	function hideWindow(restoreFocus: boolean) {
		win?.hide();
		const app = previous;
		previous = null;
		if (restoreFocus && app) platform.activate(app);
	}

	function closeWindow() {
		const w = win;
		win = null;
		state = "hidden";
		previous = null;
		w?.close();
	}

	return {
		apply(next) {
			setting = next;
			held = false;
			error = syncSafely();
			// Turned off: the window goes too. It's made again if you turn the bar back on.
			if (!setting.enabled) {
				try {
					closeWindow();
				} catch (e) {
					platform.log("couldn't close the command bar", e);
				}
			}
			return error;
		},
		hold(on) {
			held = on;
			error = syncSafely();
		},
		status() {
			// Off, there's nothing to ask macOS about (and nothing is touched).
			const trusted = setting.enabled ? platform.trusted() : null;
			// macOS may only pass other apps' keys to a shortcut set up after it was allowed to, so
			// once it's allowed, the shortcut is set up again.
			if (registered && trusted === true && trustedWhenRegistered === false) {
				const accelerator = registered;
				try {
					platform.unregister(accelerator);
				} catch (e) {
					platform.log("couldn't drop the shortcut to set it up again", e);
				}
				registered = null;
				error = syncSafely();
			}
			return { error, trusted };
		},
		dismiss: () => handle("dismiss"),
		open(to) {
			handle("open");
			// Shown there even when the bar had already gone (you clicked elsewhere while it added
			// something): it waits in the main window without being pulled in front.
			try {
				platform.navigateMain(to);
			} catch (e) {
				platform.log("couldn't show the page in the main window", e);
			}
		},
		stop() {
			try {
				if (registered) platform.unregister(registered);
			} catch (e) {
				platform.log("couldn't let go of the command bar's shortcut", e);
			}
			registered = null;
			try {
				closeWindow();
			} catch (e) {
				platform.log("couldn't close the command bar", e);
			}
		},
		get state() {
			return state;
		},
	};
}
