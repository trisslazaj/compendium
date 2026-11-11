import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../rpc";
import type { Preset } from "../../../shared/rpc";
import { useUiActions } from "../../state";
import { Stars } from "../../components/Stars";
import { ConfirmDialog } from "../../components/Dialog";
import { ErrorText, Group, GroupRow, Heading, useSaveSetting } from "./parts";

/** Start again from a preset: overwrites tier labels, medium groups and import abbreviations, after asking. */
export function StartAgain() {
	const presets = useQuery({ queryKey: ["presets"], queryFn: () => api.getPresets({}) });
	const save = useSaveSetting();
	const { toast } = useUiActions();
	const [confirm, setConfirm] = useState<Preset | null>(null);
	const [error, setError] = useState<string | null>(null);

	const apply = async (p: Preset) => {
		const err = await save(() => api.applyPreset({ presetId: p.id }));
		setError(err);
		if (!err) toast(`Started again from ${p.name}.`);
	};

	return (
		<>
			<Heading hint="Replaces your tier labels, medium groups and import abbreviations. Nothing else changes.">Start Again from a Preset</Heading>
			<Group>
				{(presets.data?.presets ?? []).map((p) => (
					<GroupRow key={p.id} label={<span className="text-text">{p.name}</span>}>
						<span className="min-w-0 flex-1 text-[12px] text-text-3">{p.description}</span>
						<button type="button" className="btn shrink-0" onClick={() => setConfirm(p)}>
							Use…
						</button>
					</GroupRow>
				))}
			</Group>
			{error && <ErrorText>{error}</ErrorText>}
			{confirm && (
				<ConfirmDialog
					title={`Start again from ${confirm.name}?`}
					body={<PresetChanges preset={confirm} />}
					confirm="Replace"
					onConfirm={() => void apply(confirm)}
					onClose={() => setConfirm(null)}
				/>
			)}
		</>
	);
}

/** Exactly what applying a preset overwrites, and what it leaves alone. */
export function PresetChanges({ preset }: { preset: Preset }) {
	const { tiers, medium_groups, aliases } = preset.values;
	const top = tiers.find((t) => t.rating === 10);
	const bottom = tiers.find((t) => t.rating === 2);
	const shorts = Object.keys(aliases);
	return (
		<>
			<p>These three settings are replaced with {preset.name}’s:</p>
			<ul className="my-2 flex list-disc flex-col gap-1 pl-5">
				<li>
					<b className="font-medium text-text">Tier labels</b>, from <Stars rating={10} className="text-accent" /> <i className="serif">{top?.label}</i> to{" "}
					<Stars rating={2} className="text-accent" /> <i className="serif">{bottom?.label}</i>
				</li>
				<li>
					<b className="font-medium text-text">Medium groups</b>: {medium_groups.map((g) => g.name).join(", ")}. Your own kinds keep their groups.
				</li>
				<li>
					<b className="font-medium text-text">Import abbreviations</b>: {shorts.length ? `${shorts.length} (${shorts.slice(0, 4).join(", ")}${shorts.length > 4 ? "…" : ""})` : "none, so yours are cleared"}
				</li>
			</ul>
			<p>Your library, custom kinds, palette prefixes, API keys and theme stay as they are.</p>
		</>
	);
}
