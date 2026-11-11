import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import type { EntryView, Progress, Unit, WorkView } from "../../../shared/rpc";
import { EASE, reducedMotion } from "../../lib/motion";
import { UNIT_PLURAL } from "../../lib/format";
import { progressFraction, progressText } from "./progress";

// The progress stepper in the entry row: − / the value / +, a bar when the total is known, and a
// popover for setting it exactly.

export function ProgressStepper({
	work,
	entry,
	plusRef,
	onBump,
	onBack,
	onSet,
}: {
	work: WorkView;
	entry: EntryView;
	plusRef: Ref<HTMLButtonElement>;
	onBump: () => void;
	onBack: () => void;
	onSet: (p: Partial<Progress> | null) => void;
}) {
	const [editing, setEditing] = useState(false);
	const frac = progressFraction(entry.progress, work);
	return (
		<span className="relative flex items-center gap-3">
			<span className="inline-flex h-6 items-center rounded-md bg-fill-2 shadow-[inset_0_0_0_0.5px_var(--color-line)]">
				<button type="button" title="−1 (−)" aria-label="Progress −1" onClick={onBack} className="h-6 w-[26px] text-[15px] text-text-2 hover:text-text active:bg-fill">
					−
				</button>
				<button
					type="button"
					title="Set progress"
					onClick={() => setEditing(!editing)}
					className="h-6 min-w-[86px] max-w-[240px] truncate border-x border-line px-1.5 text-center font-medium leading-6 hover:bg-fill"
				>
					<Odometer text={progressText(entry, work)} />
				</button>
				<button ref={plusRef} type="button" title="+1 (= or +)" aria-label="Progress +1" onClick={onBump} className="h-6 w-[26px] text-[15px] text-text-2 hover:text-text active:bg-fill">
					+
				</button>
			</span>
			{frac !== null && (
				<span className="h-1 w-[110px] overflow-hidden rounded-full bg-fill-2">
					<i className="block h-full rounded-full bg-accent transition-[width] duration-300 ease-mac" style={{ width: `${Math.round(frac * 100)}%` }} />
				</span>
			)}
			{editing && <ProgressEditor work={work} entry={entry} onSet={onSet} onClose={() => setEditing(false)} />}
		</span>
	);
}

