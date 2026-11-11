import { useEffect, useRef, useState, type Ref } from "react";
import { formatDate, localDate, parseDateInput } from "../../../shared/dates";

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

/**
 * A start or finish date: a day, a month or just a year, typed however comes naturally ("2019",
 * "3/2019", "Mar 2019", "2019-03-04"; parseDateInput in src/shared/dates.ts). It shows the date
 * the way the page writes dates ("4 Mar 2019", "Mar 2019", "2019") and saves when you leave it.
 * Plain text, not <input type="date">: WebKit draws today's date inside an empty date field, which looks set.
 */
export function DateInput({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
	const shown = formatDate(value);
	const [draft, setDraft] = useState(shown);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => setDraft(formatDate(value)), [value]);
	const commit = () => {
		const v = draft.trim();
		if (v === shown) return setError(null);
		if (v === "") return onChange(null);
		const r = parseDateInput(v, localDate());
		setError(r.ok ? null : r.error);
		if (!r.ok) return;
		setDraft(formatDate(r.value));
		if (r.value !== value) onChange(r.value);
	};
	return (
		<input
			value={draft}
			placeholder="—"
			size={11}
			onChange={(e) => setDraft(e.target.value)}
			onBlur={commit}
			onKeyDown={(e) => {
				if (e.key === "Enter" || e.key === "Escape") {
					if (e.key === "Escape") {
						setDraft(shown);
						setError(null);
					}
					e.preventDefault();
					e.stopPropagation();
					e.currentTarget.blur();
				}
			}}
			title={error ?? "A year, a month or a day: 2019, Mar 2019, 4 Mar 2019"}
			style={{ fieldSizing: "content" }}
			className={`min-w-[78px] rounded bg-transparent px-1 py-px text-[12px] tabular-nums outline-none placeholder:text-text-3 hover:bg-fill focus:bg-fill-2 ${error ? "text-danger" : "text-text-2"}`}
		/>
	);
}
