import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, Outlet, useCanGoBack, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, inApp, onInvalidate, onMenu, onQueue } from "../rpc";
import { HOTKEYS, NAV, PRIMARY_ACTIONS, SIDEBAR_BOTTOM } from "../nav";
import { useUiActions, useUiValues } from "../state";
import { useKeys } from "../lib/keys";
import { useSidebar } from "../lib/sidebar";
import { Hotkeys } from "./Hotkeys";
import { Notices } from "./Notices";
import { Palette } from "./Palette";
import { ThreadHost } from "./Thread";
import { QuickLookHost } from "./QuickLook";
import { WorkForm } from "./WorkForm";
import type { LibraryQuery, MenuAction } from "../../shared/rpc";

// The window: sidebar, toolbar (back/forward, view title, view tools), scope bar, and the scrolling
// content, with short notices floating over its bottom edge. Pages fill the toolbar and scope bar
// with <PageChrome>.

interface Slots {
	title: HTMLElement | null;
	tools: HTMLElement | null;
	scope: HTMLElement | null;
}
const SlotsCtx = createContext<Slots>({ title: null, tools: null, scope: null });

/**
 * A page's part of the window chrome: the toolbar title and subtitle, view tools, and the scope bar (status tabs and popups; hidden when a page passes none).
 */
export function PageChrome({ title, subtitle, tools, scope }: { title?: ReactNode; subtitle?: ReactNode; tools?: ReactNode; scope?: ReactNode }) {
	const slots = useContext(SlotsCtx);
	return (
		<>
			{slots.title &&
				title !== undefined &&
				createPortal(
					<>
						<b>{title}</b>
						{subtitle ? <span>{subtitle}</span> : null}
					</>,
					slots.title,
				)}
			{slots.tools && tools ? createPortal(tools, slots.tools) : null}
			{slots.scope && scope ? createPortal(scope, slots.scope) : null}
		</>
	);
}

// The shortest query that matches the Library's default one, so the sidebar count shares its cache.
const ALL: LibraryQuery = { status: "all", group: null, kind: null, q: "", sort: "updated" };

const VIEW_NAME: Record<string, string> = { ...Object.fromEntries(NAV.map((n) => [n.to, n.label])), "/backlog": "Backlog" };

/** Pages that hang off one sidebar view, however you got to them: that view stays highlighted. */
const PARENT_VIEW: Record<string, string> = { "/tiers": "/stats", "/diary": "/", "/import": "/settings", "/roughly-when": "/stats" };

/**
 * Past this much scroll, the main column is marked data-scrolled. A page whose own heading has
 * scrolled away can then show its name in the toolbar: wrap the PageChrome title in .tb-late.
 */
const SCROLLED_PAST = 150;

