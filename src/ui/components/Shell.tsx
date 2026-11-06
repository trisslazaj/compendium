import { useEffect, useState } from "react";
import { Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api, inApp, onMenu } from "../rpc";
import { NAV } from "../router";
import { Palette } from "./Palette";
import type { MenuAction } from "../../shared/rpc";

export function Shell() {
	const navigate = useNavigate();
	const [paletteOpen, setPaletteOpen] = useState(false);

	useEffect(() => {
		const handle = (action: MenuAction) => {
			if (action === "palette") return setPaletteOpen((open) => !open);
			const item = NAV.find((n) => n.action === action);
			if (item) {
				setPaletteOpen(false);
				navigate({ to: item.to });
			}
		};
		const off = onMenu(handle);

		// In the app, ⌘K and ⌘1–6 come from the menu bar. The browser preview has no menu bar,
		// so it listens for the same keys directly.
		if (inApp) return off;
		const onKey = (e: KeyboardEvent) => {
			if (!e.metaKey) return;
			if (e.key === "k") handle("palette");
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
	}, [navigate]);

	return (
		<div className="flex h-full">
			<nav className="w-52 shrink-0 border-r border-seam bg-niche flex flex-col">
				<div className="px-5 pt-6 pb-8 text-xs tracking-[0.35em] uppercase text-ash">Compendium</div>
				<ul className="flex flex-col">
					{NAV.map((item) => (
						<li key={item.to}>
							<Link
								to={item.to}
								className="flex items-center justify-between px-5 py-2 text-ash hover:text-bone hover:bg-steel-lo"
								activeProps={{ className: "!text-bone bg-concrete border-l-2 border-rust" }}
								activeOptions={{ exact: true }}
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
					className="mt-auto mx-4 mb-3 flex items-center justify-between border border-seam px-3 py-2 text-left text-sm text-ash hover:text-bone"
				>
					<span>Search or add</span>
					<kbd className="font-mono text-[11px] text-ash-dim">⌘K</kbd>
				</button>
				<BuildTag />
			</nav>
			<main className="flex-1 overflow-y-auto">
				<Outlet />
			</main>
			{paletteOpen && <Palette onClose={() => setPaletteOpen(false)} />}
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
