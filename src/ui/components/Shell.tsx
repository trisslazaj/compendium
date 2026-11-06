import { useEffect, useState } from "react";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api, inApp, onMenu } from "../rpc";
import { NAV } from "../router";
import { useUi } from "../state";
import { Palette } from "./Palette";
import { StatusBar } from "./StatusBar";
import { WorkForm } from "./WorkForm";
import type { MenuAction } from "../../shared/rpc";

export function Shell() {
	const navigate = useNavigate();
	const { addOpen, setAddOpen, toasts, setFocused } = useUi();
	const [paletteOpen, setPaletteOpen] = useState(false);
	const path = useRouterState({ select: (s) => s.location.pathname });
	const showStatusBar = path === "/" || path === "/tiers";

	useEffect(() => setFocused(null), [path, setFocused]);

	useEffect(() => {
		const handle = (action: MenuAction) => {
			if (action === "palette") return setPaletteOpen((open) => !open);
			if (action === "back") return window.history.back();
			if (action === "forward") return window.history.forward();
			if (action === "add") {
				setPaletteOpen(false);
				return setAddOpen(true);
			}
			const item = NAV.find((n) => n.action === action);
			if (item) {
				setPaletteOpen(false);
				navigate({ to: item.to });
			}
		};
		const off = onMenu(handle);

		// In the app, ⌘K, ⌘N and ⌘1–6 come from the menu bar. The browser preview has no menu bar,
		// so it listens for the same keys directly.
		if (inApp) return off;
		const onKey = (e: KeyboardEvent) => {
			if (!e.metaKey) return;
			if (e.key === "k") handle("palette");
			else if (e.key === "n") handle("add");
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
	}, [navigate, setAddOpen]);

	return (
		<div className="flex h-full">
			<nav className="flex w-52 shrink-0 flex-col border-r border-seam bg-niche">
				<div className="px-5 pb-8 pt-6 text-xs uppercase tracking-[0.35em] text-ash">Compendium</div>
				<ul className="flex flex-col">
					{NAV.map((item) => (
						<li key={item.to}>
							<Link
								to={item.to}
								className="flex items-center justify-between px-5 py-2 text-ash hover:bg-steel-lo hover:text-bone"
								activeProps={{ className: "!text-bone bg-concrete border-l-2 border-rust" }}
								activeOptions={{ exact: item.to === "/" }}
							>
								<span>{item.label}</span>
								<kbd className="font-mono text-[11px] text-ash-dim">⌘{item.key}</kbd>
							</Link>
						</li>
					))}
				</ul>
				<button
					type="button"
					onClick={() => setPaletteOpen(true)}
					className="mx-4 mb-3 mt-auto flex items-center justify-between border border-seam px-3 py-2 text-left text-sm text-ash hover:text-bone"
				>
					<span>Search or add</span>
					<kbd className="font-mono text-[11px] text-ash-dim">⌘K</kbd>
				</button>
				<BuildTag />
			</nav>
			<div className="flex min-w-0 flex-1 flex-col">
				<main className="min-h-0 flex-1 overflow-y-auto">
					<Outlet />
				</main>
				{showStatusBar && <StatusBar />}
			</div>
			{paletteOpen && <Palette onClose={() => setPaletteOpen(false)} />}
			{addOpen && <WorkForm onClose={() => setAddOpen(false)} />}
			<div className="pointer-events-none fixed bottom-12 right-6 z-[60] flex flex-col items-end gap-2">
				{toasts.map((t) => (
					<div
						key={t.id}
						className={`pointer-events-auto max-w-md border px-4 py-2 text-sm shadow-xl ${t.tone === "error" ? "border-rust bg-concrete text-rust-hot" : "border-seam bg-concrete text-bone"}`}
					>
						{t.text}
					</div>
				))}
			</div>
		</div>
	);
}

/** Version and channel, so a dev build is always recognisable. */
function BuildTag() {
	const info = useQuery({ queryKey: ["appInfo"], queryFn: () => api.getAppInfo({}) });
	if (!info.data) return <div className="mx-5 mb-4 h-4" />;
	const { version, channel } = info.data;
	return (
		<div className="mx-5 mb-4 font-mono text-[11px] text-ash-dim">
			v{version}
			{channel !== "stable" && <span className="ml-2 border border-rust px-1 text-rust">{channel}</span>}
		</div>
	);
}
