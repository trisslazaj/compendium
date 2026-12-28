// Saved: everything you want to get to that isn't on the board yet, as a shelf you pull covers up from.
// A series with several titles waiting is one pile, which opens in place. Every title still counts.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { stageOf } from "../../../shared/board";
import type { EntryCard, MediumGroup, StackChange } from "../../../shared/rpc";
import { countTitles } from "../../lib/kinds";
import { useRefreshLibrary } from "../../lib/mutations";
import { useOpenWork } from "../../lib/selection";
import { api } from "../../rpc";
import { lookAtBacklog } from "../../routes/Library";
import { useUiActions } from "../../state";
import { Cover } from "../Cover";
import { Dice } from "../Dice";
import { PopButton } from "../Shell";
import { NEW_STACK, type BoardEngine, type Load } from "./engine";
import { pilesOf, type Pile } from "./piles";
import { StackName } from "./Pops";

const STACK_KEY = "compendium-stack-series";
/** The search and filter, kept while the app is open. */
const remembered = { group: "", query: "" };
const WIDTH = 52;

const Small = ({ card, width = WIDTH }: { card: EntryCard; width?: number }) => <Cover title={card.title} kind={card.kind} src={card.thumb} creator={card.creator} width={width} />;

interface Props {
	cards: EntryCard[];
	placed: ReadonlySet<string>;
	groups: MediumGroup[];
	engine: BoardEngine | null;
}

