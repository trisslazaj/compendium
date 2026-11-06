import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { EntryCard } from "../shared/rpc";

// Small app-wide state the Shell owns: the card the status bar describes, the add dialog, and toasts.

interface Toast {
	id: number;
	text: string;
	tone: "info" | "error";
}

interface UiState {
	focused: EntryCard | null;
	setFocused: (c: EntryCard | null) => void;
	addOpen: boolean;
	setAddOpen: (open: boolean) => void;
	toasts: Toast[];
	toast: (text: string, tone?: Toast["tone"]) => void;
}

const Ctx = createContext<UiState | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
	const [focused, setFocused] = useState<EntryCard | null>(null);
	const [addOpen, setAddOpen] = useState(false);
	const [toasts, setToasts] = useState<Toast[]>([]);
	const seq = useRef(0);
	const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
		const id = ++seq.current;
		setToasts((t) => [...t, { id, text, tone }]);
		setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 6000 : 3500);
	}, []);
	const value = useMemo(() => ({ focused, setFocused, addOpen, setAddOpen, toasts, toast }), [focused, addOpen, toasts, toast]);
	return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useUi(): UiState {
	const v = useContext(Ctx);
	if (!v) throw new Error("useUi outside UiProvider");
	return v;
}
