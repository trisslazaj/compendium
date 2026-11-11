import { Fragment, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { api } from "../rpc";
import { useUiActions, useUiValues, type QueueStatus } from "../state";
import { STATUS_LABEL } from "../lib/format";
import { Stars } from "./Stars";

const HINTS: Record<string, string[]> = {
	"/": ["Space Quick Look", "↩ Open", "+ Progress"],
	"/library": ["Space Quick Look", "↩ Open", "+ Progress", "b s c Status"],
	"/tiers": ["Space Quick Look", "↩ Open", "⇧L ♥", "⌥← → Move"],
	"/browse": ["Space Quick Look", "↩ Open", "b s c Add"],
	"/stats": ["↩ Open"],
	work: ["Esc Back", "r Rate", "l ♥", "+ Progress", "b s c Status"],
};

/**
 * Left: the selected work (title · creator · status and progress · ~★ with its tier label · ♥), or a
 * short confirmation for about 2 s, with a button when there's a follow-up.
 * Right: the rate-limit line, then key hints (hidden below ~1180 px).
 */
export function StatusBar() {
	const { focused: c, notice, statusText, queue } = useUiValues();
	const { clearNotice } = useUiActions();
	const path = useRouterState({ select: (s) => s.location.pathname });
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const label = c?.rating ? meta.data?.tiers.find((t) => t.rating === c.rating)?.label : null;
	const hints = HINTS[path] ?? (path.startsWith("/work/") || path.startsWith("/c/") ? HINTS.work! : []);

	let left: ReactNode = null;
	if (notice) {
		left = (
			<>
				<span key={notice.id} className={`note${notice.tone === "error" ? " error" : ""}`}>
					{notice.text}
				</span>
				{notice.action && (
					<button
						type="button"
						className="btn"
						onClick={() => {
							clearNotice();
							notice.action!.run();
						}}
					>
						{notice.action.label}
					</button>
				)}
			</>
		);
	} else if (c) {
		const parts: ReactNode[] = [<b key="t">{c.title}</b>];
		if (c.creator) parts.push(c.creator);
		parts.push(c.progressLabel ? `${STATUS_LABEL[c.status]}, ${c.progressLabel}` : STATUS_LABEL[c.status]);
		parts.push(
			c.rating ? (
				<span key="r">
					<Stars rating={c.rating} provisional={c.provisional} />
					{label && <span className="label"> {label}</span>}
				</span>
			) : (
				"Unrated"
			),
		);
		if (c.loved) parts.push(<span key="l" className="love">♥</span>);
		left = (
			<span>
				{parts.map((p, i) => (
					<Fragment key={i}>
						{i > 0 && " · "}
						{p}
					</Fragment>
				))}
			</span>
		);
	} else if (statusText) {
		left = <span>{statusText}</span>;
	}

	return (
		<footer className="status">
			<div className="status-sel">{left}</div>
			<div className="status-right">
				{queue.map((q) => (
					<span key={q.source}>{queueLine(q)}</span>
				))}
				{hints.length > 0 && (
					<span className="hints">
						{hints.map((h) => (
							<span key={h}>{h}</span>
						))}
					</span>
				)}
			</div>
		</footer>
	);
}

/** "MusicBrainz is rate-limiting · 4 lookups queued" */
export function queueLine(q: QueueStatus): string {
	const n = q.queued === 1 ? "1 lookup queued" : `${q.queued} lookups queued`;
	if (q.throttled) return q.queued > 0 ? `${q.name} is rate-limiting · ${n}` : `${q.name} is rate-limiting`;
	return `${q.name} · ${n}`;
}
