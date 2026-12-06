import { useState, type ReactNode } from "react";

// Small pieces every part of the work page uses: section headings, label/value rows, the chevron
// on popup buttons, little tags, and a couple of formatting helpers.

export const RELEASE_LABEL = { releasing: "Releasing", finished: "Finished", hiatus: "On hiatus", cancelled: "Cancelled", upcoming: "Upcoming" } as const;

/** A Date as YYYY-MM-DD in local time (the calendar day you'd say it happened on). */
export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** A section of the page: the shared .sh heading (serif 21) with an optional count. */
export function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
	return (
		<section className="mt-[34px]">
			<h2 className="sh">
				{title}
				{count !== undefined && <span>{count}</span>}
			</h2>
			{children}
		</section>
	);
}

/** A group inside a section (the About disclosure's Who Made It, Details…): the shared .sh3 heading. */
export function Group({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
	return (
		<div className="mt-6 first:mt-1">
			<h3 className="sh3">
				{title}
				{count !== undefined && <span>{count}</span>}
			</h3>
			{children}
		</div>
	);
}

/**
 * One quiet disclosure row, like a Finder disclosure triangle: the .sh heading with a chevron that
 * turns, and its contents easing in under it. Closed until you open it, on every visit.
 */
export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
	const [open, setOpen] = useState(false);
	return (
		<section className="mt-[34px]">
			<h2 className="sh">
				<button type="button" className="w-disclose" aria-expanded={open} onClick={() => setOpen(!open)}>
					<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
						<path d="m3.5 2 3 3-3 3" />
					</svg>
					{title}
				</button>
			</h2>
			{open && <div className="w-disclosed">{children}</div>}
		</section>
	);
}

export function Rows({ rows }: { rows: [string, ReactNode][] }) {
	return (
		<div className="max-w-[640px]">
			{rows.map(([k, v]) => (
				<div key={k} className="flex gap-4 border-line py-[7px] text-[12.5px] [&+&]:border-t">
					<span className="w-[110px] shrink-0 text-text-3">{k}</span>
					<span className="min-w-0 flex-1 [user-select:text]">{v}</span>
				</div>
			))}
		</div>
	);
}

/** "Show All", "Show Less": a quiet text button (the accent is kept for the page's primary action). */
export const LinkButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
	<button type="button" className="mt-1.5 text-[12px] font-medium text-text-2 hover:text-text" onClick={onClick}>
		{children}
	</button>
);

export const Chevron = () => (
	<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-[9px] w-[9px] text-text-2">
		<path d="m2 3.5 3 3 3-3" />
	</svg>
);

export const Tag = ({ children }: { children: ReactNode }) => (
	<span className="rounded bg-fill-2 px-1.5 py-px text-[10px] font-semibold text-text-2">{children}</span>
);
