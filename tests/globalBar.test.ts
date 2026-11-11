import { describe, expect, test } from "bun:test";
import {
	BAR_SIZE,
	barStep,
	changesData,
	createBarController,
	focusTarget,
	parseFrontApp,
	placeBar,
	REPEAT_MS,
	shortcutPlan,
	type BarPlatform,
	type BarState,
	type Display,
	type FrontApp,
	type Point,
} from "../src/bun/globalBar";
import { createCore, type GlobalBarShell, type Shell } from "../src/core/app";
import { openDatabase, type Db } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import { memoryStore } from "../src/core/secrets";
import { getSetting, readGlobalBar, saveGlobalBar } from "../src/core/settings";
import type { GlobalBarSetting } from "../src/shared/rpc";
import { DEFAULT_SHORTCUT, formatShortcut, keyFromCode, modifiersOf, normalizeShortcut, shortcutCaps, shortcutProblem, toAccelerator } from "../src/shared/shortcut";

const ON: GlobalBarSetting = { enabled: true, shortcut: DEFAULT_SHORTCUT };
const OFF: GlobalBarSetting = { enabled: false, shortcut: DEFAULT_SHORTCUT };

// --- shortcuts ---------------------------------------------------------------------------------

describe("shortcuts", () => {
	test("the default is ⌃⌥K, spelled Control+Option+K for Electrobun", () => {
		expect(formatShortcut(DEFAULT_SHORTCUT)).toBe("⌃⌥K");
		expect(toAccelerator(DEFAULT_SHORTCUT)).toBe("Control+Option+K");
		expect(shortcutProblem(DEFAULT_SHORTCUT)).toBeNull();
	});

	test("modifiers come out in macOS order, once each, and letters in capitals", () => {
		const s = normalizeShortcut({ modifiers: ["command", "shift", "control", "shift"], key: "j" });
		expect(s).toEqual({ modifiers: ["control", "shift", "command"], key: "J" });
		expect(shortcutCaps(s)).toEqual(["⌃", "⇧", "⌘", "J"]);
		expect(toAccelerator({ modifiers: ["option", "control"], key: "Space" })).toBe("Control+Option+Space");
	});

	test("fewer than two of ⌃ ⌥ ⌘ is refused, because the app you're in gets the keys too", () => {
		expect(shortcutProblem({ modifiers: ["command"], key: "K" })).toMatch(/two of/);
		expect(shortcutProblem({ modifiers: ["option"], key: "Space" })).toMatch(/two of/);
		// Shift doesn't count towards the two.
		expect(shortcutProblem({ modifiers: ["command", "shift"], key: "K" })).toMatch(/two of/);
		expect(shortcutProblem({ modifiers: ["control", "option", "shift"], key: "K" })).toBeNull();
		expect(shortcutProblem({ modifiers: ["option", "command"], key: "7" })).toBeNull();
	});

	test("only letters, digits and Space; and not what the Mac already uses", () => {
		expect(shortcutProblem({ modifiers: ["control", "option"], key: "F5" })).toMatch(/letter, a digit or Space/);
		expect(shortcutProblem({ modifiers: ["control", "option"], key: "" })).toMatch(/letter, a digit or Space/);
		expect(shortcutProblem({ modifiers: ["control", "command"], key: "Q" })).toBe("⌃⌘Q is Lock Screen on a Mac. Pick another.");
		expect(shortcutProblem({ modifiers: ["command", "control"], key: "Space" })).toMatch(/emoji picker/);
	});

	test("the recorder reads the physical key, so ⌥K is K, not ˚", () => {
		expect(keyFromCode("KeyK")).toBe("K");
		expect(keyFromCode("Digit7")).toBe("7");
		expect(keyFromCode("Space")).toBe("Space");
		expect(keyFromCode("AltLeft")).toBeNull();
		expect(keyFromCode("F5")).toBeNull();
		expect(modifiersOf({ ctrlKey: true, altKey: true, shiftKey: false, metaKey: false })).toEqual(["control", "option"]);
	});
});

