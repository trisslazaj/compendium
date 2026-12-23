// The Backlog's page: the board, the bar of tools over it, and Saved underneath. The board itself
// (covers, lines, dragging, undo) is engine.ts; this draws what's around it and passes news both ways.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { stageOf, type BoardChange, type BoardView } from "../../../shared/board";
import type { EntryCard, MediumGroup } from "../../../shared/rpc";
import { api } from "../../rpc";
import { useUiActions } from "../../state";
import { useEntryKeys } from "../../lib/cardKeys";
import { useRefreshLibrary } from "../../lib/mutations";
import { useOpenWork } from "../../lib/selection";
import { Dice } from "../Dice";
import { PageChrome } from "../Shell";
import { openThread } from "../Thread";
import { BoardEngine, type BoardStatus, type Hooks, type Pop, type Tool } from "./engine";
import { HowItWorks } from "./HowItWorks";
import { PopView } from "./Pops";
import { Shelf } from "./Shelf";
import "./board.css";

const MET_KEY = "compendium-board-met";
/** What shows a work's place on the plan. They're out of sight while you're here, so they only go stale. */
const SHOWS_PLAN = ["library", "home", "pick", "work", "palette"];

const Icon = ({ children, box = 16 }: { children: ReactNode; box?: number }) => (
	<svg viewBox={`0 0 ${box} ${box}`} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		{children}
	</svg>
);
const TOOLS: { tool: Tool; label: string; icon: ReactNode }[] = [
	{ tool: "select", label: "Select and move", icon: <path d="M3.5 2.3v10.8l2.9-2.7 1.9 4 1.9-.9-1.9-3.9h3.9z" /> },
	{
		tool: "title",
		label: "Title",
		icon: (
			<>
				<rect x="4" y="2" width="8" height="12" rx="1.3" />
				<path d="M8 6v4M6 8h4" />
			</>
		),
	},
	{ tool: "words", label: "Words", icon: <path d="M3.5 4.5V3h9v1.5M8 3v10M6.3 13h3.4" /> },
	{ tool: "pen", label: "Draw", icon: <path d="M2.8 13.2 3.6 10l7-7a1.6 1.6 0 0 1 2.3 2.3l-7 7z" /> },
	{ tool: "erase", label: "Erase", icon: <path d="m6 13-3.3-3.3 6.6-6.6 4 4L7.5 13zM5.6 6.9l4 4M6 13h7" /> },
	{ tool: "area", label: "Area", icon: <rect x="2" y="3" width="12" height="10" rx="2" strokeDasharray="2.4 2.2" /> },
];

interface Props {
	board: BoardView;
	cards: EntryCard[];
	groups: MediumGroup[];
	/** A work to open the board on (its page's "Show on the board"). */
	show: string | null;
}

