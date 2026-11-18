import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isBuiltinKind } from "../../../shared/kinds";
import type { Result } from "../../../shared/rpc";
import { useRefreshLibrary } from "../../lib/mutations";

// System Settings-style pieces, shared by every section of the Settings page. Boxed groups belong
// only here (docs/design/README.md).

export function Heading({ children, hint, first }: { children: ReactNode; hint?: ReactNode; first?: boolean }) {
	return (
		<div className={first ? "mb-2 mt-5" : "mb-2 mt-7"}>
			<h3 className="text-[12px] font-semibold text-text-2">{children}</h3>
			{hint && <div className="mt-0.5 text-[12px] text-text-3">{hint}</div>}
		</div>
	);
}

/** A rounded box of rows with hairlines between them. */
export function Group({ children }: { children: ReactNode }) {
	return <div className="overflow-hidden rounded-[10px] bg-fill shadow-[inset_0_0_0_0.5px_var(--color-line)]">{children}</div>;
}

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
