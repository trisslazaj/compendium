import { useEffect, useRef, useState } from "react";
import { formatDate, localDate, parseDateInput } from "../../../shared/dates";

// The journal fields under the entry row ("What did it change?", "Your take") and the small date
// inputs in its meta line. Each saves when you leave it, and also when the page goes away with the
// field still focused (⌘[, ⌘1–9, the menu bar): the browser sends no blur to a field that's removed.

/**
 * Calls `save` once on unmount with the latest arguments, if `pending()` (read at that moment) says
 * there's something unsaved. Refs, so the cleanup sees the last render's values, not the first's.
 */
function useSaveOnUnmount(pending: () => boolean, save: () => void) {
	const latest = useRef({ pending, save });
	latest.current = { pending, save };
	useEffect(
		() => () => {
			if (latest.current.pending()) latest.current.save();
		},
		[],
	);
}

/**
 * Borderless text in serif (your words), its name as the placeholder. "What did it change?" sits
 * behind a 2 px accent rule.
 */
export function JournalField({ id, label, value, why, onSave }: { id: string; label: string; value: string | null; why?: boolean; onSave: (v: string | null) => void }) {
	const [draft, setDraft] = useState(value ?? "");
	// A saved value coming back never overwrites what you're still typing.
	const focused = useRef(false);
	// What blur last sent: the page can go away before it comes back as `value`, and it mustn't be sent twice.
	const sent = useRef<string | null | undefined>(undefined);
	useEffect(() => {
		if (!focused.current) setDraft(value ?? "");
	}, [value]);
	const next = draft.trim() ? draft : null;
	const save = () => {
		if (next === value || next === sent.current) return;
		sent.current = next;
		onSave(next);
	};
	useSaveOnUnmount(() => next !== value && next !== sent.current, () => onSave(next));
	const lines = Math.max(1, draft.split("\n").length + Math.floor(draft.length / 80));
	return (
		<div className="mt-5 max-w-[720px]">
			<textarea
				id={id}
				aria-label={label.replace(/…$/, "")}
				value={draft}
				placeholder={label}
				rows={Math.min(14, lines)}
				spellCheck
				onChange={(e) => setDraft(e.target.value)}
				onFocus={() => (focused.current = true)}
				onBlur={() => {
					focused.current = false;
					save();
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
				className={`serif block min-h-[1.6em] w-full resize-none border-0 bg-transparent py-0.5 text-[17px] leading-[1.5] outline-none placeholder:text-text-3 ${
					why ? "border-l-2 border-solid border-accent pl-3.5 italic" : ""
				}`}
			/>
		</div>
	);
}

/** What a typed date saves as: `{ save }` with the value, `{ error }`, or null when nothing changed. */
function readDate(draft: string, value: string | null): { save: string | null } | { error: string } | null {
	const v = draft.trim();
	if (v === formatDate(value)) return null;
	if (v === "") return { save: null };
	const r = parseDateInput(v, localDate());
	if (!r.ok) return { error: r.error };
	return r.value === value ? null : { save: r.value };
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
	const sent = useRef<string | null | undefined>(undefined);
	// Esc puts the shown date back; the blur that follows it in the same event mustn't save the typing.
	const reverting = useRef(false);
	useEffect(() => setDraft(formatDate(value)), [value]);
	const commit = () => {
		if (reverting.current) return void (reverting.current = false);
		const r = readDate(draft, value);
		if (!r) return setError(null);
		if ("error" in r) return setError(r.error);
		setError(null);
		setDraft(formatDate(r.save));
		sent.current = r.save;
		onChange(r.save);
	};
	useSaveOnUnmount(
		() => {
			const r = readDate(draft, value);
			return Boolean(r && "save" in r && r.save !== sent.current);
		},
		() => {
			const r = readDate(draft, value);
			if (r && "save" in r) onChange(r.save);
		},
	);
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
						reverting.current = true;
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
