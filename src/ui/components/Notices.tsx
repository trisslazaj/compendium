import { useEffect, useState, type AnimationEvent } from "react";
import { useUiActions, useUiValues, type QueueStatus } from "../state";

// Short confirmations and errors, and the rate-limit line while lookups are waiting: small frosted
// pills that float at the bottom of the content area, only while there's something to say. The
// Shell renders this once; how long a notice stays is up to notify() in state.tsx.

/** A lookup has to wait this long before the rate-limit line shows (most wait a moment and go). */
const SHOW_AFTER = 800;
/** The queue has to stay empty this long before the line goes, so a refill doesn't blink. */
const HIDE_AFTER = 1200;

export function Notices() {
	const { notice, queue } = useUiValues();
	const { clearNotice } = useUiActions();
	const steady = useSteadyQueue(queue);
	const note = usePresence(notice);
	const lines = usePresence(steady.length ? steady : null);
	const n = note.shown;

	// The column stays in the DOM, empty, as the live region screen readers listen to; it takes no
	// space and lets clicks through.
	return (
		<div className="notices" aria-live="polite">
			{n && (
				<div key={n.id} className={`notice${n.tone === "error" ? " error" : ""}${note.leaving ? " out" : ""}`} onAnimationEnd={note.onEnd}>
					<span>{n.text}</span>
					{n.action && (
						<button
							type="button"
							className="btn"
							onClick={() => {
								clearNotice();
								n.action!.run();
							}}
						>
							{n.action.label}
						</button>
					)}
				</div>
			)}
			{lines.shown && (
				<div className={`notice queue${lines.leaving ? " out" : ""}`} onAnimationEnd={lines.onEnd}>
					{lines.shown.map((q) => (
						<span key={q.source}>{queueLine(q)}</span>
					))}
				</div>
			)}
		</div>
	);
}

/** "MusicBrainz is rate-limiting · 4 lookups queued" */
function queueLine(q: QueueStatus): string {
	const n = q.queued === 1 ? "1 lookup queued" : `${q.queued} lookups queued`;
	if (q.throttled) return q.queued > 0 ? `${q.name} is rate-limiting · ${n}` : `${q.name} is rate-limiting`;
	return `${q.name} · ${n}`;
}

/**
 * Keeps a pill on screen while it fades out. `shown` is the value, or the last one while it leaves;
 * `leaving` adds the fade (.out); `onEnd` drops it when that fade ends. A value that comes back
 * mid-fade simply stays.
 */
function usePresence<T>(value: T | null) {
	const [kept, setKept] = useState(value);
	if (value !== null && value !== kept) setKept(value);
	return {
		shown: value ?? kept,
		leaving: value === null && kept !== null,
		onEnd: (e: AnimationEvent) => {
			// Only the pill's own fade-out, not an animation inside it bubbling up.
			if (value === null && e.target === e.currentTarget) setKept(null);
		},
	};
}

/**
 * The queue as the pill shows it: each limiter reports a lookup as queued for an instant even when
 * it goes straight out, so the line waits SHOW_AFTER before it appears and HIDE_AFTER before it
 * goes. While it's up, the counts follow at once.
 */
function useSteadyQueue(queue: QueueStatus[]): QueueStatus[] {
	const [steady, setSteady] = useState<QueueStatus[]>([]);
	const waiting = queue.length > 0;
	const showing = steady.length > 0;
	if (waiting && showing && steady !== queue) setSteady(queue);
	useEffect(() => {
		if (waiting === showing) return;
		// Only a switch between waiting and not restarts the clock; the line above catches up on counts.
		const t = setTimeout(() => setSteady(waiting ? queue : []), waiting ? SHOW_AFTER : HIDE_AFTER);
		return () => clearTimeout(t);
	}, [waiting, showing]);
	return steady;
}
