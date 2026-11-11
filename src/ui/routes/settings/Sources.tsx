import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../rpc";
import type { KeyFieldStatus, Result, SourceStatus } from "../../../shared/rpc";
import { kindLabel } from "../../lib/kinds";
import { keyNeedSentence, useKeyNeeds } from "../../components/KeyHint";
import { ErrorText, Group, GroupRow, Heading, StatusDot } from "./parts";

const kindList = (kinds: string[]) => kinds.map(kindLabel).join(", ");

/** API keys, then the sources that need none. */
export function Sources() {
	const sources = useQuery({ queryKey: ["sources"], queryFn: () => api.getSources({}) });
	const keyed = sources.data?.filter((s) => !s.keyless) ?? [];
	const keyless = sources.data?.filter((s) => s.keyless) ?? [];
	// Which kinds can't be found at all without a key, from the source catalog: getting keys is up to
	// you, but you should know before a search finds nothing.
	const needs = keyNeedSentence(useKeyNeeds());

	return (
		<>
			<Heading
				hint={
					<>
						Stored in the macOS Keychain. Once saved, a key is never shown again, anywhere.
						{needs && <span className="mt-0.5 block text-text-2">{needs} Nothing else finds them.</span>}
					</>
				}
			>
				API Keys
			</Heading>
			{sources.isLoading && <p className="text-text-3">Loading…</p>}
			{sources.error && <ErrorText>{String(sources.error)}</ErrorText>}
			<div className="flex flex-col gap-3">
				{keyed.map((s) => (
					<KeyedSource key={s.id} source={s} />
				))}
			</div>

			<Heading>Sources Without Keys</Heading>
			<Group>
				{keyless.map((s) => (
					<GroupRow key={s.id} label={s.name}>
						<span className="min-w-0 flex-1 truncate text-[12px] text-text-3">{kindList(s.covers)}</span>
						<TestButton sourceId={s.id} />
					</GroupRow>
				))}
			</Group>
		</>
	);
}

function KeyedSource({ source }: { source: SourceStatus }) {
	return (
		<Group>
			<div className="flex min-h-[42px] items-center gap-2.5 px-3.5 py-2">
				<StatusDot on={source.enabled} />
				<span className="font-medium">{source.name}</span>
				<span className="min-w-0 flex-1 truncate text-[12px] text-text-3">{kindList(source.covers)}</span>
				{source.getKeyUrl && (
					<button type="button" className="shrink-0 text-[12px] text-accent hover:underline" onClick={() => api.openKeyPage({ sourceId: source.id })}>
						Get a key ↗
					</button>
				)}
			</div>
			{source.note && <p className="border-t border-line px-3.5 py-2 text-[12px] text-text-2">{source.note}</p>}
			{source.keys.map((k) => (
				<KeyField key={k.account} field={k} />
			))}
			<div className="flex min-h-[40px] items-center gap-3 border-t border-line px-3.5 py-1.5">
				<span className="min-w-0 flex-1 text-[12px] text-text-3">{source.enabled ? "On" : "Off until every key is saved"}</span>
				<TestButton sourceId={source.id} disabled={!source.enabled} />
			</div>
		</Group>
	);
}

/** Asks the source for one tiny thing and shows whether it answered (api.testSource). */
function TestButton({ sourceId, disabled }: { sourceId: string; disabled?: boolean }) {
	const [busy, setBusy] = useState(false);
	const [result, setResult] = useState<Result | null>(null);
	const run = async () => {
		setBusy(true);
		setResult(null);
		try {
			setResult(await api.testSource({ sourceId }));
		} catch (e) {
			setResult({ ok: false, error: e instanceof Error ? e.message : String(e) });
		} finally {
			setBusy(false);
		}
	};
	return (
		<span className="flex min-w-0 shrink-0 items-center gap-2.5">
			{result &&
				(result.ok ? (
					<span className="text-[12px] text-accent">✓ Works</span>
				) : (
					<span className="max-w-[260px] truncate text-[12px] text-danger" title={result.error}>
						{result.error}
					</span>
				))}
			<button type="button" className="btn" disabled={disabled || busy} onClick={run}>
				{busy ? "Testing…" : "Test"}
			</button>
		</span>
	);
}

function KeyField({ field }: { field: KeyFieldStatus }) {
	const qc = useQueryClient();
	const [editing, setEditing] = useState(!field.saved);
	const [value, setValue] = useState("");
	const [error, setError] = useState<string | null>(null);
	// Prefix match: this also refreshes ["sources", "keyNeeds"], so the key hints update.
	const refresh = () => qc.invalidateQueries({ queryKey: ["sources"] });

	const save = useMutation({
		mutationFn: () => api.saveKey({ account: field.account, value }),
		onSuccess: (r) => {
			if (!r.ok) return setError(r.error);
			setValue("");
			setError(null);
			setEditing(false);
			refresh();
		},
		onError: (e) => setError(String(e)),
	});
	const remove = useMutation({
		mutationFn: () => api.removeKey({ account: field.account }),
		onSuccess: () => {
			setEditing(true);
			refresh();
		},
		onError: (e) => setError(String(e)),
	});

	return (
		<div className="border-t border-line px-3.5 py-2">
			<div className="flex min-h-[28px] items-center gap-3">
				<label className="w-[150px] shrink-0 text-text-2" htmlFor={field.account}>
					{field.label}
				</label>
				{field.saved && !editing ? (
					<>
						<span className="flex-1 text-text">Saved ✓</span>
						<button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
							Replace
						</button>
						<button type="button" className="btn-ghost hover:!text-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
							Remove
						</button>
					</>
				) : (
					<form
						className="flex min-w-0 flex-1 gap-2"
						onSubmit={(e) => {
							e.preventDefault();
							if (value.trim()) save.mutate();
						}}
					>
						<input
							id={field.account}
							type="password"
							autoComplete="off"
							spellCheck={false}
							value={value}
							onChange={(e) => setValue(e.target.value)}
							placeholder="Paste key"
							className="field min-w-0 flex-1 !py-1 font-mono"
						/>
						<button type="submit" disabled={!value.trim() || save.isPending} className="btn-primary">
							{save.isPending ? "Saving…" : "Save"}
						</button>
						{field.saved && (
							<button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
								Cancel
							</button>
						)}
					</form>
				)}
			</div>
			{error && <ErrorText>{error}</ErrorText>}
		</div>
	);
}
