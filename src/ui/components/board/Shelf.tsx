// Saved: everything you want to get to that isn't on the board yet, as a shelf you pull covers up from.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { EntryCard, MediumGroup } from "../../../shared/rpc";
import { useOpenWork } from "../../lib/selection";
import { Cover } from "../Cover";
import { Dice } from "../Dice";
import { PopButton } from "../Shell";
import type { BoardEngine } from "./engine";

/** The search and filter, kept while the app is open. */
const remembered = { group: "", query: "" };

export function Shelf({ cards, placed, groups, engine }: { cards: EntryCard[]; placed: ReadonlySet<string>; groups: MediumGroup[]; engine: BoardEngine | null }) {
	const navigate = useNavigate();
	const open = useOpenWork();
	const row = useRef<HTMLDivElement>(null);
	const [group, setGroup] = useState(remembered.group);
	const [query, setQuery] = useState(remembered.query);
	const [tip, setTip] = useState<{ title: string; x: number } | null>(null);
	const q = query.trim().toLowerCase();
	const saved = cards.filter((c) => c.status === "backlog");
	const waiting = saved.filter((c) => !placed.has(c.entryId));
	const shown = new Set(waiting.filter((c) => (!group || c.groupId === group) && (!q || [c.title, c.creator, c.reason].some((t) => t?.toLowerCase().includes(q)))).map((c) => c.entryId));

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
		const [r, s] = [el.getBoundingClientRect(), row.current!.getBoundingClientRect()];
		setTip({ title, x: Math.max(90, Math.min(s.width - 90, r.left + r.width / 2 - s.left)) });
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

	return (
		<section className="bd-shelf" aria-label="Saved">
			<header>
				<h2>Saved</h2>
				<span>{shown.size === waiting.length ? waiting.length : `${shown.size} of ${waiting.length}`}</span>
				{shown.size > 0 && <Dice label="Pick from Saved" onPick={pick} />}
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
			<div className="bd-row" ref={row} onScroll={() => setTip(null)} onPointerLeave={() => setTip(null)}>
				{saved.map((c) => {
					const here = shown.has(c.entryId);
					return (
						<button
							key={c.entryId}
							type="button"
							className={"bd-book" + (here ? "" : " gone")}
							tabIndex={here ? undefined : -1}
							aria-hidden={!here}
							aria-label={`Add ${c.title} to your plan`}
							onPointerEnter={(e) => name(e.currentTarget, c.title)}
							onFocus={(e) => e.currentTarget.matches(":focus-visible") && name(e.currentTarget, c.title)}
							onBlur={() => setTip(null)}
							onPointerDown={(e) => {
								setTip(null);
								engine?.dragIn(c, e.nativeEvent, e.currentTarget);
							}}
							onClick={() => engine?.addSaved(c)}
						>
							<Cover title={c.title} kind={c.kind} src={c.thumb} creator={c.creator} width={52} />
						</button>
					);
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
