import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { Preset } from "../../shared/rpc";
import { api } from "../rpc";
import { useRestore } from "../lib/restore";
import { useSaveSetting } from "../routes/settings/parts";
import { useUiActions } from "../state";
import { Stars } from "./Stars";

/**
 * "Restore from a File…" in Home's welcome, for a new Mac: a JSON backup or an Export Everything
 * ZIP. No "are you sure?": the welcome only shows for an empty library, and the core keeps a copy anyway.
 * Once it lands the library isn't empty, so the welcome gives way to Home and the result shows in the status bar.
 */
export function WelcomeRestore() {
	const { notify } = useUiActions();
	const restore = useRestore((text, ok) => notify(text, { tone: ok ? "info" : "error", ms: 8000 }));
	const choose = async () => {
		const { path } = await api.pickRestoreFile({});
		if (path) restore.mutate(path);
	};
	return (
		<button type="button" className="btn" disabled={restore.isPending} onClick={() => void choose()}>
			{restore.isPending ? "Restoring…" : "Restore from a File…"}
		</button>
	);
}

/**
 * The preset choice in Home's welcome, next to Search or Add and Import. The core decides when to
 * offer it (getPresets().offer: no preset picked yet and not one entry), so a library that has
 * entries is never asked and keeps the settings it has. Renders nothing otherwise.
 */
export function WelcomePresets() {
	const presets = useQuery({ queryKey: ["presets"], queryFn: () => api.getPresets({}) });
	const save = useSaveSetting();
	// What you picked during this visit. It keeps the chooser up after the core stops offering, so you can still switch.
	const [picked, setPicked] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);

	if (!presets.data || (!presets.data.offer && !picked)) return null;

	const pick = async (p: Preset) => {
		const err = await save(() => api.applyPreset({ presetId: p.id }));
		setError(err);
		if (!err) setPicked(p.id);
	};

	return (
		<>
			<PresetChooser presets={presets.data.presets} picked={picked} onPick={(p) => void pick(p)} />
			{error && <p className="mt-2 text-[12.5px] text-danger">{error}</p>}
		</>
	);
}

/** The presets as a segmented control. Pointing at one previews it; clicking applies it (the library is empty, so nothing is lost). */
function PresetChooser({ presets, picked, onPick }: { presets: Preset[]; picked: string | null; onPick: (p: Preset) => void }) {
	const [hover, setHover] = useState<Preset | null>(null);
	const shown = hover ?? presets.find((p) => p.id === picked) ?? null;
	const label = (rating: number) => shown?.values.tiers.find((t) => t.rating === rating)?.label;

	return (
		<div className="mx-auto mt-11 flex max-w-[460px] flex-col items-center gap-2">
			<span className="text-[12px] font-semibold text-text-2">Pick a starting point</span>
			<div className="seg" onMouseLeave={() => setHover(null)}>
				{presets.map((p) => (
					<button
						key={p.id}
						type="button"
						aria-pressed={picked === p.id}
						onMouseEnter={() => setHover(p)}
						onFocus={() => setHover(p)}
						onBlur={() => setHover(null)}
						onClick={() => onPick(p)}
					>
						{p.name}
					</button>
				))}
			</div>
			<p className="min-h-[34px] text-[12.5px] text-text-3">
				{shown ? shown.description : "It sets your tier labels, medium groups and import abbreviations."}
			</p>
			{/* Always laid out, so pointing at an option never makes the page jump. */}
			<p className={`serif text-[13px] italic text-text-2 ${shown ? "" : "invisible"}`} aria-hidden={!shown}>
				<Stars rating={10} className="not-italic text-accent" /> {label(10)} · <Stars rating={6} className="not-italic text-accent" /> {label(6)} ·{" "}
				<Stars rating={2} className="not-italic text-accent" /> {label(2)}
			</p>
			<p className={`text-[12px] text-text-3 ${picked ? "" : "invisible"}`}>
				Saved. Change any of it in{" "}
				<Link to="/settings" className="text-accent hover:underline">
					Settings
				</Link>
				.
			</p>
		</div>
	);
}