// --- where the bar goes -------------------------------------------------------------------------

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const LAPTOP: Display = { bounds: rect(0, 0, 1512, 982), workArea: rect(0, 33, 1512, 949), isPrimary: true };
const MONITOR: Display = { bounds: rect(1512, -200, 2560, 1440), workArea: rect(1512, -175, 2560, 1415) };

describe("placeBar", () => {
	test("centred on the screen under the pointer, a fifth of the way down below the menu bar", () => {
		const at = placeBar([LAPTOP, MONITOR], { x: 300, y: 500 });
		expect(at).toEqual({ x: Math.round((1512 - BAR_SIZE.width) / 2), y: Math.round(33 + 949 / 5) });
	});

	test("the pointer on the second screen puts it there", () => {
		const at = placeBar([LAPTOP, MONITOR], { x: 2000, y: 100 });
		expect(at.x).toBe(1512 + Math.round((2560 - BAR_SIZE.width) / 2));
		expect(at.y).toBe(Math.round(-175 + 1415 / 5));
	});

	test("a pointer on no screen falls back to the primary one", () => {
		expect(placeBar([MONITOR, LAPTOP], { x: -5000, y: -5000 })).toEqual(placeBar([LAPTOP], { x: 10, y: 10 }));
	});

	test("never past the edges of a small screen, and something sensible with no screens at all", () => {
		const tiny: Display = { bounds: rect(0, 0, 600, 500), workArea: rect(0, 25, 600, 475) };
		const at = placeBar([tiny], { x: 1, y: 1 });
		expect(at.x).toBe(0);
		expect(at.y).toBe(25);
		expect(placeBar([], { x: 1, y: 1 })).toEqual({ x: 0, y: 0 });
	});
});

// --- registering, events, which calls change data ------------------------------------------------

describe("shortcutPlan", () => {
	test("registers when on, drops when off, swaps on a change, and lets go while recording", () => {
		expect(shortcutPlan(null, OFF, false)).toEqual({ drop: null, add: null });
		expect(shortcutPlan(null, ON, false)).toEqual({ drop: null, add: "Control+Option+K" });
		expect(shortcutPlan("Control+Option+K", ON, false)).toEqual({ drop: null, add: null });
		expect(shortcutPlan("Control+Option+K", OFF, false)).toEqual({ drop: "Control+Option+K", add: null });
		const changed = { enabled: true, shortcut: { modifiers: ["control", "option"], key: "J" } } as GlobalBarSetting;
		expect(shortcutPlan("Control+Option+K", changed, false)).toEqual({ drop: "Control+Option+K", add: "Control+Option+J" });
		expect(shortcutPlan("Control+Option+K", ON, true)).toEqual({ drop: "Control+Option+K", add: null });
	});
});

describe("barStep", () => {
	const step = (state: BarState, event: Parameters<typeof barStep>[1]) => barStep(state, event);

	test("the shortcut opens a hidden bar and closes an open one, giving focus back", () => {
		expect(step("hidden", "shortcut")).toEqual({ state: "opening", window: "show", restoreFocus: false, showMain: false });
		expect(step("open", "shortcut")).toEqual({ state: "hidden", window: "hide", restoreFocus: true, showMain: false });
		expect(step("opening", "shortcut").window).toBe("hide");
	});

	test("Esc or a recorded command hides it and gives focus back; opening a page brings the main window instead", () => {
		expect(step("open", "dismiss")).toEqual({ state: "hidden", window: "hide", restoreFocus: true, showMain: false });
		expect(step("open", "open")).toEqual({ state: "hidden", window: "hide", restoreFocus: false, showMain: true });
	});

	test("clicking elsewhere hides it without pulling focus back", () => {
		expect(step("opening", "focus").state).toBe("open");
		expect(step("open", "blur")).toEqual({ state: "hidden", window: "hide", restoreFocus: false, showMain: false });
	});

	test("a blur before the bar was ever focused, and late news once hidden, change nothing", () => {
		expect(step("opening", "blur")).toEqual({ state: "opening", window: null, restoreFocus: false, showMain: false });
		for (const e of ["dismiss", "open", "focus", "blur"] as const) expect(step("hidden", e).window).toBeNull();
		expect(step("hidden", "open").showMain).toBe(false);
	});
});