export function Shelf({ cards, placed, groups, engine }: Props) {
	const navigate = useNavigate();
	const open = useOpenWork();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const shelf = useRef<HTMLElement>(null);
	const row = useRef<HTMLDivElement>(null);
	const [group, setGroup] = useState(remembered.group);
	const [query, setQuery] = useState(remembered.query);
	const [stacking, setStacking] = useState(() => localStorage.getItem(STACK_KEY) !== "0");
	/** The pile that's open, by its series. `fresh`: just made, so its name is ready to type over. */
	const [opened, setOpened] = useState<{ id: string; fresh: boolean } | null>(null);
	const [tip, setTip] = useState<{ title: string; x: number } | null>(null);
	/** What the cover in your hand is over: a cover's or a pile's key. */
	const [over, setOver] = useState<string | null>(null);

	const q = query.trim().toLowerCase();
	const saved = cards.filter((c) => c.status === "backlog");
	const waiting = saved.filter((c) => !placed.has(c.entryId));
	const all = pilesOf(cards, waiting);
	const piles = stacking ? all : new Map<string, Pile>();
	const pileOf = (c: EntryCard) => (c.series && !placed.has(c.entryId) ? piles.get(c.series.id) : undefined);
	const matches = (c: EntryCard) => (!group || c.groupId === group) && (!q || [c.title, c.creator, c.reason].some((t) => t?.toLowerCase().includes(q)));
	/** A pile stays whole: one title matching is enough, or its name. */
	const pileMatches = (p: Pile) => p.waiting.some(matches) || (!!q && p.name.toLowerCase().includes(q) && p.waiting.some((c) => !group || c.groupId === group));
	const shown = new Set(waiting.filter((c) => (pileOf(c) ? pileMatches(pileOf(c)!) : matches(c))).map((c) => c.entryId));
	const tray = opened && (piles.get(opened.id) ?? null);

	const filter = (g: string, text: string) => {
		setGroup((remembered.group = g));
		setQuery((remembered.query = text));
		row.current?.scrollTo(0, 0);
	};
	const pick = () => {
		const from = waiting.filter((c) => shown.has(c.entryId));
		if (q && from.length) return void open(from[Math.floor(Math.random() * from.length)]!.workId);
		void navigate({ to: "/pick", search: { ask: "pick from saved", group: group || undefined } });
	};
	/** A cover's title, over it. */
	const name = (el: HTMLElement, title: string) => {
		if (document.activeElement?.classList.contains("bd-name")) return; // it'd cover what's being typed
		const [r, s] = [el.getBoundingClientRect(), row.current!.getBoundingClientRect()];
		setTip({ title, x: Math.max(90, Math.min(s.width - 90, r.left + r.width / 2 - s.left)) });
	};

	/** Changes a pile. ⌘Z takes it back, like anything on the board. */
	const change = async (p: StackChange, said: string) => {
		const r = await api.changeStack(p).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
		refresh();
		if (!r.ok) return void toast(r.error, "error");
		const { undo } = r;
		if (undo)
			engine?.did(said, () => {
				void api.changeStack({ action: "undo", undo }).then((u) => {
					if (!u.ok) toast(u.error, "error");
					refresh();
				});
			});
		return r.seriesId;
	};
	const toggle = () => {
		localStorage.setItem(STACK_KEY, stacking ? "0" : "1");
		setStacking(!stacking);
		setOpened(null);
	};

	/** What dropping some covers on a place in the shelf does. Null: nothing. */
	const landing = (load: Load, from: Pile | null, key: string | null): { text: string; run: () => Promise<unknown> } | null => {
		const works = load.cards.map((c) => c.workId);
		if (key === null || load.cards.some((c) => c.entryId === key) || (from && key === from.id)) return null;
		if (key === "") {
			// The bare shelf only means something to a cover out of an open pile.
			if (!from || load.cards.length > 1) return null;
			return { text: `Take it out of ${from.name}`, run: () => change({ action: "leave", seriesId: from.id, workId: works[0]! }, `Taken out of ${from.name}`) };
		}
		const pile = piles.get(key);
		if (pile) return { text: `Add to ${pile.name}`, run: () => change({ action: "stack", workIds: works, into: pile.id }, `Added to ${pile.name}`) };
		const under = waiting.find((c) => c.entryId === key);
		if (!under) return null;
		const whole = from && load.cards.length > 1 ? from.id : null;
		const series = under.series && load.cards.every((c) => c.series?.id === under.series!.id) ? under.series.id : null;
		return {
			text: `Stack with ${under.title}`,
			run: async () => {
				const into = whole ?? series;
				const made = await change({ action: "stack", workIds: [under.workId, ...works], into }, "Stacked");
				if (made && !into) setOpened({ id: made, fresh: true });
			},
		};
	};
	/** Starts dragging covers, up to the board or onto another cover here. */
	const lift = (e: React.PointerEvent<HTMLElement>, load: Load, from: Pile | null) => {
		setTip(null);
		let at: ReturnType<typeof landing> = null;
		let last: string | null = null;
		engine?.dragIn(load, e.nativeEvent, e.currentTarget, {
			over: (x, y) => {
				const el = x < 0 ? null : document.elementFromPoint(x, y);
				const key = el && shelf.current?.contains(el) ? (el.closest<HTMLElement>("[data-drop]")?.dataset.drop ?? "") : null;
				if (key !== last) {
					last = key;
					at = stacking ? landing(load, from, key) : null;
					setOver(at && key);
				}
				return at?.text ?? null;
			},
			drop: () => void at?.run(),
		});
	};

	// A mouse wheel only turns one way; the shelf runs the other.
	useEffect(() => {
		const el = row.current!;
		const onWheel = (e: WheelEvent) => {
			if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
			e.preventDefault();
			el.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => el.removeEventListener("wheel", onWheel);
	}, []);
	const openId = tray?.id;
	useEffect(() => {
		if (openId) row.current?.querySelector(".bd-tray")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
	}, [openId]);

	const book = (c: EntryCard, { here = true, from = null as Pile | null, n = 0, gap = false } = {}) => {
		const had = from !== null && !from.waiting.includes(c);
		const done = stageOf(c.status) === "done";
		const label = had ? `${c.title}, ${done ? "finished" : "in progress"}` : c.title;
		return (
			<button
				key={c.entryId}
				type="button"
				data-drop={from ? from.id : c.entryId}
				className={["bd-book", here ? "" : "gone", over === c.entryId && !from ? "catch" : "", gap ? "next-set" : "", had ? "had" : ""].filter(Boolean).join(" ")}
				tabIndex={here ? undefined : -1}
				aria-hidden={!here}
				aria-label={had ? label : `Add ${c.title} to your plan`}
				onPointerEnter={(e) => !e.buttons && name(e.currentTarget, label)}
				onFocus={(e) => e.currentTarget.matches(":focus-visible") && name(e.currentTarget, label)}
				onBlur={() => setTip(null)}
				onPointerDown={(e) => !had && lift(e, { cards: [c], name: c.title }, from)}
				onClick={() => (had ? open(c.workId) : engine?.addSaved({ cards: [c], name: c.title }))}
			>
				<Small card={c} />
				{n > 0 && <b className="bd-count">{done ? "✓" : n}</b>}
			</button>
		);
	};
	const pile = (p: Pile) => {
		if (p === tray)
			return (
				<div key={"s:" + p.id} className="bd-tray" data-drop={p.id} role="group" aria-label={p.name}>
					{p.cards.map((c, i) => book(c, { from: p, n: i + 1, gap: i > 0 && c.series!.set !== p.cards[i - 1]!.series!.set }))}
				</div>
			);
		const behind = p.waiting.slice(1, 3);
		const label = `${p.name} · ${countTitles(p.waiting.map((c) => c.kind))}`;
		return (
			<button
				key={"s:" + p.id}
				type="button"
				data-drop={p.id}
				className={"bd-book pile" + (over === p.id ? " catch" : "")}
				style={{ ["--w" as string]: `${Math.round(WIDTH * (1 + 0.12 * behind.length))}px` }}
				aria-label={`Open ${label}`}
				onPointerEnter={(e) => !e.buttons && name(e.currentTarget, label)}
				onFocus={(e) => e.currentTarget.matches(":focus-visible") && name(e.currentTarget, label)}
				onBlur={() => setTip(null)}
				onPointerDown={(e) => lift(e, { cards: p.waiting, name: p.name }, p)}
				onClick={() => !engine?.justDragged() && (setTip(null), setOpened({ id: p.id, fresh: false }))}
			>
				<span className="bd-cover bd-pile">
					{behind.map((c, i) => (
						<span key={c.entryId} className={`bd-behind b${i + 1}`}>
							<Small card={c} width={WIDTH * [0.93, 0.86][i]!} />
						</span>
					))}
					<Small card={p.waiting[0]!} />
					<b className="bd-count">{p.waiting.length}</b>
				</span>
			</button>
		);
	};

	const sets = tray ? new Set(tray.waiting.flatMap((c) => c.series!.set ?? [])).size : 0;
	const [had, going] = tray ? [tray.cards.filter((c) => stageOf(c.status) === "done").length, tray.cards.filter((c) => c.status !== "backlog" && stageOf(c.status) !== "done").length] : [0, 0];
	const drawn = new Set<Pile>();
	return (
		<section
			className="bd-shelf"
			aria-label="Saved"
			ref={shelf}
			onKeyDown={(e) => {
				if (e.key !== "Escape" || !tray) return;
				e.stopPropagation();
				setOpened(null);
			}}
		>
			{tray ? (
				<header>
					<StackName
						key={tray.id}
						name={tray.name}
						fresh={opened!.fresh && tray.name === NEW_STACK}
						onSave={(name) => void change({ action: "rename", seriesId: tray.id, name }, "Renamed")}
					/>
					<span>{countTitles(tray.waiting.map((c) => c.kind)) + (had ? `, ${had} already finished` : "") + (going ? `, ${going} in progress` : "")}</span>
					<span className="push" />
					<button
						type="button"
						className="btn"
						onClick={() => {
							setOpened(null);
							engine?.addSaved({ cards: tray.waiting, name: tray.name });
						}}
					>
						Put it on the board
					</button>
					{sets > 1 && (
						<button type="button" className="btn" onClick={() => void change({ action: "sets", seriesId: tray.id }, `${tray.name} split into ${sets}`).then(() => setOpened(null))}>
							Split into its {sets} parts
						</button>
					)}
					<button type="button" className="btn" onClick={() => void change({ action: "apart", seriesId: tray.id }, `${tray.name} taken apart`).then(() => setOpened(null))}>
						Take apart
					</button>
					<button type="button" className="btn" onClick={() => setOpened(null)}>
						Close
					</button>
				</header>
			) : (
				<header>
					<h2>Saved</h2>
					<span>{shown.size === waiting.length ? waiting.length : `${shown.size} of ${waiting.length}`}</span>
					{shown.size > 0 && <Dice label="Pick from Saved" onPick={pick} />}
					<button
						type="button"
						className="bd-all"
						title="Your whole backlog, in the Library"
						onClick={() => {
							lookAtBacklog();
							void navigate({ to: "/library" });
						}}
					>
						See all ↗
					</button>
					{all.size > 0 && (
						<button type="button" className="bd-switch" role="switch" aria-checked={stacking} title="Show each series as one pile" onClick={toggle}>
							<i aria-hidden="true" />
							<span>Stack series</span>
						</button>
					)}
					<PopButton
						value={groups.find((g) => g.id === group)?.name ?? "All Media"}
						options={[{ value: "", label: "All Media", on: !group }, ...groups.map((g) => ({ value: g.id, label: g.name, on: group === g.id }))]}
						onPick={(g) => filter(g, query)}
					/>
					<label className="search">
						<input
							type="search"
							aria-label="Search saved"
							placeholder="Search saved"
							autoComplete="off"
							spellCheck={false}
							value={query}
							onChange={(e) => filter(group, e.target.value)}
							onKeyDown={(e) => {
								if (e.key !== "Escape") return;
								e.stopPropagation();
								filter(group, "");
								e.currentTarget.blur();
							}}
						/>
					</label>
				</header>
			)}
			<div className="bd-row" ref={row} onScroll={() => setTip(null)} onPointerLeave={() => setTip(null)}>
				{saved.flatMap((c) => {
					const p = pileOf(c);
					if (!p) return [book(c, { here: shown.has(c.entryId) })];
					// A pile stands where the first of its titles would.
					if (drawn.has(p) || !shown.has(c.entryId)) return [];
					drawn.add(p);
					return [pile(p)];
				})}
				{!shown.size && (
					<div className="bd-none">
						{waiting.length ? "Nothing here matches." : saved.length ? "Everything you’ve saved is on your plan." : "Nothing saved yet."}
						{waiting.length ? (
							<button type="button" className="btn" onClick={() => filter("", "")}>
								Clear
							</button>
						) : (
							<button type="button" className="btn" onClick={() => void navigate({ to: "/browse" })}>
								Browse
							</button>
						)}
					</div>
				)}
			</div>
			{tip && (
				<div className="bd-tip" style={{ left: tip.x }}>
					{tip.title}
				</div>
			)}
		</section>
	);
}
