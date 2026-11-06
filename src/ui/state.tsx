import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { EntryCard, UiMessages } from "../shared/rpc";

// Small app-wide state the Shell owns: the card the status bar describes, short confirmations that
// replace it for a moment, the rate-limit line, and which overlay (palette, add form) is open.
//
// Two contexts: one for values that change (status bar, overlays) and one for the stable setters.
// Grids that only need to act (notify, setFocused) use the setters and never re-render on a change.

interface Toast {
	id: number;
	text: string;
	tone: "info" | "error";
}

/** A short confirmation shown in the status bar, optionally with one follow-up button. */
export interface Notice extends Toast {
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
	focused: EntryCard | null;
	/** A plain line for the status bar when the selection isn't a library card (Browse, a work page). */
	statusText: string | null;
	notice: Notice | null;
	queue: QueueStatus[];
	addOpen: boolean;
	paletteOpen: boolean;
	/** Kept for older callers; the newest is also shown as the notice. */
	toasts: Toast[];
}

interface UiActions {
	setFocused: (c: EntryCard | null) => void;
	setStatusText: (text: string | null) => void;
	setAddOpen: (open: boolean) => void;
	setPaletteOpen: (open: boolean | ((open: boolean) => boolean)) => void;
	/** Status bar confirmation. Same as notify(text, { tone }). */
	toast: (text: string, tone?: Toast["tone"]) => void;
	notify: (text: string, opts?: NotifyOptions) => void;
	clearNotice: () => void;
	setQueue: (s: QueueStatus) => void;
}

type UiState = UiValues & UiActions;

const ValuesCtx = createContext<UiValues | null>(null);
const ActionsCtx = createContext<UiActions | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
	const [focused, setFocused] = useState<EntryCard | null>(null);
	const [statusText, setStatusText] = useState<string | null>(null);
	const [notice, setNotice] = useState<Notice | null>(null);
	const [queue, setQueueList] = useState<QueueStatus[]>([]);
	const [addOpen, setAddOpen] = useState(false);
	const [paletteOpen, setPaletteOpen] = useState(false);
	const [toasts, setToasts] = useState<Toast[]>([]);
	const seq = useRef(0);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	const notify = useCallback((text: string, opts: NotifyOptions = {}) => {
		const id = ++seq.current;
		const tone = opts.tone ?? "info";
		setNotice({ id, text, tone, action: opts.action });
		setToasts((t) => [...t.slice(-4), { id, text, tone }]);
		clearTimeout(timer.current);
		const ms = opts.ms ?? (opts.action ? 9000 : tone === "error" ? 6000 : 2200);
		timer.current = setTimeout(() => {
			setNotice((n) => (n?.id === id ? null : n));
			setToasts((t) => t.filter((x) => x.id !== id));
		}, ms);
	}, []);

	const clearNotice = useCallback(() => setNotice(null), []);
	const toast = useCallback((text: string, tone: Toast["tone"] = "info") => notify(text, { tone }), [notify]);
	const setQueue = useCallback((s: QueueStatus) => {
		setQueueList((list) => {
			const rest = list.filter((q) => q.source !== s.source);
			return s.queued > 0 || s.throttled ? [...rest, s] : rest;
		});
	}, []);

	const actions = useMemo<UiActions>(
		() => ({ setFocused, setStatusText, setAddOpen, setPaletteOpen, toast, notify, clearNotice, setQueue }),
		[toast, notify, clearNotice, setQueue],
	);
	const values = useMemo<UiValues>(
		() => ({ focused, statusText, notice, queue, addOpen, paletteOpen, toasts }),
		[focused, statusText, notice, queue, addOpen, paletteOpen, toasts],
	);
	return (
		<ActionsCtx.Provider value={actions}>
			<ValuesCtx.Provider value={values}>{children}</ValuesCtx.Provider>
		</ActionsCtx.Provider>
	);
}

/** Everything at once. Re-renders on every status bar change; grids should prefer useUiActions(). */
export function useUi(): UiState {
	return { ...useUiValues(), ...useUiActions() };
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

/** Status bar confirmations: notify("Moved to Backlog") or with a follow-up button. */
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