describe("changesData", () => {
	test("reads and plans don't refresh the main window; anything else, even a call it doesn't know, does", () => {
		for (const m of ["getHome", "listLibrary", "searchLibrary", "searchSource", "previewHit", "planCommand", "cacheImage", "tiers", "keyNeeds", "hideBar", "openInMainWindow"]) expect(changesData(m)).toBe(false);
		for (const m of ["runCommand", "undoCommand", "updateEntry", "bumpProgress", "addFromHit", "addManual", "someFutureMethod"]) expect(changesData(m)).toBe(true);
	});
});

describe("giving focus back", () => {
	test("reads lsappinfo's answer", () => {
		expect(parseFrontApp('"CFBundleIdentifier"="com.apple.Safari"\n"pid"=4242\n')).toEqual({ bundleId: "com.apple.Safari", pid: 4242 });
		expect(parseFrontApp('"CFBundleIdentifier"=[ NULL ] \n')).toBeNull();
		expect(parseFrontApp("")).toBeNull();
	});

	test("never to Compendium itself, and never to Finder (it would open a window)", () => {
		const own = { pids: [100, 99], bundleId: "io.github.trisslazaj.compendium" };
		const safari = { bundleId: "com.apple.Safari", pid: 4242 };
		expect(focusTarget(safari, own)).toEqual(safari);
		expect(focusTarget({ bundleId: "com.apple.finder", pid: 300 }, own)).toBeNull();
		expect(focusTarget({ bundleId: "whatever", pid: 100 }, own)).toBeNull();
		expect(focusTarget({ bundleId: "io.github.trisslazaj.compendium.dev", pid: 5 }, own)).toBeNull();
		expect(focusTarget(null, own)).toBeNull();
	});
});

// --- the controller, against a fake system --------------------------------------------------------

function fakeSystem(opts: { refuse?: string[]; front?: FrontApp | null; trusted?: boolean | null } = {}) {
	const log: string[] = [];
	const registered = new Map<string, () => void>();
	let clock = 1000;
	let trusted = opts.trusted ?? true;
	let events: { focus(): void; blur(): void; closed(): void } | null = null;
	const windows: { shownAt: Point[]; hidden: number; closed: boolean; resets: number }[] = [];
	const platform: BarPlatform = {
		register(acc, onPress) {
			if (opts.refuse?.includes(acc)) return false;
			registered.set(acc, onPress);
			log.push(`register ${acc}`);
			return true;
		},
		unregister(acc) {
			registered.delete(acc);
			log.push(`unregister ${acc}`);
		},
		createWindow(_at, e) {
			events = e;
			const w = { shownAt: [] as Point[], hidden: 0, closed: false, resets: 0 };
			windows.push(w);
			log.push("create window");
			return {
				showAt: (p) => void w.shownAt.push(p),
				hide: () => void w.hidden++,
				close: () => {
					w.closed = true;
					e.closed();
				},
				reset: () => void w.resets++,
			};
		},
		displays: () => [LAPTOP],
		cursor: () => ({ x: 10, y: 10 }),
		frontApp: () => (opts.front === undefined ? { bundleId: "com.apple.Safari", pid: 4242 } : opts.front),
		activate: (app) => void log.push(`activate ${app.bundleId}`),
		trusted: () => trusted,
		showMain: () => void log.push("show main"),
		navigateMain: (to) => void log.push(`navigate ${to}`),
		now: () => clock,
		log: (message) => void log.push(`log ${message}`),
	};
	const press = (acc = "Control+Option+K") => {
		clock += REPEAT_MS + 1;
		registered.get(acc)?.();
	};
	return {
		platform,
		log,
		registered,
		windows,
		press,
		pressAgainAt: (ms: number) => {
			clock += ms;
			registered.get("Control+Option+K")?.();
		},
		focus: () => events?.focus(),
		blur: () => events?.blur(),
		setTrusted: (t: boolean) => {
			trusted = t;
		},
	};
}