/** The exact-value popover under the stepper: season and value, the unit, or a free-text note. */
function ProgressEditor({ work, entry, onSet, onClose }: { work: WorkView; entry: EntryView; onSet: (p: Partial<Progress> | null) => void; onClose: () => void }) {
	const isShow = work.kind === "show";
	const p = entry.progress;
	const [season, setSeason] = useState(p.season?.toString() ?? (isShow ? "1" : ""));
	const [value, setValue] = useState(p.value?.toString() ?? "");
	const [unit, setUnit] = useState<Unit>(p.unit ?? work.unit);
	const [text, setText] = useState(p.text ?? "");
	const [bad, setBad] = useState<string | null>(null);
	const box = useRef<HTMLFormElement>(null);

	useLayoutEffect(() => {
		box.current?.querySelector<HTMLInputElement>("input")?.select();
		if (!reducedMotion()) box.current?.animate([{ opacity: 0, transform: "scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 120, easing: EASE });
	}, []);
	useEffect(() => {
		// The stepper itself toggles the editor, so a click there isn't "outside".
		const onDown = (e: MouseEvent) => !box.current?.parentElement?.contains(e.target as Node) && onClose();
		window.addEventListener("mousedown", onDown, true);
		return () => window.removeEventListener("mousedown", onDown, true);
	}, [onClose]);

	const save = () => {
		if (text.trim()) {
			onSet({ text: text.trim() });
			return onClose();
		}
		const num = (s: string) => (s.trim() === "" ? null : Number(s));
		const v = num(value);
		const s = isShow ? num(season) : null;
		if ((v !== null && (Number.isNaN(v) || v < 0 || (v * 2) % 1 !== 0)) || (s !== null && (!Number.isInteger(s) || s < 1)))
			return setBad("Use whole numbers (or .5 for chapters and volumes).");
		onSet(isShow ? { season: v === null ? null : s, value: v, text: null } : { value: v, unit, text: null });
		onClose();
	};

	return (
		<form
			ref={box}
			data-dialog
			className="frosted absolute left-0 top-8 z-30 flex w-[300px] flex-col gap-2.5 rounded-[10px] p-3 text-[12.5px] shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),inset_0_0_0_0.5px_rgba(255,255,255,0.1),0_12px_32px_rgba(0,0,0,0.45)]"
			onSubmit={(e) => {
				e.preventDefault();
				save();
			}}
			onKeyDown={(e) => {
				if (e.key === "Escape") {
					e.preventDefault();
					e.stopPropagation();
					onClose();
				}
			}}
		>
			<div className="flex items-center gap-2">
				{isShow ? (
					<>
						<label className="flex items-center gap-1.5 text-text-2">
							Season <input className="field w-14 !py-1 text-center" inputMode="numeric" value={season} onChange={(e) => setSeason(e.target.value)} />
						</label>
						<label className="flex items-center gap-1.5 text-text-2">
							Episode <input className="field w-16 !py-1 text-center" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
						</label>
					</>
				) : (
					<>
						<input className="field w-20 !py-1 text-center" inputMode="decimal" value={value} placeholder="0" onChange={(e) => setValue(e.target.value)} />
						<select className="field !py-1" value={unit} onChange={(e) => setUnit(e.target.value as Unit)} title="Count this one in…">
							{(["chapter", "episode", "volume", "page", "track"] as Unit[]).map((u) => (
								<option key={u} value={u}>
									{UNIT_PLURAL[u].charAt(0).toUpperCase() + UNIT_PLURAL[u].slice(1)}
								</option>
							))}
						</select>
						{work.totalUnits ? <span className="text-text-3">of {work.totalUnits}</span> : null}
					</>
				)}
			</div>
			<input className="field !py-1" value={text} placeholder="Or a note, like: progress on Stremio" onChange={(e) => setText(e.target.value)} />
			{bad && <p className="text-danger">{bad}</p>}
			<div className="flex items-center gap-2">
				<button
					type="button"
					className="btn-ghost -ml-2 !text-[12px]"
					onClick={() => {
						onSet(isShow ? { value: null, season: null, text: null } : { value: null, text: null });
						onClose();
					}}
				>
					Clear
				</button>
				<button type="button" className="btn ml-auto !h-6 !px-2.5 !text-[12px]" onClick={onClose}>
					Cancel
				</button>
				<button type="submit" className="btn-primary !h-6 !px-2.5 !text-[12px]">
					Set
				</button>
			</div>
		</form>
	);
}

/** The progress number rolls like an odometer (260 ms): the old text slides up and out, the new one in. */
function Odometer({ text }: { text: string }) {
	const [state, setState] = useState({ old: null as string | null, cur: text, n: 0 });
	if (text !== state.cur) setState({ old: state.cur, cur: text, n: state.n + 1 });
	const oldEl = useRef<HTMLSpanElement>(null);
	const newEl = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		if (state.old === null) return;
		if (reducedMotion()) return setState((s) => ({ ...s, old: null }));
		const opts = { duration: 260, easing: EASE };
		oldEl.current?.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-100%)", opacity: 0 }], { ...opts, fill: "forwards" });
		newEl.current?.animate([{ transform: "translateY(100%)", opacity: 0 }, { transform: "none", opacity: 1 }], opts);
		const n = state.n;
		const t = setTimeout(() => setState((s) => (s.n === n ? { ...s, old: null } : s)), 280);
		return () => clearTimeout(t);
	}, [state.n]);
	return (
		<span className="inline-grid overflow-hidden align-bottom">
			{state.old !== null && (
				<span ref={oldEl} style={{ gridArea: "1 / 1" }}>
					{state.old}
				</span>
			)}
			<span ref={newEl} key={state.n} style={{ gridArea: "1 / 1" }}>
				{state.cur}
			</span>
		</span>
	);
}
