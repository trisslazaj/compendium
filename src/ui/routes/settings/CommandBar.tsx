import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../rpc";
import type { GlobalBarSetting, GlobalBarView, ShortcutModifier } from "../../../shared/rpc";
import { DEFAULT_SHORTCUT, keyFromCode, modifiersOf, shortcutCaps, shortcutProblem } from "../../../shared/shortcut";
import { ErrorText, Group, GroupRow, Heading, ROW } from "./parts";

const KEY = ["settings", "globalBar"];

/** Keys that are only modifiers: holding them shows them in the recorder, and waits for the real key. */
const MODIFIER_KEYS = new Set(["Control", "Alt", "Shift", "Meta", "CapsLock", "Fn"]);

/**
 * The command bar you can open from any app (src/bun/globalBar.ts). Off by default: it means
 * Compendium listens for its shortcut in every app. Changes apply at once, without relaunching.
 */
export function CommandBar() {
	const qc = useQueryClient();
	const view = useQuery({ queryKey: KEY, queryFn: () => api.getGlobalBar({}) });
	const [error, setError] = useState<string | null>(null);
	const [recording, setRecording] = useState(false);
	// The modifiers held while recording, shown as you press them.
	const [held, setHeld] = useState<ShortcutModifier[]>([]);
	const v = view.data;

	// Whether macOS allows Compendium to see other apps' keys can change in System Settings while
	// you're away: ask again whenever you come back to the window.
	useEffect(() => {
		const again = () => void qc.invalidateQueries({ queryKey: KEY });
		window.addEventListener("focus", again);
		return () => window.removeEventListener("focus", again);
	}, [qc]);

	const save = async (patch: Partial<GlobalBarSetting>) => {
		setError(null);
		try {
			const r = await api.setGlobalBar(patch);
			qc.setQueryData<GlobalBarView>(KEY, r.view);
			if (!r.ok) setError(r.error);
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		}
	};

	// The recorder: the next key pressed with modifiers becomes the shortcut. Esc, or leaving the
	// window, cancels. Meanwhile the current shortcut is let go, so pressing it records it too.
	const finished = useRef(false);
	useEffect(() => {
		if (!recording) return;
		finished.current = false;
		setHeld([]);
		void api.holdGlobalShortcut({ hold: true });
		const stop = () => {
			finished.current = true;
			setRecording(false);
		};
		const onKey = (e: KeyboardEvent) => {
			if (finished.current) return;
			e.preventDefault();
			e.stopPropagation();
			const modifiers = modifiersOf(e);
			if (e.type === "keyup" || MODIFIER_KEYS.has(e.key)) return setHeld(modifiers);
			if (e.key === "Escape" && !modifiers.length) return stop();
			const key = keyFromCode(e.code);
			const shortcut = { modifiers, key: key ?? "" };
			const problem = key ? shortcutProblem(shortcut) : "Use a letter, a digit or Space, with modifier keys.";
			// Not usable: say why and keep listening, so the next try is one key press away.
			if (problem) return setError(problem);
			stop();
			void save({ shortcut });
		};
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("keyup", onKey, true);
		window.addEventListener("blur", stop);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("keyup", onKey, true);
			window.removeEventListener("blur", stop);
			void api.holdGlobalShortcut({ hold: false });
		};
		// Only `recording` matters: save reads nothing but the query client and state setters.
	}, [recording]);

	const on = Boolean(v?.enabled);
	const available = v?.available ?? false;
	// While recording: the modifiers held so far (the key slot is empty until a key is pressed).
	const caps = recording ? shortcutCaps({ modifiers: held, key: "" }).slice(0, -1) : shortcutCaps(v?.shortcut ?? DEFAULT_SHORTCUT);

	return (
		<>
			<Heading hint="A floating ⌘K you can open while you're in any app, to log something without switching.">Command Bar</Heading>
			<Group>
				<div className={ROW}>
					<span className="min-w-0 flex-1">Open the command bar from any app</span>
					<Switch
						on={on}
						disabled={!available}
						label="Open the command bar from any app"
						onChange={(next) => {
							setRecording(false);
							void save({ enabled: next });
						}}
					/>
				</div>
				<GroupRow label="Shortcut">
					<span className={`flex min-w-0 flex-1 items-center gap-1 ${on || recording ? "" : "opacity-50"}`} aria-label="Shortcut">
						{caps.map((c, i) => (
							<KeyCap key={i}>{c}</KeyCap>
						))}
						{recording && <span className="ml-1 text-[12px] text-text-3">{held.length ? "…and a key" : "Press the new shortcut. Esc cancels."}</span>}
					</span>
					<button type="button" className="btn shrink-0" disabled={!available} onClick={() => setRecording((r) => !r)}>
						{recording ? "Cancel" : "Change…"}
					</button>
				</GroupRow>
			</Group>
			{!available && v && <p className="mt-1.5 text-[12px] text-text-3">Only in the app, not in the browser preview.</p>}
			{error && <ErrorText>{error}</ErrorText>}
			{!error && v?.error && <ErrorText>{v.error}</ErrorText>}
			{on && v?.trusted === false && (
				<div className="mt-1.5 flex items-start gap-3 text-[12px] text-text-2">
					<p className="min-w-0 flex-1">
						Right now the shortcut only works while Compendium is in front. To use it from other apps, allow Compendium in System Settings › Privacy &amp;
						Security › Accessibility.
					</p>
					<button type="button" className="btn-ghost shrink-0 !text-[12px]" onClick={() => void api.openAccessibilitySettings({})}>
						Open Accessibility Settings
					</button>
				</div>
			)}
		</>
	);
}

/** A key as it's printed on the keyboard: ⌃, ⌥, K. */
function KeyCap({ children }: { children: string }) {
	return (
		<kbd className="inline-grid h-[22px] min-w-[22px] place-items-center rounded-[5px] bg-fill-2 px-1.5 font-sans text-[12px] text-text shadow-[inset_0_-1px_0_var(--color-line),0_0_0_0.5px_var(--color-line)]">
			{children}
		</kbd>
	);
}

/** A System Settings switch. */
function Switch({ on, disabled, label, onChange }: { on: boolean; disabled?: boolean; label: string; onChange: (on: boolean) => void }) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={on}
			aria-label={label}
			disabled={disabled}
			onClick={() => onChange(!on)}
			className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-150 disabled:opacity-40 ${on ? "bg-accent" : "bg-fill-2"}`}
		>
			<span
				className={`absolute left-[2px] top-[2px] h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.35)] transition-transform duration-150 ${on ? "translate-x-4" : ""}`}
			/>
		</button>
	);
}