describe("the bar's controller", () => {
	test("off (the default): nothing is registered, no window is made, and macOS isn't asked anything", () => {
		const sys = fakeSystem();
		const bar = createBarController({ ...sys.platform, trusted: () => (sys.log.push("asked about Accessibility"), true) });
		expect(bar.apply(OFF)).toBeNull();
		expect(bar.status()).toEqual({ error: null, trusted: null });
		expect(sys.log).toEqual([]);
		expect(sys.windows).toEqual([]);
	});

	test("on: the shortcut is registered, and pressing it makes the window once and shows it", () => {
		const sys = fakeSystem();
		const bar = createBarController(sys.platform);
		expect(bar.apply(ON)).toBeNull();
		expect([...sys.registered.keys()]).toEqual(["Control+Option+K"]);
		expect(sys.windows).toEqual([]); // made lazily

		sys.press();
		expect(bar.state).toBe("opening");
		expect(sys.windows).toHaveLength(1);
		expect(sys.windows[0]!.shownAt).toEqual([placeBar([LAPTOP], { x: 10, y: 10 })]);
		expect(sys.windows[0]!.resets).toBe(1);

		sys.focus();
		sys.press(); // closes, giving focus back to Safari
		expect(bar.state).toBe("hidden");
		expect(sys.log).toContain("activate com.apple.Safari");

		sys.press(); // shown again: the same window
		expect(sys.windows).toHaveLength(1);
		expect(sys.windows[0]!.shownAt).toHaveLength(2);
	});

	test("holding the shortcut down (key repeat) doesn't flicker it open and shut", () => {
		const sys = fakeSystem();
		const bar = createBarController(sys.platform);
		bar.apply(ON);
		sys.press();
		sys.pressAgainAt(40);
		sys.pressAgainAt(40);
		expect(bar.state).toBe("opening");
	});

	test("Esc gives focus back; a click elsewhere doesn't; opening a page shows it in the main window", () => {
		const sys = fakeSystem();
		const bar = createBarController(sys.platform);
		bar.apply(ON);

		sys.press();
		sys.focus();
		bar.dismiss();
		expect(sys.log.filter((l) => l.startsWith("activate"))).toEqual(["activate com.apple.Safari"]);

		sys.press();
		sys.blur(); // the window being shown, before it was focused: ignored
		expect(bar.state).toBe("opening");
		sys.focus();
		sys.blur();
		expect(bar.state).toBe("hidden");
		expect(sys.log.filter((l) => l.startsWith("activate"))).toHaveLength(1);

		sys.press();
		sys.focus();
		bar.open("/work/w1");
		expect(bar.state).toBe("hidden");
		expect(sys.log.slice(-2)).toEqual(["show main", "navigate /work/w1"]);

		// A page asked for after the bar had already gone: shown there, but not pulled in front.
		bar.open("/work/w2");
		expect(sys.log.slice(-1)).toEqual(["navigate /work/w2"]);
	});

	test("from inside Compendium there's no other app to give focus back to", () => {
		const sys = fakeSystem({ front: null });
		const bar = createBarController(sys.platform);
		bar.apply(ON);
		sys.press();
		sys.focus();
		bar.dismiss();
		expect(sys.log.some((l) => l.startsWith("activate"))).toBe(false);
	});

	test("changing the shortcut swaps the registration; a refused one says so", () => {
		const sys = fakeSystem({ refuse: ["Control+Option+J"] });
		const bar = createBarController(sys.platform);
		bar.apply(ON);
		const j = { enabled: true, shortcut: { modifiers: ["control", "option"], key: "J" } } as GlobalBarSetting;
		expect(bar.apply(j)).toBe("Compendium couldn't listen for ⌃⌥J. Try another shortcut.");
		expect(sys.registered.size).toBe(0);
		expect(bar.status().error).toMatch(/⌃⌥J/);
		expect(bar.apply(ON)).toBeNull();
		expect([...sys.registered.keys()]).toEqual(["Control+Option+K"]);
		expect(bar.status().error).toBeNull();
	});

	test("turning it off lets go of the shortcut and closes the window", () => {
		const sys = fakeSystem();
		const bar = createBarController(sys.platform);
		bar.apply(ON);
		sys.press();
		bar.apply(OFF);
		expect(sys.registered.size).toBe(0);
		expect(sys.windows[0]!.closed).toBe(true);
		expect(bar.state).toBe("hidden");
	});

	test("recording a new shortcut lets go of the current one until it's done", () => {
		const sys = fakeSystem();
		const bar = createBarController(sys.platform);
		bar.apply(ON);
		bar.hold(true);
		expect(sys.registered.size).toBe(0);
		bar.hold(false);
		expect([...sys.registered.keys()]).toEqual(["Control+Option+K"]);
	});

	test("once macOS allows Compendium to see other apps' keys, the shortcut is set up again", () => {
		const sys = fakeSystem({ trusted: false });
		const bar = createBarController(sys.platform);
		bar.apply(ON);
		expect(bar.status()).toEqual({ error: null, trusted: false });
		sys.setTrusted(true);
		expect(bar.status()).toEqual({ error: null, trusted: true });
		expect(sys.log.slice(-2)).toEqual(["unregister Control+Option+K", "register Control+Option+K"]);
		bar.status();
		expect(sys.log.filter((l) => l.startsWith("register"))).toHaveLength(2); // only once
	});

	test("stop (quit, or the main window closing) lets go and closes the window", () => {
		const sys = fakeSystem();
		const bar = createBarController(sys.platform);
		bar.apply(ON);
		sys.press();
		bar.stop();
		expect(sys.registered.size).toBe(0);
		expect(sys.windows[0]!.closed).toBe(true);
	});

	test("a failure while showing is logged and the bar carries on, hidden", () => {
		const sys = fakeSystem();
		const bar = createBarController({
			...sys.platform,
			createWindow: () => {
				throw new Error("no window for you");
			},
		});
		bar.apply(ON);
		sys.press();
		expect(bar.state).toBe("hidden");
		expect(sys.log.some((l) => l.startsWith("log the command bar couldn't handle"))).toBe(true);
	});
});

