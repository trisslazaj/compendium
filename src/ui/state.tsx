import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { UiMessages } from "../shared/rpc";

// Small app-wide state the Shell owns: short confirmations, the rate-limit line (both float at the
// bottom of the window, components/Notices.tsx), and which overlay (palette, add form) is open.
//
// Two contexts: one for values that change (notices, overlays) and one for the stable setters.
// Grids that only need to act (notify) use the setters and never re-render on a change.

/** A short confirmation or error, optionally with one follow-up button. */
export interface Notice {
	id: number;
	text: string;
	tone: "info" | "error";
	action?: { label: string; run: () => void };
}

export interface NotifyOptions {
	tone?: "info" | "error";
	action?: { label: string; run: () => void };
	/** How long it stays, in ms. Defaults: 2.2 s, 6 s for errors, 9 s with an action. */
	ms?: number;
}

export type QueueStatus = UiMessages["queue"];

interface UiValues {
	notice: Notice | null;
	/** Sources with lookups waiting (queued or rate-limited); empty when nothing waits. */
	queue: QueueStatus[];
	addOpen: boolean;
	paletteOpen: boolean;
}

interface UiActions {
	setAddOpen: (open: boolean) => void;
	setPaletteOpen: (open: boolean | ((open: boolean) => boolean)) => void;
	/** A plain confirmation. Same as notify(text, { tone }). */
	toast: (text: string, tone?: Notice["tone"]) => void;
	notify: (text: string, opts?: NotifyOptions) => void;
	clearNotice: () => void;
	setQueue: (s: QueueStatus) => void;
}

const ValuesCtx = createContext<UiValues | null>(null);
const ActionsCtx = createContext<UiActions | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
	const [notice, setNotice] = useState<Notice | null>(null);
	const [queue, setQueueList] = useState<QueueStatus[]>([]);
	const [addOpen, setAddOpen] = useState(false);
	const [paletteOpen, setPaletteOpen] = useState(false);
	const seq = useRef(0);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	const notify = useCallback((text: string, opts: NotifyOptions = {}) => {
		const id = ++seq.current;
		const tone = opts.tone ?? "info";
		setNotice({ id, text, tone, action: opts.action });
		clearTimeout(timer.current);
		const ms = opts.ms ?? (opts.action ? 9000 : tone === "error" ? 6000 : 2200);
		timer.current = setTimeout(() => setNotice((n) => (n?.id === id ? null : n)), ms);
	}, []);

	const clearNotice = useCallback(() => setNotice(null), []);
	const toast = useCallback((text: string, tone: Notice["tone"] = "info") => notify(text, { tone }), [notify]);
	const setQueue = useCallback((s: QueueStatus) => {
		setQueueList((list) => {
			const rest = list.filter((q) => q.source !== s.source);
			return s.queued > 0 || s.throttled ? [...rest, s] : rest;
		});
	}, []);

	const actions = useMemo<UiActions>(
		() => ({ setAddOpen, setPaletteOpen, toast, notify, clearNotice, setQueue }),
		[toast, notify, clearNotice, setQueue],
	);
	const values = useMemo<UiValues>(
		() => ({ notice, queue, addOpen, paletteOpen }),
		[notice, queue, addOpen, paletteOpen],
	);
	return (
		<ActionsCtx.Provider value={actions}>
			<ValuesCtx.Provider value={values}>{children}</ValuesCtx.Provider>
		</ActionsCtx.Provider>
	);
}

/** The stable setters only: never causes a re-render. */
export function useUiActions(): UiActions {
	const v = useContext(ActionsCtx);
	if (!v) throw new Error("useUiActions outside UiProvider");
	return v;
}

export function useUiValues(): UiValues {
	const v = useContext(ValuesCtx);
	if (!v) throw new Error("useUiValues outside UiProvider");
	return v;
}

/** Short confirmations: notify("Moved to Backlog"), or with a follow-up button. */
export const useNotify = () => useUiActions().notify;

// The work page reads this once when it opens, to focus the rating or the note (keys r and e on a card).
let pendingFocus: "rating" | "note" | null = null;
export const requestWorkFocus = (field: "rating" | "note" | null) => {
	pendingFocus = field;
};
/** Returns and clears the field a card asked the work page to focus. */
export const takeWorkFocus = (): "rating" | "note" | null => {
	const f = pendingFocus;
	pendingFocus = null;
	return f;
};
