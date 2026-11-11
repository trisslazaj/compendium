import { useEffect, useRef, useState, type Ref } from "react";

// The journal fields under the entry row ("What did it change?", Notes) and the small date inputs
// in its meta line.

/** Borderless text that saves when you leave it. "What did it change?" sits behind a 2 px accent rule. */
export function JournalField({
	id,
	ref,
	label,
	value,
	placeholder,
	why,
	onSave,
}: {
	id: string;
	ref?: Ref<HTMLTextAreaElement>;
	label: string;
	value: string | null;
	placeholder: string;
	why?: boolean;
	onSave: (v: string | null) => void;
}) {
	const [draft, setDraft] = useState(value ?? "");
	// A saved value coming back never overwrites what you're still typing.
	const focused = useRef(false);
	useEffect(() => {
		if (!focused.current) setDraft(value ?? "");
	}, [value]);
	const lines = Math.max(1, draft.split("\n").length + Math.floor(draft.length / 90));
	return (
		<div className="mt-6 max-w-[720px]">
			<label htmlFor={id} className="mb-1.5 block text-[12px] font-semibold text-text-2">
				{label}
			</label>
			<textarea
				id={id}
				ref={ref}
				value={draft}
				placeholder={placeholder}
				rows={Math.min(14, lines)}
				spellCheck
				onChange={(e) => setDraft(e.target.value)}
				onFocus={() => (focused.current = true)}
				onBlur={() => {
					focused.current = false;
					const next = draft.trim() ? draft : null;
					if (next !== value) onSave(next);
				}}
				onKeyDown={(e) => {
					// Esc leaves the field (saving it); ⌘↩ does too.
					if (e.key === "Escape" || (e.key === "Enter" && e.metaKey)) {
						e.preventDefault();
						e.stopPropagation();
						e.currentTarget.blur();
					}
				}}
				style={{ fieldSizing: "content" }}
				className={`block min-h-[1.6em] w-full resize-none border-0 bg-transparent py-0.5 outline-none placeholder:text-text-3 ${
					why ? "serif border-l-2 border-solid border-accent pl-3.5 text-[16px] italic leading-[1.5]" : "text-[13.5px] leading-[1.55]"
				}`}
			/>
		</div>
	);
}

/** Plain text, not <input type="date">: WebKit draws today's date inside an empty date field, which looks set. */
export function DateInput({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
	const [draft, setDraft] = useState(value ?? "");
	const [bad, setBad] = useState(false);
	useEffect(() => setDraft(value ?? ""), [value]);
	const commit = () => {
		const v = draft.trim();
		if (v === (value ?? "")) return setBad(false);
		if (v === "") return onChange(null);
		const ok = /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T12:00:00`).getTime());
		setBad(!ok);
		if (ok) onChange(v);
	};
	return (
		<input
			value={draft}
			placeholder="—"
			size={10}
			onChange={(e) => setDraft(e.target.value)}
			onBlur={commit}
			onKeyDown={(e) => {
				if (e.key === "Enter" || e.key === "Escape") {
					if (e.key === "Escape") setDraft(value ?? "");
					e.preventDefault();
					e.stopPropagation();
					e.currentTarget.blur();
				}
			}}
			title={bad ? "Use YYYY-MM-DD, like 2026-11-06" : "YYYY-MM-DD"}
			className={`w-[78px] rounded bg-transparent px-1 py-px text-[12px] tabular-nums outline-none placeholder:text-text-3 hover:bg-fill focus:bg-fill-2 ${bad ? "text-danger" : "text-text-2"}`}
		/>
	);
}
