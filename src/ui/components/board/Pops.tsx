// What opens beside something on the board: its menu, the title picker, and the two boxes to write in.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { EntryCard } from "../../../shared/rpc";
import { kindLabel } from "../../lib/kinds";
import { Cover } from "../Cover";
import { useIntent } from "../Intent";
import type { BoardEngine, Choice, MenuItem, Pop } from "./engine";

export function PopView({ pop, engine }: { pop: Pop; engine: BoardEngine }) {
	if (pop.kind === "menu") return <Menu note={pop.note} items={pop.items} engine={engine} />;
	if (pop.kind === "pick") return <Picker id={pop.id} start={pop.text} engine={engine} />;
	if (pop.kind === "why") return <Why card={pop.card} engine={engine} />;
	return (
		<Write
			label="Words on this line"
			hint="if I need a break"
			start={pop.text}
			max={60}
			engine={engine}
			onSave={(text) => engine.setLineWords(pop.key, text)}
		/>
	);
}

function Menu({ note, items, engine }: { note?: string; items: (MenuItem | null)[]; engine: BoardEngine }) {
	return (
		<div className="bd-pop bd-menu" role="menu">
			{note && <p>{note}</p>}
			{items.map((item, i) =>
				item ? (
					<button
						key={item.label}
						type="button"
						role="menuitem"
						onClick={() => {
							engine.closePop();
							item.run();
						}}
					>
						{item.label}
						{item.keys && <kbd>{item.keys}</kbd>}
					</button>
				) : (
					<hr key={i} />
				),
			)}
		</div>
	);
}

/** Focused without scrolling anything: the board moves by its own camera. */
function useFocus<T extends HTMLInputElement | HTMLTextAreaElement>() {
	const field = useRef<T>(null);
	useLayoutEffect(() => {
		field.current?.focus({ preventScroll: true });
		field.current?.select();
	}, []);
	return field;
}

function Picker({ id, start, engine }: { id: string; start: string; engine: BoardEngine }) {
	const field = useFocus<HTMLInputElement>();
	const [text, setText] = useState(start);
	const [hot, setHot] = useState(0);
	const rows = engine.choices(id, text);
	const at = Math.min(hot, Math.max(0, rows.length - 1));
	useLayoutEffect(() => engine.placePop());
	const take = (row: Choice | undefined, more: boolean) => (row ? engine.choose(id, row, more) : engine.cancelPick());
	const onKey = (e: KeyboardEvent) => {
		e.stopPropagation();
		if (e.nativeEvent.isComposing) return;
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			if (rows.length) setHot((at + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
		} else if (e.key === "Enter") {
			e.preventDefault();
			take(rows[at], e.shiftKey);
		} else if (e.key === "Escape" || e.key === "Tab") {
			e.preventDefault();
			engine.cancelPick();
		}
	};
	const row = (choice: Choice): [ReactNode, string, string] => {
		if (choice.type === "idea") return [null, `“${choice.text}”`, "Keep as an idea"];
		if (choice.type === "placed") return [null, choice.title, "On your plan"];
		const c = choice.card;
		return [<Cover title={c.title} kind={c.kind} src={c.thumb} creator={c.creator} width={20} />, c.title, kindLabel(c.kind)];
	};
	return (
		<div className="bd-pop bd-pick">
			<input
				ref={field}
				value={text}
				maxLength={200}
				placeholder="A title, or just an idea"
				aria-label="A title or an idea"
				autoComplete="off"
				spellCheck={false}
				onChange={(e) => {
					setText(e.target.value);
					setHot(0);
				}}
				onKeyDown={onKey}
			/>
			<ul role="listbox" aria-label="Titles">
				{rows.map((choice, i) => {
					const [cover, title, note] = row(choice);
					return (
						<li
							key={i}
							role="option"
							aria-selected={i === at}
							className={choice.type === "idea" ? "idea" : undefined}
							onPointerMove={() => i !== at && setHot(i)}
							onClick={(e) => take(choice, e.shiftKey)}
						>
							{cover}
							<b>{title}</b>
							<small>{note}</small>
						</li>
					);
				})}
			</ul>
			<p>↩ add &nbsp; ⇧↩ add, then another beside it</p>
		</div>
	);
}

function Write({ label, hint, start, max, lines = 1, engine, onSave }: { label: string; hint: string; start: string; max: number; lines?: number; engine: BoardEngine; onSave: (text: string) => void }) {
	const field = useFocus<HTMLTextAreaElement>();
	const [text, setText] = useState(start);
	return (
		<div className="bd-pop bd-pick">
			<textarea
				ref={field}
				rows={lines}
				maxLength={max}
				value={text}
				placeholder={hint}
				aria-label={label}
				onChange={(e) => setText(lines === 1 ? e.target.value.replace(/\n/g, " ") : e.target.value)}
				onKeyDown={(e) => {
					e.stopPropagation();
					if (e.key === "Escape") engine.cancelPick();
					if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
					e.preventDefault();
					onSave(text);
				}}
			/>
			<p>↩ saves</p>
		</div>
	);
}

/** Why you saved it: a note in your Commonplace, the same one its page shows. */
function Why({ card, engine }: { card: EntryCard; engine: BoardEngine }) {
	const { change } = useIntent();
	const save = (text: string) => {
		const body = text.trim();
		if (body && body !== card.reason) void change({ action: "reason", workId: card.workId, body });
		engine.cancelPick();
	};
	return <Write label="Why I saved it" hint="What made you save it?" start={card.reason ?? ""} max={50000} lines={3} engine={engine} onSave={save} />;
}