export function Shell() {
	const navigate = useNavigate();
	const router = useRouter();
	const qc = useQueryClient();
	const canGoBack = useCanGoBack();
	const { addOpen, paletteOpen } = useUiValues();
	const { setAddOpen, setPaletteOpen, setQueue } = useUiActions();
	// The page on screen, not the one being loaded: `location` changes the moment a navigation starts,
	// while the old page is still mounted. Keyed on that, the scroll restore below scrolled the page
	// you were leaving (and saved the wrong position for it). `resolvedLocation` changes with the page.
	const path = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).pathname });
	// State setters are stable, so React hands each slot element over once.
	const [titleEl, setTitleEl] = useState<HTMLElement | null>(null);
	const [toolsEl, setToolsEl] = useState<HTMLElement | null>(null);
	const [scopeEl, setScopeEl] = useState<HTMLElement | null>(null);
	const slots = useMemo<Slots>(() => ({ title: titleEl, tools: toolsEl, scope: scopeEl }), [titleEl, toolsEl, scopeEl]);
	const content = useRef<HTMLElement>(null);
	// The Hotkeys overlay: not a view, so it lives here rather than in the router.
	const [hotkeysOpen, setHotkeysOpen] = useState(false);
	const side = useSidebar();
	const toggleSide = side.toggle;

	// The sidebar keeps the list view you came from highlighted on a work page.
	const lastList = useRef("/library");
	const isList = path in VIEW_NAME;
	if (isList) lastList.current = path;
	const navPath = PARENT_VIEW[path] ?? PARENT_VIEW[lastList.current] ?? lastList.current;

	// Loaded up front, so the Library opens with its wall already there.
	useQuery({ queryKey: ["library", ALL], queryFn: () => api.listLibrary(ALL) });

	// Each page keeps its scroll position when you come back to it.
	const scroll = useRef(new Map<string, number>());
	const pathRef = useRef(path);
	useLayoutEffect(() => {
		pathRef.current = path;
		const el = content.current;
		if (!el) return;
		el.scrollTop = scroll.current.get(path) ?? 0;
		el.parentElement?.toggleAttribute("data-scrolled", el.scrollTop > SCROLLED_PAST);
	}, [path]);

	useEffect(() => {
		const offInvalidate = onInvalidate((keys) => keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] })));
		const offQueue = onQueue(setQueue);
		return () => {
			offInvalidate();
			offQueue();
		};
	}, [qc, setQueue]);

	useEffect(() => {
		const handle = (action: MenuAction) => {
			// Every menu command (⌘K, ⌘N, ⌘1–9, ⌘,, ⌘[ ⌘]) takes over from the Hotkeys sheet.
			setHotkeysOpen(false);
			if (action === "palette") return setPaletteOpen((open) => !open);
			if (action === "sidebar") return toggleSide();
			if (action === "back") return router.history.back();
			if (action === "forward") return router.history.forward();
			if (action === "add") {
				setPaletteOpen(false);
				return setAddOpen(true);
			}
			const item = NAV.find((n) => n.action === action);
			if (item) {
				setPaletteOpen(false);
				void navigate({ to: item.to });
			}
		};
		const off = onMenu(handle);

		// In the app, ⌘K, ⌘B, ⌘N, ⌘[ ⌘], ⌘1–9 and ⌘, come from the menu bar. The browser preview has no menu
		// bar, so it listens for the same keys directly.
		if (inApp) return off;
		const onKey = (e: KeyboardEvent) => {
			if (!e.metaKey) return;
			if (e.key === "k") handle("palette");
			else if (e.key === "b") handle("sidebar");
			else if (e.key === "n") handle("add");
			else if (e.key === "[") handle("back");
			else if (e.key === "]") handle("forward");
			else {
				const item = NAV.find((n) => n.key === e.key);
				if (item) handle(item.action);
				else return;
			}
			e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => {
			off();
			window.removeEventListener("keydown", onKey);
		};
	}, [navigate, router, setAddOpen, setPaletteOpen, toggleSide]);

	// ? opens the Hotkeys sheet from anywhere but a text field (useKeys skips those, and stands down
	// while the palette, a dialog or a menu is open). The open sheet handles ? and Esc itself.
	useKeys((e) => {
		if (e.key !== HOTKEYS.key) return;
		e.preventDefault();
		setHotkeysOpen(true);
	});

	// Import lines waiting for a decision; the badge shows only when there are some.
	const review = useQuery({ queryKey: ["review"], queryFn: () => api.listReview({}), select: (d) => d.items.length });
	const top = PRIMARY_ACTIONS.map((a) => NAV.find((n) => n.action === a)!);
	const item = (n: (typeof NAV)[number]) => (
		<Link key={n.to} to={n.to} className={`side-item${navPath === n.to ? " on" : ""}`} title={`${n.label} (⌘${n.key})`}>
			{ICONS[n.action]}
			{n.action === "review" ? "Unmatched titles" : n.label}
			{n.action === "review" && review.data ? <span className="n due">{review.data}</span> : null}
		</Link>
	);
	// Hotkeys sits in the bottom group but opens an overlay; it's never the highlighted view.
	const bottom = SIDEBAR_BOTTOM.map((a) => {
		if (a === "review" && !review.data) return null;
		if (a !== "hotkeys") return item(NAV.find((n) => n.action === a)!);
		return (
			<button
				key="hotkeys"
				type="button"
				className="side-item side-help"
				aria-label="Hotkeys"
				aria-haspopup="dialog"
				aria-expanded={hotkeysOpen}
				title={`${HOTKEYS.label} (${HOTKEYS.key})`}
				onClick={() => setHotkeysOpen((open) => !open)}
			>
				{HOTKEYS_ICON}
			</button>
		);
	});

	return (
		<SlotsCtx.Provider value={slots}>
			<div className={`app-shell${side.hidden ? " no-side" : ""}${side.out ? " side-out" : ""}`}>
				{side.hidden && <div className="side-edge" {...side.edge} />}
				<aside
					id="sidebar"
					className="side"
					inert={side.hidden && !side.out}
					{...side.panel}
					onClick={(e) => side.hidden && (e.target as HTMLElement).closest("a, button") && side.away()}
				>
					<div className="side-brand">
						<svg viewBox="152 152 728 728" aria-hidden="true">
							<polygon points="648,152 760,224 760,880 648,880" fill="currentColor" opacity=".45" />
							<rect x="272" y="152" width="384" height="728" rx="6" fill="currentColor" />
							<rect x="384" y="600" width="160" height="280" rx="6" fill="var(--color-accent)" />
						</svg>
						Compendium
					</div>
					<button type="button" className="side-item side-search" aria-keyshortcuts="Meta+k" onClick={() => setPaletteOpen(true)}>
						<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
							<circle cx="6.8" cy="6.8" r="4.8" /><path d="m10.5 10.5 3.6 3.6" strokeLinecap="round" />
						</svg>
						Search or Add <kbd>⌘K</kbd>
					</button>
					<nav className="side-nav">
						{top.flatMap((n) =>
							n.action === "library"
								? [
										item(n),
										<Link key="backlog" to="/backlog" className={`side-item${navPath === "/backlog" ? " on" : ""}`}>
											<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round">
												<path d="M3.5 2.8a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v11.4L8 11l-4.5 3.2z" />
											</svg>
											Backlog
										</Link>,
									]
								: [item(n)],
						)}
					</nav>
					<nav className="side-nav bottom">{bottom}</nav>
					<BuildTag />
				</aside>

				<div className="main-col">
					<header className="toolbar">
						<div className="tb-nav">
							<button
								type="button"
								className="icon-btn"
								aria-label={side.hidden ? "Show Sidebar" : "Hide Sidebar"}
								aria-controls="sidebar"
								aria-expanded={!side.hidden}
								aria-keyshortcuts="Meta+b"
								title={side.hidden ? "Show Sidebar (⌘B)" : "Hide Sidebar (⌘B)"}
								onClick={toggleSide}
								{...side.button}
							>
								<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
									<rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2" />
									<path d="M6.2 2.8v10.4" />
								</svg>
							</button>
							<button type="button" className="icon-btn" title="Back (⌘[)" disabled={!canGoBack} onClick={() => router.history.back()}>
								<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
									<path d="M10 3 5 8l5 5" />
								</svg>
							</button>
							<button type="button" className="icon-btn" title="Forward (⌘])" onClick={() => router.history.forward()}>
								<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
									<path d="m6 3 5 5-5 5" />
								</svg>
							</button>
						</div>
						<div className="tb-title">
							<div className="tb-title-slot" ref={setTitleEl} />
							<div className="tb-title-default">
								{/* A page that isn't a sidebar view (a work, a Browse hit) names itself, or shows nothing. */}
								<b>{isList ? VIEW_NAME[path] : ""}</b>
							</div>
						</div>
						<div className="tb-tools">
							<div className="tb-slot" ref={setToolsEl} />

						</div>
					</header>
					<div className="scope" ref={setScopeEl} />
					<main
						ref={content}
						className="content"
						data-content
						tabIndex={-1}
						onScroll={(e) => {
							const top = e.currentTarget.scrollTop;
							scroll.current.set(pathRef.current, top);
							e.currentTarget.parentElement?.toggleAttribute("data-scrolled", top > SCROLLED_PAST);
						}}
					>
						<Outlet />
					</main>
					<Notices />
				</div>
			</div>
			<QuickLookHost />
			<ThreadHost />
			{hotkeysOpen && <Hotkeys onClose={() => setHotkeysOpen(false)} />}
			{paletteOpen && <Palette onClose={() => setPaletteOpen(false)} />}
			{addOpen && <WorkForm onClose={() => setAddOpen(false)} />}
		</SlotsCtx.Provider>
	);
}