export function Board({ board, cards, groups, show }: Props) {
	const qc = useQueryClient();
	const { notify, toast, clearNotice } = useUiActions();
	const entryKeys = useEntryKeys();
	const refresh = useRefreshLibrary();
	const openWork = useOpenWork();
	const navigate = useNavigate();
	const root = useRef<HTMLDivElement>(null);
	const stage = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const layer = useRef<HTMLDivElement>(null);
	const marquee = useRef<HTMLDivElement>(null);
	const label = useRef<HTMLDivElement>(null);
	const popBox = useRef<HTMLDivElement>(null);
	const [engine, setEngine] = useState<BoardEngine | null>(null);
	const [status, setStatus] = useState<BoardStatus>(() => ({
		tool: "select",
		canUndo: false,
		canRedo: false,
		finished: 0,
		hideDone: false,
		empty: false,
		placed: new Set(board.nodes.flatMap((n) => n.entryId ?? [])),
	}));
	const [pop, setPop] = useState<{ key: number; pop: Pop } | null>(null);
	const [help, setHelp] = useState(() => !localStorage.getItem(MET_KEY));

	// Saves go one at a time. Until the last is in and read back, the stored board is behind this one.
	const saves = useRef({ last: Promise.resolve(), waiting: 0, behind: false });
	const save = (change: BoardChange) => {
		const s = saves.current;
		s.waiting++;
		s.behind = true;
		for (const key of SHOWS_PLAN) void qc.invalidateQueries({ queryKey: [key], refetchType: "none" });
		s.last = s.last
			.then(async () => {
				const result = await api.changeBoard(change);
				if (!result.ok) throw new Error(result.error);
			})
			.catch((e) => toast("That change to your board couldn’t be saved. " + (e instanceof Error ? e.message : String(e)), "error"))
			.then(async () => {
				if (--s.waiting) return;
				const stored = await api.getBoard({});
				if (s.waiting) return;
				s.behind = false;
				qc.setQueryData(["board"], stored);
			})
			.catch(() => {});
	};

	/** Starting and finishing go through the command bar's own commands, because those can be undone exactly. */
	const setEntryStatus = async (card: EntryCard, status: "in_progress" | "completed") => {
		const text = (status === "completed" ? "finish " : "start ") + card.title;
		const request = { text, kinds: null, pick: { entryId: card.entryId }, titleEnd: text.length };
		const plan = stageOf(card.status) === "done" ? null : await api.planCommand(request);
		const ran = plan?.preview ? await api.runCommand({ ...request, expect: plan.preview }) : null;
		if (!ran?.ok || !ran.undo) {
			entryKeys.setStatus(card, status);
			return null;
		}
		refresh();
		const token = ran.undo;
		return () =>
			void api.undoCommand({ token }).then((r) => {
				if (!r.ok) toast(r.error, "error");
				refresh();
			});
	};

	const live = useRef({ board, cards });
	live.current = { board, cards };
	const hooks = useRef<Hooks>(null!);
	hooks.current = {
		status: setStatus,
		pop: (p) => setPop((was) => p && { key: (was?.key ?? 0) + 1, pop: p }),
		save,
		say: (text, undo) => notify(text, undo && { action: { label: "Undo", run: undo } }),
		unsay: clearNotice,
		open: (workId) => void openWork(workId),
		setStatus: setEntryStatus,
		thread: openThread,
	};

	useLayoutEffect(() => {
		const on = <K extends keyof Hooks>(name: K) => ((...args: unknown[]) => (hooks.current[name] as (...a: unknown[]) => void)(...args)) as Hooks[K];
		const parts = { root: root.current!, stage: stage.current!, canvas: canvas.current!, layer: layer.current!, marquee: marquee.current!, label: label.current!, pop: popBox.current! };
		const made = new BoardEngine(parts, { status: on("status"), pop: on("pop"), save: on("save"), say: on("say"), unsay: on("unsay"), open: on("open"), setStatus: on("setStatus"), thread: on("thread") });
		made.start(live.current.board, live.current.cards);
		setEngine(made);
		return () => made.destroy();
		// The board is read once; after that it's told what changed (below).
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// "Show on the board" is for arriving: coming back here later finds the board as you left it.
	useLayoutEffect(() => {
		if (!engine || !show) return;
		engine.show(show);
		void navigate({ to: "/backlog", replace: true });
	}, [engine, show, navigate]);

	// News from elsewhere: a title finished, added or deleted, or its place on the plan changed.
	useEffect(() => engine?.setCards(cards), [engine, cards]);
	useEffect(() => {
		if (!engine) return;
		let timer = 0;
		const adopt = () => {
			if (saves.current.behind) return;
			if (engine.busy) timer = window.setTimeout(adopt, 300);
			else engine.receive(board);
		};
		adopt();
		return () => clearTimeout(timer);
	}, [engine, board, cards]);

	useLayoutEffect(() => engine?.placePop(), [engine, pop]);

	const closeHelp = () => {
		localStorage.setItem(MET_KEY, "1");
		setHelp(false);
	};
	const { tool, hideDone, finished } = status;
	return (
		<>
			<PageChrome
				title="Backlog"
				tools={
					<div className="bd-tools">
						<button type="button" className="icon-btn" title="Undo (⌘Z)" aria-label="Undo" disabled={!status.canUndo} onClick={() => engine?.undo()}>
							<Icon>
								<path d="M5.5 3 2.5 6l3 3M2.8 6h6.4a3.6 3.6 0 0 1 0 7.2H6" />
							</Icon>
						</button>
						<button type="button" className="icon-btn" title="Redo (⇧⌘Z)" aria-label="Redo" disabled={!status.canRedo} onClick={() => engine?.redo()}>
							<Icon>
								<path d="m10.5 3 3 3-3 3M13.2 6H6.8a3.6 3.6 0 0 0 0 7.2H10" />
							</Icon>
						</button>
						<Dice label="Pick one I could start" onPick={() => void engine?.roll()} />
						{finished > 0 && (
							<button type="button" className="btn" aria-pressed={hideDone} onClick={() => engine?.toggleDone()}>
								{hideDone ? `Show finished (${finished})` : "Hide finished"}
							</button>
						)}
						<button type="button" className="btn" title="Line everything up" onClick={() => engine?.tidy()}>
							Tidy
						</button>
					</div>
				}
			/>
			<div className="bd" ref={root}>
				<div className="bd-stage" ref={stage} tabIndex={-1} role="application" aria-label="Your plan" data-tool={tool}>
					<canvas ref={canvas} aria-hidden="true" />
					<div className="bd-layer" ref={layer} />
					<div className="bd-marquee" ref={marquee} hidden />
					{status.empty && (
						<div className="bd-blank">
							<b>What do you want to get to?</b>
							<span>Pick something from the bar below, or pull a cover up from Saved.</span>
						</div>
					)}
					<button type="button" className="bd-bar bd-how" aria-label="How it works" onClick={() => setHelp(true)}>
						<span>How it works</span>
						<i aria-hidden="true">?</i>
					</button>
					<div className="bd-bar bd-kit" role="toolbar" aria-label="Tools">
						{TOOLS.map((t) => (
							<button
								key={t.tool}
								type="button"
								data-tool={t.tool}
								hidden={t.tool === "erase" && tool !== "pen" && tool !== "erase"}
								aria-pressed={tool === t.tool}
								aria-label={t.label}
								title={t.label}
								onClick={() => engine?.setTool(tool === t.tool ? "select" : t.tool)}
							>
								<Icon>{t.icon}</Icon>
								{t.tool !== "select" && <span>{t.label}</span>}
							</button>
						))}
					</div>
					<div className="bd-bar bd-zoom">
						<button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => engine?.zoom(1 / 1.35)}>
							<Icon box={14}>
								<path d="M3 7h8" />
							</Icon>
						</button>
						<button type="button" title="Show everything (0)" aria-label="Show everything" onClick={() => engine?.fit()}>
							<Icon box={14}>
								<path d="M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9" />
							</Icon>
						</button>
						<button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => engine?.zoom(1.35)}>
							<Icon box={14}>
								<path d="M7 3v8M3 7h8" />
							</Icon>
						</button>
					</div>
					<div className="bd-label" ref={label} hidden />
					<div ref={popBox}>{pop && engine && <PopView key={pop.key} pop={pop.pop} engine={engine} />}</div>
				</div>
				<Shelf cards={cards} placed={status.placed} groups={groups} engine={engine} />
			</div>
			{help && <HowItWorks onClose={closeHelp} />}
		</>
	);
}