// --- the setting and its RPC ------------------------------------------------------------------------

function freshDb(): Db {
	const db = openDatabase(":memory:");
	migrate(db);
	return db;
}

function makeCore(globalBar?: Partial<GlobalBarShell>, opened: string[] = []) {
	const db = freshDb();
	const calls: string[] = [];
	const bar: GlobalBarShell | undefined = globalBar && {
		apply: (s) => (calls.push(`apply ${s.enabled ? toAccelerator(s.shortcut) : "off"}`), null),
		hold: (on) => void calls.push(`hold ${on}`),
		status: () => ({ error: null, trusted: true }),
		hide: () => void calls.push("hide"),
		open: (to) => void calls.push(`open ${to}`),
		...globalBar,
	};
	const shell: Shell = {
		pickFolder: async () => null,
		pickImageFile: async () => null,
		pickImportFile: async () => null,
		reveal: () => {},
		openExternal: (url) => void opened.push(url),
		globalBar: bar,
	};
	const core = createCore({ db, secrets: memoryStore(), shell, app: { name: "Compendium", version: "0.1.0", channel: "test", dataDir: "/data", dbPath: ":memory:", snapshot: null } });
	return { db, core, calls };
}

describe("the global_bar setting", () => {
	test("off by default, with ⌃⌥K, and nothing stored until it's changed", () => {
		const db = freshDb();
		expect(getSetting(db, "global_bar")).toEqual(OFF);
		expect(db.query("SELECT 1 FROM settings WHERE key = 'global_bar'").get()).toBeNull();
	});

	test("a row that can't be read never stops the app: it reads as off", () => {
		const db = freshDb();
		db.query("INSERT INTO settings (key, value) VALUES ('global_bar', ?)").run(JSON.stringify({ enabled: true, shortcut: { modifiers: ["command"], key: "K" } }));
		expect(() => getSetting(db, "global_bar")).toThrow();
		expect(readGlobalBar(db)).toEqual(OFF);
	});

	test("changes merge into what's stored, in one spelling", () => {
		const db = freshDb();
		expect(saveGlobalBar(db, { enabled: true })).toEqual({ ok: true });
		expect(saveGlobalBar(db, { shortcut: { modifiers: ["option", "control", "option"], key: "j" } })).toEqual({ ok: true });
		expect(readGlobalBar(db)).toEqual({ enabled: true, shortcut: { modifiers: ["control", "option"], key: "J" } });
	});

	test("a shortcut Compendium can't use is refused with the reason, and nothing changes", () => {
		const db = freshDb();
		const r = saveGlobalBar(db, { enabled: true, shortcut: { modifiers: ["command"], key: "K" } });
		expect(r.ok).toBe(false);
		expect(!r.ok && r.error).toMatch(/two of/);
		expect(saveGlobalBar(db, { shortcut: { modifiers: ["control", "option"], key: "Tab" } }).ok).toBe(false);
		expect(saveGlobalBar(db, { enabled: "yes" }).ok).toBe(false);
		expect(readGlobalBar(db)).toEqual(OFF);
	});

	test("one macOS refuses puts the previous setting back, stored and applied", () => {
		const db = freshDb();
		const applied: string[] = [];
		const apply = (s: GlobalBarSetting) => {
			applied.push(s.enabled ? toAccelerator(s.shortcut) : "off");
			return s.shortcut.key === "J" ? "Compendium couldn't listen for ⌃⌥J. Try another shortcut." : null;
		};
		expect(saveGlobalBar(db, { enabled: true }, apply)).toEqual({ ok: true });
		const r = saveGlobalBar(db, { shortcut: { modifiers: ["control", "option"], key: "J" } }, apply);
		expect(r).toEqual({ ok: false, error: "Compendium couldn't listen for ⌃⌥J. Try another shortcut." });
		expect(readGlobalBar(db)).toEqual(ON);
		expect(applied).toEqual(["Control+Option+K", "Control+Option+J", "Control+Option+K"]);
	});
});