/** Version and channel, so a dev build is always recognisable. */
function BuildTag() {
	const info = useQuery({ queryKey: ["appInfo"], queryFn: () => api.getAppInfo({}) });
	if (!info.data || info.data.channel === "stable") return null;
	return (
		<div className="side-build">
			v{info.data.version} · {info.data.channel}
		</div>
	);
}

// --- popup menus for the scope bar -------------------------------------------------------

export type PopOption<V extends string> = { value: V; label: string; on?: boolean; indent?: boolean } | "-";

const chevron = (
	<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
		<path d="m2 3.5 3 3 3-3" />
	</svg>
);

/** A scope bar popup button ("Sort: Recently Updated ⌄") with a native-style menu. */
export function PopButton<V extends string>({ label, value, options, onPick }: { label?: string; value: string; options: PopOption<V>[]; onPick: (v: V) => void }) {
	const btn = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	return (
		<>
			<button ref={btn} type="button" className="pop" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
				{label && <span className="lbl">{label}</span>}
				{value}
				{chevron}
			</button>
			{open && btn.current && <PopMenu anchor={btn.current} options={options} onPick={onPick} onClose={() => setOpen(false)} />}
		</>
	);
}

function PopMenu<V extends string>({ anchor, options, onPick, onClose }: { anchor: HTMLElement; options: PopOption<V>[]; onPick: (v: V) => void; onClose: () => void }) {
	const box = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
	const picks = options.flatMap((o, i) => (o === "-" ? [] : [i]));
	const [hot, setHot] = useState(() => options.findIndex((o) => o !== "-" && o.on));
	const live = useRef({ hot, picks, options, onPick, onClose });
	live.current = { hot, picks, options, onPick, onClose };

	useLayoutEffect(() => {
		const r = anchor.getBoundingClientRect();
		const w = box.current?.offsetWidth ?? 200;
		const h = box.current?.offsetHeight ?? 200;
		const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
		const below = r.bottom + 4;
		setPos({ left, top: below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 4) : below });
	}, [anchor]);

	useEffect(() => {
		const pick = (i: number) => {
			const o = live.current.options[i];
			if (!o || o === "-") return;
			live.current.onClose();
			live.current.onPick(o.value);
		};
		const onKey = (e: KeyboardEvent) => {
			const s = live.current;
			if (e.key === "Escape") s.onClose();
			else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
				const at = s.picks.indexOf(s.hot);
				const next = e.key === "ArrowDown" ? Math.min(s.picks.length - 1, at + 1) : Math.max(0, at < 0 ? s.picks.length - 1 : at - 1);
				setHot(s.picks[next] ?? -1);
				box.current?.querySelectorAll("button")[next]?.scrollIntoView({block:"nearest"});
			} else if (e.key === "Enter" || e.key === " ") pick(s.hot);
			else if (e.key !== "Tab") return;
			// The menu owns the keyboard while it's open.
			e.preventDefault();
			e.stopPropagation();
		};
		const onDown = (e: MouseEvent) => {
			if (box.current?.contains(e.target as Node) || anchor.contains(e.target as Node)) return;
			live.current.onClose();
		};
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("mousedown", onDown, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("mousedown", onDown, true);
		};
	}, [anchor]);

	return createPortal(
		<div ref={box} className="menu" data-dialog role="menu" style={pos ?? { left: -9999, top: -9999 }}>
			{options.map((o, i) =>
				o === "-" ? (
					<hr key={`-${i}`} />
				) : (
					<button
						key={o.value}
						type="button"
						role="menuitemradio"
						aria-checked={Boolean(o.on)}
						className={`${o.on ? "on" : ""}${hot === i ? " hot" : ""}${o.indent ? " indent" : ""}`}
						onMouseEnter={() => setHot(i)}
						onClick={() => {
							onClose();
							onPick(o.value);
						}}
					>
						{o.label}
					</button>
				),
			)}
		</div>,
		document.body,
	);
}

