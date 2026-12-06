import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isBuiltinKind } from "../../../shared/kinds";
import type { Result } from "../../../shared/rpc";
import { useRefreshLibrary } from "../../lib/mutations";

// System Settings-style pieces, shared by every section of the Settings page. Boxed groups belong
// only here (docs/design/README.md).

/** A section's heading: the app's one section style (.sh), with an optional line under it. */
export function Heading({ children, hint, first }: { children: ReactNode; hint?: ReactNode; first?: boolean }) {
	return (
		<div className={first ? "mb-3" : "mb-3 mt-10"}>
			<h2 className={`sh ${hint ? "mb-1" : "mb-0"}`}>{children}</h2>
			{hint && <div className="text-[12px] text-text-3">{hint}</div>}
		</div>
	);
}

const BOX = "overflow-hidden rounded-[10px] bg-fill shadow-[inset_0_0_0_0.5px_var(--color-line)]";

/** A rounded box of rows with hairlines between them. */
export function Group({ children, className = "" }: { children: ReactNode; className?: string }) {
	return <div className={`${BOX} ${className}`}>{children}</div>;
}

/**
 * A long editor folded into one row of a Group: its name and how many things are in it, with a
 * chevron on the right, the way System Settings lists what opens. A click opens it in place.
 * Folds that follow each other in one Group get a hairline between them.
 */
export function Fold({ label, count, defaultOpen = false, children }: { label: ReactNode; count?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
	const [open, setOpen] = useState(defaultOpen);
	return (
		<div className="border-line [&+&]:border-t">
			<button type="button" className={`${ROW} w-full text-left`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
				<span className="min-w-0 flex-1">{label}</span>
				{count !== undefined && <span className="text-text-3 tabular-nums">{count}</span>}
				<svg
					viewBox="0 0 16 16"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.6"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden
					className={`h-3.5 w-3.5 shrink-0 text-text-3 transition-transform duration-150 ease-[cubic-bezier(.2,.8,.2,1)] ${open ? "rotate-90" : ""}`}
				>
					<path d="m6 3.5 4.5 4.5L6 12.5" />
				</svg>
			</button>
			{open && <div className="border-t border-line">{children}</div>}
		</div>
	);
}

/** A line of explanation inside an open Fold, over its rows. */
export const FoldHint = ({ children }: { children: ReactNode }) => <p className="border-b border-line px-3.5 py-2 text-[12px] text-text-3">{children}</p>;

/** One row of a Group. Rows that follow each other get a hairline between them. */
export const ROW = "flex min-h-[42px] items-center gap-4 border-line px-3.5 py-[7px] [&+&]:border-t";

export function GroupRow({ label, children }: { label: ReactNode; children: ReactNode }) {
	return (
		<div className={ROW}>
			<span className="w-[110px] shrink-0 text-text-2">{label}</span>
			<span className="flex min-w-0 flex-1 items-center gap-2.5">{children}</span>
		</div>
	);
}

export const Path = ({ children }: { children: ReactNode }) => (
	<span className="min-w-0 flex-1 truncate text-[12.5px] text-text-2 [user-select:text]" title={String(children)}>
		{children}
	</span>
);

export const StatusDot = ({ on }: { on: boolean }) => (
	<span aria-label={on ? "on" : "off"} className={`inline-block h-2 w-2 shrink-0 rounded-full ${on ? "bg-accent" : "border border-text-3"}`} />
);

export const ErrorText = ({ children }: { children: ReactNode }) => <p className="mt-1.5 text-[12px] text-danger">{children}</p>;

/** An error inside an open Fold, under its rows. */
export const FoldError = ({ children }: { children: ReactNode }) => <p className="border-t border-line px-3.5 py-2 text-[12px] text-danger">{children}</p>;

/**
 * A text field that saves when you leave it or press ↩, the way System Settings fields do. Esc puts
 * the saved value back. If the save is refused, the field shows the saved value again (the section
 * shows why), so what you see is always what's stored.
 */
export function InlineField({
	value,
	onCommit,
	lowercase = false,
	className = "",
	...rest
}: {
	value: string;
	/** Saves the new (trimmed) text. Resolves to an error message, or null once it's saved. */
	onCommit: (text: string) => Promise<string | null>;
	/** Lowercases as you type (palette prefixes are stored lowercase). */
	lowercase?: boolean;
	className?: string;
	placeholder?: string;
	maxLength?: number;
	"aria-label"?: string;
}) {
	const [text, setText] = useState(value);
	const editing = useRef(false);
	const cancelled = useRef(false);
	// Follow the stored value, except while you're typing in the field.
	useEffect(() => {
		if (!editing.current) setText(value);
	}, [value]);

	const finish = async () => {
		editing.current = false;
		const next = text.trim();
		if (cancelled.current || next === value) {
			cancelled.current = false;
			return setText(value);
		}
		setText(next);
		if (await onCommit(next)) setText(value);
	};

	return (
		<input
			{...rest}
			className={`field min-w-0 !py-1 ${className}`}
			value={text}
			spellCheck={false}
			autoComplete="off"
			onChange={(e) => setText(lowercase ? e.target.value.toLowerCase() : e.target.value)}
			onFocus={() => {
				editing.current = true;
			}}
			onBlur={() => void finish()}
			onKeyDown={(e) => {
				if (e.key === "Enter") e.currentTarget.blur();
				else if (e.key === "Escape") {
					e.preventDefault();
					cancelled.current = true;
					e.currentTarget.blur();
				}
			}}
		/>
	);
}

/**
 * Saves a setting and, when it lands, refreshes everything that shows it: the library meta every
 * page shares (groups, tiers, kinds, prefixes), every view of entries, Browse, and the editors' own
 * queries. Resolves to an error message, or null.
 */
export function useSaveSetting() {
	const qc = useQueryClient();
	const refreshLibrary = useRefreshLibrary();
	return async (call: () => Promise<Result>): Promise<string | null> => {
		let r: Result;
		try {
			r = await call();
		} catch (e) {
			return e instanceof Error ? e.message : String(e);
		}
		if (!r.ok) return r.error;
		for (const key of ["libraryMeta", "kinds", "aliases", "presets", "browseOptions", "browse", "findPlaces"]) void qc.invalidateQueries({ queryKey: [key] });
		refreshLibrary();
		return null;
	};
}

/**
 * An id made from a name, for a new custom kind or medium group: "Board Games" → "board_games".
 * It's fixed once made (works and Browse refer to it), so a later rename never changes it. Names
 * with no Latin letters get the fallback; a clash gets _2, _3….
 */
export function idFromName(name: string, taken: ReadonlySet<string>, fallback: string): string {
	const slug = name
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "")
		.slice(0, 32);
	const base = /^[a-z]/.test(slug) ? slug : slug ? `${fallback}_${slug}` : fallback;
	const free = (id: string) => !taken.has(id) && !isBuiltinKind(id);
	if (free(base)) return base;
	for (let n = 2; ; n++) if (free(`${base}_${n}`)) return `${base}_${n}`;
}