describe("the command bar's RPC", () => {
	test("getGlobalBar: the setting, whether the app has a bar, and how it's going", async () => {
		const { core } = makeCore({ status: () => ({ error: "nope", trusted: false }) });
		expect(await core.getGlobalBar({})).toEqual({ ...OFF, available: true, error: "nope", trusted: false });
		// The browser preview and the tests have no bar: the setting still reads and saves.
		const preview = makeCore();
		expect(await preview.core.getGlobalBar({})).toEqual({ ...OFF, available: false, error: null, trusted: null });
		expect((await preview.core.setGlobalBar({ enabled: true })).ok).toBe(true);
	});

	test("setGlobalBar applies at once and answers with the new view; a refusal keeps the old one", async () => {
		const { core, calls } = makeCore({ apply: (s) => (calls.push(`apply ${s.enabled}`), s.shortcut.key === "J" ? "refused" : null) });
		const on = await core.setGlobalBar({ enabled: true });
		expect(on).toEqual({ ok: true, view: { ...ON, available: true, error: null, trusted: true } });
		const bad = await core.setGlobalBar({ shortcut: { modifiers: ["control", "option"], key: "J" } });
		expect(bad.ok).toBe(false);
		expect(bad.view.shortcut).toEqual(DEFAULT_SHORTCUT);
		expect(calls).toEqual(["apply true", "apply true", "apply true"]);
	});

	test("hold, hide and open reach the bar; open only takes a page of the app", async () => {
		const { core, calls } = makeCore({});
		await core.holdGlobalShortcut({ hold: true });
		await core.hideBar({});
		await core.openInMainWindow({ to: "/work/abc" });
		expect(calls).toEqual(["hold true", "hide", "open /work/abc"]);
		for (const to of ["https://example.com", "//evil.example", "work/abc", "/work/a b"]) await expect(core.openInMainWindow({ to })).rejects.toThrow();
	});

	test("openAccessibilitySettings opens System Settings' Accessibility pane", async () => {
		const opened: string[] = [];
		const { core } = makeCore({}, opened);
		expect(await core.openAccessibilitySettings({})).toEqual({ ok: true });
		expect(opened).toEqual(["x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"]);
	});
});