// --- sidebar icons -----------------------------------------------------------------------

const icon = (children: ReactNode, extra: Record<string, string> = {}) => (
	<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" {...extra}>
		{children}
	</svg>
);

const ICONS: Record<MenuAction, ReactNode> = {
	home: icon(<path d="M2.5 7 8 2.5 13.5 7v6.5h-3.5v-4H6v4H2.5z" />),
	library: icon(
		<>
			<rect x="2" y="2.5" width="3" height="11" rx=".6" />
			<rect x="6.5" y="2.5" width="3" height="11" rx=".6" />
			<path d="m11 3.4 2.6-.7 2 10.6-2.6.6z" />
		</>,
	),
	tiers: icon(
		<>
			<path d="M8 2 14 5 8 8 2 5z" />
			<path d="m2 8 6 3 6-3M2 11l6 3 6-3" />
		</>,
	),
	// A note with a folded corner and two lines of writing.
	commonplace: icon(
		<>
			<path d="M3 2.5h10v7.2l-3.3 3.8H3z" />
			<path d="M9.7 13.5V9.7H13M5.5 5.5h5M5.5 8h3" />
		</>,
	),
	browse: icon(
		<>
			<circle cx="8" cy="8" r="6" />
			<path d="m10.6 5.4-1.5 3.7-3.7 1.5 1.5-3.7z" />
		</>,
	),
	// A die showing three.
	pick: icon(
		<>
			<rect x="2.5" y="2.5" width="11" height="11" rx="2.4" />
			<path d="M5.6 5.6h.01M8 8h.01M10.4 10.4h.01" strokeWidth="1.9" />
		</>,
	),
	stats: icon(<path d="M3 13V9M6.3 13V5M9.6 13V7.5M13 13V3" />),
	review: icon(
		<>
			<circle cx="8" cy="8" r="5.8" />
			<path d="m5.4 8.2 1.8 1.8 3.5-3.7" />
		</>,
	),
	import: icon(
		<>
			<path d="M8 2.5v7.5M5 7l3 3 3-3" />
			<path d="M2.5 10.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2" />
		</>,
	),
	settings: icon(
		<>
			<circle cx="8" cy="8" r="2.2" />
			<path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1" />
		</>,
	),
	palette: null,
	add: null,
	back: null,
	forward: null,
	sidebar: null,
};

// A keyboard: two rows of keys and a space bar.
const HOTKEYS_ICON = icon(
	<>
		<rect x="1.5" y="3.5" width="13" height="9" rx="1.6" />
		<path d="M4.3 6.5h.01M6.77 6.5h.01M9.23 6.5h.01M11.7 6.5h.01M4.3 9.5h.01M11.7 9.5h.01M6.5 9.5h3" />
	</>,
);
