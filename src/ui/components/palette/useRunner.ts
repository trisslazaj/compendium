import { useEffect, useRef, useState } from "react";
import type { ClipImageInput, CommandRequest } from "../../../shared/rpc";
import { useRefreshClips } from "../../lib/clips";
import { useRefreshLibrary } from "../../lib/mutations";
import { api } from "../../rpc";
import { useUiActions, useUiValues, type Notice, type NotifyOptions } from "../../state";

// ↩ in the ⌘K bar, for a command or a note alike: plan the request once more and run it only if the
// line still says the same (src/core/command.ts), then clear the bar and offer Undo for a while. The
// main window says so in its pill (components/Notices.tsx); the floating bar's window has none, so
// the bar's own line does (BarMessage). One undo at a time, the last run's, as the core keeps it.

/** How long Undo stays offered: the pill's own time for a notice with a button (state.tsx). */
const UNDO_MS = 9000;

/** What the bar says after a command, or when one fails. */
export interface BarMessage {
	text: string;
	tone: "done" | "error";
}

/**
 * The app's notices, when this palette sits inside the UiProvider. The system-wide bar's window may
 * not have one, so the palette works without it.
 */
export function useNoticeBoard(): { notice: Notice | null; notify: (text: string, opts?: NotifyOptions) => void } | null {
	try {
		const { notice } = useUiValues();
		return { notice, notify: useUiActions().notify };
	} catch {
		return null;
	}
}

export interface RunOptions {
	/** Whether the bar still shows this request once it's done: only then does it clear. */
	current: () => boolean;
	/** A note's picture, read only now (megabytes never go with a plan). */
	image?: () => Promise<ClipImageInput>;
	/** It kept a note: the views that show notes refresh, rather than every view of your entries. */
	note?: boolean;
	/** After it ran and the bar cleared. */
	cleared?: () => void;
}

export function useRunner(o: {
	/** It ran: clear the bar for the next one. */
	onRan: () => void;
	setMsg: (msg: BarMessage | null) => void;
	openWork: (workId: string) => void;
	focusInput: () => void;
}) {
	const refreshLibrary = useRefreshLibrary();
	const refreshClips = useRefreshClips();
	const board = useNoticeBoard();
	const refresh = (note: boolean | undefined) => (note ? refreshClips() : refreshLibrary());

	// --- undo ------------------------------------------------------------------------------
	const [undoable, setUndoable] = useState<{ token: string; run: () => void } | null>(null);
	useEffect(() => {
		if (!undoable) return;
		const t = setTimeout(() => setUndoable(null), UNDO_MS);
		return () => clearTimeout(t);
	}, [undoable]);
	// Only while its pill is up: another notice replacing it, or its own Undo, ends the offer.
	const undoLive = undoable !== null && (!board || board.notice?.action?.run === undoable.run);

	const undo = async (token: string, note: boolean | undefined) => {
		setUndoable(null);
		try {
			const r = await api.undoCommand({ token });
			refresh(note);
			if (r.ok) {
				board?.notify("Undone.");
				o.setMsg({ text: "Undone.", tone: "done" });
			} else {
				board?.notify(r.error, { tone: "error" });
				o.setMsg({ text: r.error, tone: "error" });
			}
		} catch (e) {
			o.setMsg({ text: e instanceof Error ? e.message : String(e), tone: "error" });
		}
		o.focusInput();
	};

	// --- running ---------------------------------------------------------------------------
	const [busy, setBusy] = useState(false);
	// A ref too, so a second ↩ in the same moment can't start a second run.
	const running = useRef(false);

	const run = async (req: CommandRequest, opts: RunOptions) => {
		if (running.current) return;
		running.current = true;
		setBusy(true);
		try {
			// The line as it stands now, never a cached one: ↩ right after typing still runs what's typed.
			const now = await api.planCommand(req);
			if (now.problem || now.preview === null) return;
			const image = opts.image ? await opts.image() : null;
			const r = await api.runCommand({ ...req, expect: now.preview, image });
			if (!r.ok) {
				o.setMsg({ text: r.error, tone: "error" });
				return refresh(opts.note);
			}
			refresh(opts.note);
			if (r.open) return o.openWork(r.open);
			// Done: the bar clears for the next one (unless you've started typing another while an add
			// was fetching), and the pill offers Undo for a while.
			if (opts.current()) {
				o.onRan();
				opts.cleared?.();
			}
			o.setMsg({ text: r.message, tone: "done" });
			if (r.undo) {
				const token = r.undo;
				const action = { token, run: () => void undo(token, opts.note) };
				setUndoable(action);
				board?.notify(r.message, { action: { label: "Undo", run: action.run }, ms: UNDO_MS });
			} else board?.notify(r.message);
		} catch (e) {
			o.setMsg({ text: e instanceof Error ? e.message : String(e), tone: "error" });
		} finally {
			running.current = false;
			setBusy(false);
		}
	};

	return {
		busy,
		run,
		/** ⌘Z can undo the last run: it's still offered. */
		undoLive,
		undo: () => undoable && undoable.run(),
	};
}

export type Runner = ReturnType<typeof useRunner>;
