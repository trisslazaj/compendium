import { Fragment } from "react";
import type { CommandEffect } from "../../../shared/rpc";
import { RowCover, rowTitle, type TitleRow } from "./rows";

// The line right under the ⌘K bar once there's an action: what ↩ will do, before it's pressed. The
// change reads before → after with the new value in the accent ("Ch. 249 → Ch. 250"), and ends in ↩
// when it can run. When it can't, the same line says why, and there's no ↩. Its words come from the
// core's plan (CommandPlan.effect), so they can't disagree with what running does. A warning (delete)
// is the one line that may wrap, so what goes and what stays is never cut off.

export type Line =
	/** What to type next: no title yet. */
	| { tone: "ask"; text: string }
	/** Looking on the sources. */
	| { tone: "wait"; text: string }
	/** It can't run, and why. */
	| { tone: "why"; text: string }
	/** ↩ does this. */
	| { tone: "run"; effect: CommandEffect }
	/** ↩ opens the Add Manually form. */
	| { tone: "manual"; text: string }
	/** It ran: the floating bar's own confirmation (the main window has the pill). */
	| { tone: "done"; text: string; undo: boolean }
	| { tone: "error"; text: string };

const Return = ({ danger, busy }: { danger: boolean; busy: boolean }) => (
	<span
		className={`flex h-[22px] min-w-[26px] shrink-0 items-center justify-center rounded-md px-1.5 text-[13px] font-medium ${
			danger ? "bg-danger/15 text-danger" : "bg-accent/15 text-accent"
		}`}
	>
		{busy ? "…" : "↩"}
	</span>
);

export function EffectLine({ line, subject, busy, onRun }: { line: Line; subject: TitleRow | null; busy: boolean; onRun: () => void }) {
	const runs = line.tone === "run" || line.tone === "manual";
	const danger = line.tone === "run" && line.effect.danger;
	const about = line.tone === "run" || line.tone === "why" ? subject : null;
	return (
		<div
			className={`flex items-center gap-3 border-t border-line px-4 text-[14px] ${danger ? "min-h-[48px] py-[14px]" : "h-[48px]"} ${runs ? "cursor-default" : ""}`}
			onClick={runs ? onRun : undefined}
		>
			{about && (
				<span className="flex w-[22px] shrink-0 justify-center">
					<RowCover row={about} width={20} />
				</span>
			)}
			{danger && line.tone === "run" ? (
				// A warning is read whole: it may take a second line rather than be cut.
				<div className="min-w-0 flex-1 leading-[20px] text-danger">
					<span className="font-medium">{line.effect.title}</span>
					{line.effect.kind && <span className="ml-1.5 text-[12px] text-text-3">{line.effect.kind}</span>}
					<Changes effect={line.effect} />
				</div>
			) : (
				<div className={`flex min-w-0 flex-1 items-center whitespace-nowrap ${line.tone === "wait" ? "animate-pulse" : ""}`}>
					{line.tone === "run" ? (
						<Effect effect={line.effect} />
					) : line.tone === "why" && about ? (
						<>
							<Title>{rowTitle(about)}</Title>
							<span className="max-w-[calc(100%-64px)] shrink-0 truncate text-text-2">
								<Dot />
								{line.text}
							</span>
						</>
					) : line.tone === "done" ? (
						<>
							<span className="mr-2 font-bold text-accent">✓</span>
							<span className="text-text">{line.text}</span>
						</>
					) : (
						<span className={`truncate ${line.tone === "error" ? "text-danger" : line.tone === "manual" ? "text-text" : "text-text-2"}`}>{line.text}</span>
					)}
				</div>
			)}
			{line.tone === "done" && line.undo && (
				<span className="shrink-0 text-[12px] text-text-2">
					Undo <span className="ml-1 rounded bg-fill-2 px-1.5 py-px text-[11px]">⌘Z</span>
				</span>
			)}
			{runs && <Return danger={danger} busy={busy} />}
		</div>
	);
}

/**
 * The work's title: it gives way when the line is too long (the change never shrinks; it's only cut
 * when it alone is wider than the line), since the change is what the line is for and the title chip
 * shows the title too.
 */
const Title = ({ children, className = "text-text" }: { children: string; className?: string }) => (
	<span className={`min-w-0 shrink truncate font-medium ${className}`}>{children}</span>
);

/** The separator between parts. A margin, not spaces: a flex item drops the spaces it starts with. */
const Dot = () => <span className="mx-[0.45em] text-text-3">·</span>;

/** "Dune · In Progress → Completed · ★★★★½": the title, then each change with its new value in the accent. */
function Effect({ effect }: { effect: CommandEffect }) {
	const tone = effect.danger ? "text-danger" : "text-text";
	return (
		<>
			<Title className={tone}>{effect.title}</Title>
			{effect.kind && <span className="ml-1.5 shrink-0 text-[12px] text-text-3">{effect.kind}</span>}
			<span className={`max-w-[calc(100%-64px)] shrink-0 truncate ${tone}`}>
				<Changes effect={effect} />
			</span>
		</>
	);
}

function Changes({ effect }: { effect: CommandEffect }) {
	return (
		<>
			{effect.changes.map((c, i) => (
				<Fragment key={i}>
					<Dot />
					{c.text && <span>{c.text}</span>}
					{c.text && c.to && " "}
					{c.from !== undefined && (
						<>
							<span>{c.from}</span>
							<span className="text-text-3"> → </span>
						</>
					)}
					{c.to && <span className={effect.danger ? "font-medium" : "font-medium text-accent"}>{c.to}</span>}
				</Fragment>
			))}
		</>
	);
}
